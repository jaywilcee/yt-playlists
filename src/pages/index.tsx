import { useEffect, useMemo, useState } from 'react';

type Playlist = {
  id: string;
  snippet?: { title?: string; description?: string };
  contentDetails?: { itemCount?: number };
};

type PlaylistItem = {
  id: string;
  snippet?: {
    title?: string;
    channelTitle?: string;
    playlistId?: string;
    resourceId?: { videoId?: string };
    position?: number;
  };
  contentDetails?: { videoId?: string };
};

type VideoEnrich = {
  id: string;
  contentDetails?: { duration?: string };
  snippet?: { categoryId?: string; channelTitle?: string; title?: string };
};

type TrackRow = {
  key: string;
  playlistId: string;
  playlistTitle: string;
  playlistItemId?: string;
  videoId: string;
  title: string;
  artist: string;
  duration?: string;
  categoryId?: string; // '10' = Music
};

function getVideoId(it: PlaylistItem): string | undefined {
  return it.contentDetails?.videoId || it.snippet?.resourceId?.videoId;
}
function isoToMMSS(iso?: string): string {
  if (!iso) return '';
  const m = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return '';
  const h = parseInt(m[1] || '0', 10);
  const mn = parseInt(m[2] || '0', 10);
  const s = parseInt(m[3] || '0', 10);
  const mm = (h * 60 + mn).toString();
  return mm + ':' + String(s).padStart(2, '0');
}
function sortByTitle(arr: Playlist[]): Playlist[] {
  return arr.slice().sort((a, b) =>
    (a.snippet?.title || a.id).toLowerCase()
      .localeCompare((b.snippet?.title || b.id).toLowerCase())
  );
}

/** Heuristic artist inference:
 * 1) Prefer video channelTitle with cleanups: remove " - Topic", strip trailing "VEVO"
 * 2) Otherwise parse video/playlist titles like "Artist – Song" (any of -, –, —)
 * 3) Fallback to channelTitle
 */
function inferArtist(v: VideoEnrich | undefined, it: PlaylistItem): string {
  const ch = (v?.snippet?.channelTitle || it.snippet?.channelTitle || '').trim();
  if (/ - Topic$/i.test(ch)) return ch.replace(/ - Topic$/i, '').trim();
  if (/VEVO$/i.test(ch)) return ch.replace(/VEVO$/i, '').trim();

  const title = (v?.snippet?.title || it.snippet?.title || '').trim();
  const split = title.split(/\s[-–—]\s/); // common separators
  if (split.length >= 2) {
    const left = split[0].trim();
    // Avoid obviously non-artist tokens in left
    if (left && !/official|audio|video|lyrics?|HD|4K/i.test(left)) return left;
  }
  return ch || '(unknown)';
}

export default function Home() {
  // auth + playlists
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(false);

  // expanded + loaded per playlist
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loadingPl, setLoadingPl] = useState<Record<string, boolean>>({});
  const [itemsByPl, setItemsByPl] = useState<Record<string, TrackRow[]>>({});
  const [videosEnriched, setVideosEnriched] = useState<Record<string, VideoEnrich>>({});

  // global UI state
  const [q, setQ] = useState<string>('');
  const [sortKey, setSortKey] = useState<'title' | 'artist' | 'playlist'>('title');
  const [musicOnly, setMusicOnly] = useState<boolean>(false);
  const [selection, setSelection] = useState<Record<string, boolean>>({});
  const [targetPlaylist, setTargetPlaylist] = useState<string>('');
  const [preview, setPreview] = useState<string | null>(null);
  const [bulkLoading, setBulkLoading] = useState<boolean>(false); // optional "Load all"

  // ---------- Auth + load playlist list ----------
  useEffect(() => {
    (async () => {
      setLoadingList(true);
      const r1: Response = await fetch('/api/youtube/playlists');
      if (r1.status === 401) { setAuthed(false); setLoadingList(false); return; }
      const j1: { items?: Playlist[]; nextPageToken?: string | null } = await r1.json();
      setAuthed(true);

      let acc: Playlist[] = j1.items || [];
      let token: string | null | undefined = j1.nextPageToken || null;
      while (token) {
        const r: Response = await fetch('/api/youtube/playlists?pageToken=' + token);
        const j: { items?: Playlist[]; nextPageToken?: string | null } = await r.json();
        acc = acc.concat(j.items || []);
        token = j.nextPageToken || null;
      }
      acc = sortByTitle(acc);
      setPlaylists(acc);
      setLoadingList(false);
    })();
  }, []);

  function loginRead() { location.href = '/api/auth/google/login'; }
  function loginWrite() { location.href = '/api/auth/google/login?write=1'; }
  async function logout() { await fetch('/api/auth/google/logout'); location.reload(); }
  function clearSelections() { setSelection({}); setTargetPlaylist(''); }

  // ---------- Helpers ----------
  async function fetchItemsForPlaylist(plId: string): Promise<PlaylistItem[]> {
    let token: string | null | undefined = undefined;
    const acc: PlaylistItem[] = [];
    do {
      const qs: string = token ? '&pageToken=' + token : '';
      const r: Response = await fetch('/api/youtube/playlistItems?playlistId=' + plId + qs);
      const j: { items?: PlaylistItem[]; nextPageToken?: string | null } = await r.json();
      acc.push(...(j.items || []));
      token = j.nextPageToken || null;
    } while (token);
    acc.sort((a, b) => (a.snippet?.position || 0) - (b.snippet?.position || 0));
    return acc;
  }

  async function enrichVideos(videoIds: string[]) {
    const need = videoIds.filter((id) => !videosEnriched[id]);
    if (!need.length) return;
    for (let i = 0; i < need.length; i += 50) {
      const slice = need.slice(i, i + 50);
      const r: Response = await fetch('/api/youtube/videos', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids: slice }),
      });
      const j: { items?: any[] } = await r.json();
      const next = { ...videosEnriched };
      for (const v of j.items || []) next[v.id as string] = v as VideoEnrich;
      setVideosEnriched(next);
    }
  }

  async function expandToggle(pl: Playlist) {
    const plId = pl.id;
    const isOpen = !!expanded[plId];
    setExpanded((e) => ({ ...e, [plId]: !isOpen }));
    if (isOpen) return; // collapsing

    // expanding — if not loaded yet, fetch
    if (itemsByPl[plId]) return;
    setLoadingPl((m) => ({ ...m, [plId]: true }));

    const items = await fetchItemsForPlaylist(plId);
    const rawRows: TrackRow[] = [];
    const vids: string[] = [];
    for (const it of items) {
      const vid = getVideoId(it);
      if (!vid) continue;
      vids.push(vid);
      rawRows.push({
        key: it.id || (plId + '-' + vid),
        playlistId: plId,
        playlistTitle: pl.snippet?.title || plId,
        playlistItemId: it.id,
        videoId: vid,
        title: it.snippet?.title || '(untitled)',
        artist: it.snippet?.channelTitle || '',
      });
    }
    await enrichVideos(Array.from(new Set(vids)));

    // attach enrichment + fix artist
    const withMeta = rawRows.map((r) => {
      const v = videosEnriched[r.videoId];
      return {
        ...r,
        artist: inferArtist(v, { id: r.playlistItemId!, snippet: { title: r.title, channelTitle: r.artist } } as any),
        duration: isoToMMSS(v?.contentDetails?.duration),
        categoryId: v?.snippet?.categoryId,
      };
    });

    setItemsByPl((s) => ({ ...s, [plId]: withMeta }));
    setLoadingPl((m) => ({ ...m, [plId]: false }));
  }

  async function loadAllPlaylistsNow() {
    setBulkLoading(true);
    for (const pl of playlists) {
      if (!itemsByPl[pl.id]) await expandToggle(pl);
    }
    setBulkLoading(false);
  }

  const allLoadedTracks: TrackRow[] = useMemo(() => {
    const arr: TrackRow[] = [];
    for (const pid of Object.keys(itemsByPl)) arr.push(...(itemsByPl[pid] || []));
    return arr;
  }, [itemsByPl]);

  function applyFilters(rows: TrackRow[]): TrackRow[] {
    let arr = rows.slice();
    const query = q.trim().toLowerCase();
    if (query) {
      arr = arr.filter((t) =>
        t.title.toLowerCase().includes(query) ||
        t.artist.toLowerCase().includes(query) ||
        t.playlistTitle.toLowerCase().includes(query)
      );
    }
    if (musicOnly) arr = arr.filter((t) => t.categoryId === '10');
    arr.sort((a, b) => {
      const A =
        (sortKey === 'title'
          ? a.title
          : sortKey === 'artist'
            ? a.artist
            : a.playlistTitle
        ).toLowerCase();
      const B =
        (sortKey === 'title'
          ? b.title
          : sortKey === 'artist'
            ? b.artist
            : b.playlistTitle
        ).toLowerCase();
      return A.localeCompare(B);
    });
    return arr;
  }

  const selectedKeys = useMemo(
    () => Object.keys(selection).filter((k) => selection[k]),
    [selection]
  );
  function toggleRow(k: string) {
    setSelection((s) => ({ ...s, [k]: !s[k] }));
  }
  function selectVisibleInPlaylist(plId: string, rows: TrackRow[], val: boolean) {
    const next = { ...selection };
    for (const r of rows) next[r.key] = val;
    setSelection(next);
  }

  async function collectDestVideoIds(playlistId: string): Promise<Set<string>> {
    const set = new Set<string>();
    let token: string | null | undefined = undefined;
    do {
      const qs: string = token ? '&pageToken=' + token : '';
      const r: Response = await fetch('/api/youtube/playlistItems?playlistId=' + playlistId + qs);
      const j: { items?: PlaylistItem[]; nextPageToken?: string | null } = await r.json();
      for (const it of j.items || []) {
        const v = getVideoId(it);
        if (v) set.add(v);
      }
      token = j.nextPageToken || null;
    } while (token);
    return set;
  }

  async function createPlaylistAndCopy() {
    const title = prompt('New playlist title?');
    if (!title) return;
    const description = prompt('Description? (optional)') || '';
    const privacy = prompt('Privacy: public | private | unlisted', 'private') || 'private';
    const r: Response = await fetch('/api/youtube/playlist/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: title, description: description, privacyStatus: privacy }),
    });
    if (!r.ok) { alert('Create failed. Did you re-auth with write scope?'); return; }
    const j: { id: string } = await r.json();
    await copyToPlaylist(j.id, false);
    const newPl: Playlist = { id: j.id, snippet: { title } };
    setPlaylists((prev) => sortByTitle(prev.concat([newPl])));
    await expandToggle(newPl);
    alert('Done.');
  }

  async function copyToPlaylist(destId?: string, clearSel: boolean = true) {
    const target = destId || targetPlaylist;
    if (!target) { alert('Choose a target playlist'); return; }
    const vids: string[] = Array.from(
      new Set(
        selectedKeys
          .map((k) => allLoadedTracks.find((t) => t.key === k)?.videoId)
          .filter((v): v is string => !!v)
      )
    );
    if (!vids.length) { alert('No tracks selected'); return; }
    const destSet = await collectDestVideoIds(target);
    const toInsert = vids.filter((v) => !destSet.has(v));
    const skipped = vids.length - toInsert.length;
    if (!toInsert.length) {
      alert('All selected tracks already exist in the destination.');
      if (clearSel) clearSelections();
      return;
    }
    const r: Response = await fetch('/api/youtube/playlistItems/insert', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ playlistId: target, videoIds: toInsert }),
    });
    if (!r.ok) { alert('Insert failed. Did you re-auth with write scope?'); return; }
    alert('Added ' + toInsert.length + ' track(s)' + (skipped ? ' (skipped ' + skipped + ' duplicate' + (skipped > 1 ? 's' : '') + ')' : '') + '.');
    if (clearSel) clearSelections();
  }

  async function moveToPlaylist() {
    const target = targetPlaylist;
    if (!target) { alert('Choose a target playlist'); return; }
    const rows = selectedKeys
      .map((k) => allLoadedTracks.find((t) => t.key === k))
      .filter((x): x is TrackRow => !!x);
    const playlistItemIds: string[] = rows
      .map((v) => v.playlistItemId)
      .filter((x): x is string => !!x);
    const vids: string[] = Array.from(new Set(rows.map((r) => r.videoId)));
    if (!vids.length) { alert('No tracks selected'); return; }

    const destSet = await collectDestVideoIds(target);
    const toInsert = vids.filter((v) => !destSet.has(v));
    const skipped = vids.length - toInsert.length;

    if (toInsert.length) {
      const ins: Response = await fetch('/api/youtube/playlistItems/insert', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playlistId: target, videoIds: toInsert }),
      });
      if (!ins.ok) { alert('Insert failed. Did you re-auth with write scope?'); return; }
    }

    const ok = confirm('Move step 1 complete.\nInserted ' + toInsert.length + ' new item(s). Skipped ' + skipped + ' duplicate(s).\nRemove selected item(s) from their source playlists now?');
    if (ok && playlistItemIds.length) {
      const del: Response = await fetch('/api/youtube/playlistItems/delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playlistItemIds }),
      });
      if (!del.ok) { alert('Delete failed.'); return; }
      const remove = new Set(playlistItemIds);
      setItemsByPl((prev) => {
        const next: Record<string, TrackRow[]> = {};
        for (const pid of Object.keys(prev)) next[pid] = (prev[pid] || []).filter((t) => !remove.has(t.playlistItemId || ''));
        return next;
      });
    }
    clearSelections();
    alert('Move finished.');
  }

  async function deleteSelectedGlobal() {
    const rows = selectedKeys
      .map((k) => allLoadedTracks.find((t) => t.key === k))
      .filter((x): x is TrackRow => !!x);
    const playlistItemIds: string[] = rows
      .map((v) => v.playlistItemId)
      .filter((x): x is string => !!x);
    if (!playlistItemIds.length) { alert('Select tracks that belong to a playlist.'); return; }
    const ok = confirm('Delete selected track(s) from their playlists? This cannot be undone.');
    if (!ok) return;
    const r: Response = await fetch('/api/youtube/playlistItems/delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ playlistItemIds }),
    });
    if (!r.ok) { alert('Delete failed. Did you re-auth with write scope?'); return; }
    const remove = new Set(playlistItemIds);
    setItemsByPl((prev) => {
      const next: Record<string, TrackRow[]> = {};
      for (const pid of Object.keys(prev)) next[pid] = (prev[pid] || []).filter((t) => !remove.has(t.playlistItemId || ''));
      return next;
    });
    clearSelections();
  }

  // Per-playlist delete (button in expanded header)
  async function deleteSelectedForPlaylist(plId: string) {
    const rows = selectedKeys
      .map((k) => (itemsByPl[plId] || []).find((t) => t.key === k))
      .filter((x): x is TrackRow => !!x);
    const playlistItemIds = rows.map((v) => v.playlistItemId).filter((x): x is string => !!x);
    if (!playlistItemIds.length) { alert('Select track(s) in this playlist first.'); return; }
    const ok = confirm('Delete selected track(s) from this playlist? This cannot be undone.');
    if (!ok) return;
    const r: Response = await fetch('/api/youtube/playlistItems/delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ playlistItemIds }),
    });
    if (!r.ok) { alert('Delete failed.'); return; }
    const remove = new Set(playlistItemIds);
    setItemsByPl((prev) => ({ ...prev, [plId]: (prev[plId] || []).filter((t) => !remove.has(t.playlistItemId || '')) }));
    // don’t clear all selections globally; just uncheck the removed ones
    setSelection((sel) => {
      const next = { ...sel };
      for (const id of playlistItemIds) {
        const row = rows.find(r => r.playlistItemId === id);
        if (row) delete next[row.key];
      }
      return next;
    });
  }

  if (authed === false) {
    return (
      <div className="container">
        <h2>YouTube Track Manager</h2>
        <p>Sign in to list and manage tracks.</p>
        <button className="button primary" onClick={loginRead}>Sign in (read)</button>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="header">
        <h2 style={{ margin: 0 }}>YouTube Music — Track Manager (lazy load)</h2>
        <div className="controls">
          <input className="input" placeholder="Search title/artist/playlist..." value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="select" value={sortKey} onChange={(e) => setSortKey(e.target.value as any)}>
            <option value="title">Sort by Track</option>
            <option value="artist">Sort by Artist</option>
            <option value="playlist">Sort by Playlist</option>
          </select>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={musicOnly} onChange={(e) => setMusicOnly(e.target.checked)} /> Music only
          </label>
          <button className="button" onClick={() => location.href = '/manage'}>Manage playlists</button>
          <button className="button" onClick={logout}>Log out</button>
        </div>
      </div>

      <div className="card">
        <div className="toolbar" style={{ gap: 8, alignItems: 'center' }}>
          <span>Playlists: {playlists.length}</span>
          <span>Loaded tracks: {allLoadedTracks.length}</span>
          <span>Selected: {selectedKeys.length}</span>
          <button className="button ghost" onClick={loginWrite} title="Grant write access (required for copy/move/delete/create)">Enable editing</button>
          <button className="button" onClick={loadAllPlaylistsNow} disabled={bulkLoading || loadingList}>
            {bulkLoading ? 'Loading all…' : 'Load ALL (slow)'}
          </button>
        </div>

        <div className="toolbar">
          <select className="select" value={targetPlaylist} onChange={(e) => setTargetPlaylist(e.target.value)}>
            <option value="">Choose destination…</option>
            {playlists.map((pl) => (
              <option key={pl.id} value={pl.id}>{pl.snippet?.title || pl.id}</option>
            ))}
          </select>
          <button className="button" onClick={() => copyToPlaylist()}>Copy to playlist</button>
          <button className="button" onClick={moveToPlaylist}>Move to playlist</button>
          <button className="button" onClick={createPlaylistAndCopy}>Merge into NEW playlist…</button>
          <button className="button" onClick={deleteSelectedGlobal}>Delete selected</button>
          <button className="button ghost" onClick={() => setSelection({})}>Clear selection</button>
        </div>
      </div>

      <div className="section">
        {loadingList && <p className="kpi">Loading playlists…</p>}
        {!loadingList && playlists.map((pl) => {
          const isOpen = !!expanded[pl.id];
          const rows = applyFilters(itemsByPl[pl.id] || []);
          const isLoading = !!loadingPl[pl.id];
          return (
            <div key={pl.id} className="card" style={{ marginTop: 10 }}>
              <div className="toolbar" style={{ justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <button className="button" onClick={() => expandToggle(pl)}>{isOpen ? '▾ Collapse' : '▸ Expand'}</button>
                  <strong>{pl.snippet?.title || pl.id}</strong>
                  {typeof pl.contentDetails?.itemCount === 'number' && (
                    <span className="badge">{pl.contentDetails?.itemCount} items</span>
                  )}
                </div>
                {isOpen && (
                  <div className="controls">
                    <button className="button" onClick={() => deleteSelectedForPlaylist(pl.id)}>Delete selected in this playlist</button>
                    <button className="button ghost" onClick={() => selectVisibleInPlaylist(pl.id, rows, true)}>Select visible</button>
                    <button className="button ghost" onClick={() => selectVisibleInPlaylist(pl.id, rows, false)}>Clear visible</button>
                  </div>
                )}
              </div>

              {isOpen && (
                <div style={{ paddingTop: 4 }}>
                  {isLoading && <p className="kpi">Loading items…</p>}
                  {!isLoading && (
                    <div style={{ maxHeight: '60vh', overflow: 'auto' }}>
                      <table className="table">
                        <thead>
                          <tr>
                            <th style={{ width: 36 }}></th>
                            <th>Track</th>
                            <th>Artist</th>
                            <th>Duration</th>
                            <th style={{ width: 80 }}>Preview</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((row) => (
                            <tr key={row.key}>
                              <td>
                                <input type="checkbox" checked={!!selection[row.key]} onChange={() => toggleRow(row.key)} />
                              </td>
                              <td>{row.title}</td>
                              <td>{row.artist}</td>
                              <td>{row.duration || ''}</td>
                              <td>
                                <button className="button" onClick={() => setPreview((prev) => (prev === row.videoId ? null : row.videoId))}>
                                  {preview === row.videoId ? '■' : '▶'}
                                </button>
                              </td>
                            </tr>
                          ))}
                          {!rows.length && <tr><td colSpan={5}><em>No tracks match filters.</em></td></tr>}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {preview && (
        <div style={{
          position: 'fixed', right: 16, bottom: 16, width: 360, maxWidth: '95vw',
          background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12,
          boxShadow: '0 6px 22px rgba(0,0,0,.18)', padding: 8, zIndex: 50
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <strong>Preview</strong>
            <button className="button" onClick={() => setPreview(null)}>Close</button>
          </div>
          <div style={{ position: 'relative', paddingTop: '56.25%' }}>
            <iframe
              src={
                'https://www.youtube.com/embed/' +
                preview +
                '?autoplay=1&origin=' +
                (typeof window !== 'undefined' ? window.location.origin : '')
              }
              title="YouTube preview" allow="autoplay; encrypted-media" allowFullScreen
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
