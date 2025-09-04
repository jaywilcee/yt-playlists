import { useEffect, useState, useMemo } from 'react';

type Playlist = { id: string; snippet?: { title?: string; description?: string } };
type PlaylistItem = {
  id: string;
  snippet?: { title?: string; position?: number; resourceId?: { videoId?: string } };
  contentDetails?: { videoId?: string };
};
type ApiPlaylistsResp = { items?: Playlist[]; nextPageToken?: string | null };

function getVideoId(it: PlaylistItem){ return it.contentDetails?.videoId || it.snippet?.resourceId?.videoId; }

export default function Manage() {
  const [authed, setAuthed] = useState<boolean|null>(null);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [current, setCurrent] = useState<string>('');
  const [title, setTitle] = useState<string>(''); const [desc, setDesc] = useState<string>('');
  const [privacy, setPrivacy] = useState<'public'|'private'|'unlisted'>('private');
  const [items, setItems] = useState<PlaylistItem[]>([]);
  const [loadingItems, setLoadingItems] = useState<boolean>(false);
  const [orderDirty, setOrderDirty] = useState<boolean>(false);
  const [preview, setPreview] = useState<string|null>(null);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [selection, setSelection] = useState<Record<string, boolean>>({}); // playlistItemId => selected

  function sortByTitle(arr: Playlist[]) {
    return arr.slice().sort((a,b) =>
      (a.snippet?.title || a.id).toLowerCase().localeCompare((b.snippet?.title || b.id).toLowerCase())
    );
  }

  useEffect(() => {
    (async () => {
      setLoadingList(true);
      const r1: Response = await fetch('/api/youtube/playlists');
      if (r1.status === 401) { setAuthed(false); setLoadingList(false); return; }
      const j1: ApiPlaylistsResp = await r1.json();
      setAuthed(true);
      let acc: Playlist[] = j1.items || [];
      let token: string|null|undefined = j1.nextPageToken || null;
      while (token) {
        const r: Response = await fetch(`/api/youtube/playlists?pageToken=${token}`);
        const j: { items?: Playlist[]; nextPageToken?: string|null } = await r.json();
        acc = acc.concat(j.items || []);
        token = j.nextPageToken || null;
      }
      acc = sortByTitle(acc);
      setPlaylists(acc);
      setLoadingList(false);
      if (acc[0]?.id) selectPlaylist(acc[0].id);
    })();
  }, []);

  async function reloadPlaylists(keepCurrent = true) {
    setLoadingList(true);
    const r1: Response = await fetch('/api/youtube/playlists');
    if (r1.status === 401) { setAuthed(false); setLoadingList(false); return; }
    const j1: ApiPlaylistsResp = await r1.json();
    let acc: Playlist[] = j1.items || [];
    let token: string|null|undefined = j1.nextPageToken || null;
    while (token) {
      const r: Response = await fetch(`/api/youtube/playlists?pageToken=${token}`);
      const j: ApiPlaylistsResp = await r.json();
      acc = acc.concat(j.items || []);
      token = j.nextPageToken || null;
    }
    acc = sortByTitle(acc);
    setPlaylists(acc);

    if (keepCurrent && current) {
      const found = acc.find(p => p.id === current);
      if (found) {
        setTitle(found.snippet?.title || '');
        setDesc(found.snippet?.description || '');
      } else {
        setCurrent(''); setTitle(''); setDesc(''); setItems([]); setOrderDirty(false); setSelection({});
      }
    }
    setLoadingList(false);
  }

  async function selectPlaylist(id: string){
    setCurrent(id);
    const pl = playlists.find(p => p.id === id);
    setTitle(pl?.snippet?.title || ''); setDesc(pl?.snippet?.description || '');
    setPrivacy('private'); // not returned inline here

    setLoadingItems(true);
    let token: string|null|undefined = undefined;
    const acc: PlaylistItem[] = [];
    do {
      const qs: string = token ? `&pageToken=${token}` : '';
      const r: Response = await fetch(`/api/youtube/playlistItems?playlistId=${id}${qs}`);
      const j: { items?: PlaylistItem[]; nextPageToken?: string|null } = await r.json();
      acc.push(...(j.items || []));
      token = j.nextPageToken || null;
    } while (token);
    acc.sort((a,b) => (a.snippet?.position ?? 0) - (b.snippet?.position ?? 0));
    setItems(acc);
    setLoadingItems(false);
    setOrderDirty(false);
    setPreview(null);
    setSelection({});
  }

  async function save(){
    if (!current) return;
    const r: Response = await fetch('/api/youtube/playlist/update', {
      method:'POST', headers:{'content-type':'application/json'},
      body: JSON.stringify({ id: current, title, description: desc, privacyStatus: privacy })
    });
    if (!r.ok) { alert('Save failed. Did you enable editing?'); return; }
    // Optimistic patch + refresh
    setPlaylists(prev => sortByTitle(prev.map(p => p.id===current ? { ...p, snippet:{...(p.snippet||{}), title, description: desc} } : p)));
    await reloadPlaylists(true);
    alert('Saved.');
  }

  async function removePlaylist(){
    if (!current) return;
    const ok = confirm('Delete this playlist? This cannot be undone.');
    if (!ok) return;
    const r: Response = await fetch('/api/youtube/playlist/delete', {
      method:'POST', headers:{'content-type':'application/json'},
      body: JSON.stringify({ playlistId: current })
    });
    if (!r.ok) { alert('Delete failed.'); return; }
    setPlaylists(prev => prev.filter(p => p.id !== current));
    setCurrent(''); setTitle(''); setDesc(''); setItems([]); setOrderDirty(false); setPreview(null); setSelection({});
    alert('Playlist deleted.');
  }

  function move(i: number, dir: -1|1){
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setItems(next);
    setOrderDirty(true);
  }

  async function saveOrder(){
    if (!current) return;
    const updates = items.map((it, idx) => {
      const v = getVideoId(it);
      if (!it.id || !v) return null;
      return { playlistItemId: it.id, playlistId: current, videoId: v, position: idx };
    }).filter(Boolean);
    const r: Response = await fetch('/api/youtube/playlistItems/reorder', {
      method:'POST', headers:{'content-type':'application/json'},
      body: JSON.stringify({ updates })
    });
    if (!r.ok) { alert('Reorder failed.'); return; }
    setOrderDirty(false);
    alert('Order saved.');
  }

  // --- Manage: delete selected tracks within current playlist ---
  const selectedIds = useMemo(
    () => Object.keys(selection).filter(k => selection[k]),
    [selection]
  );

  async function deleteSelected(){
    if (!current) return;
    const playlistItemIds = selectedIds;
    if (!playlistItemIds.length) { alert('Select one or more tracks first.'); return; }
    const ok = confirm('Delete selected track(s) from this playlist? This cannot be undone.');
    if (!ok) return;
    const r: Response = await fetch('/api/youtube/playlistItems/delete', {
      method:'POST', headers:{'content-type':'application/json'},
      body: JSON.stringify({ playlistItemIds })
    });
    if (!r.ok) { alert('Delete failed.'); return; }
    const remove = new Set(playlistItemIds);
    setItems(prev => prev.filter(it => !remove.has(it.id || '')));
    setSelection({});
  }

  function toggleRow(id?: string){
    if (!id) return;
    setSelection(s => ({ ...s, [id]: !s[id] }));
  }
  function selectAll(val: boolean){
    const next: Record<string, boolean> = {};
    if (val) for (const it of items) if (it.id) next[it.id] = true;
    setSelection(next);
  }

  function loginWrite(){ location.href = '/api/auth/google/login?write=1&redirect=/manage'; }

  const hasCurrent = !!current;

  if (authed === false) {
    return (
      <div className="container">
        <h2>Playlist Maintenance</h2>
        <p>Sign in first.</p>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="header">
        <h2 style={{margin:0}}>Playlist Maintenance</h2>
        <div className="controls">
          <button className="button" onClick={()=>location.href='/'}>Back to main</button>
          <button className="button" onClick={loginWrite}>Enable editing</button>
          <button className="button" onClick={()=>reloadPlaylists(true)} disabled={loadingList}>{loadingList?'Refreshing…':'Refresh list'}</button>
        </div>
      </div>

      <div className="card">
        <div className="toolbar">
          <select className="select" value={current} onChange={e=>selectPlaylist(e.target.value)}>
            {playlists.map(pl => <option key={pl.id} value={pl.id}>{pl.snippet?.title || pl.id}</option>)}
          </select>
        </div>
        <div className="toolbar">
          <input className="input" placeholder="Title" value={title} onChange={e=>setTitle(e.target.value)} disabled={!hasCurrent} />
          <select className="select" value={privacy} onChange={e=>setPrivacy(e.target.value as any)} disabled={!hasCurrent}>
            <option value="public">public</option>
            <option value="unlisted">unlisted</option>
            <option value="private">private</option>
          </select>
        </div>
        <div className="toolbar">
          <textarea className="input" style={{width:'100%', minHeight:100}} placeholder="Description" value={desc} onChange={e=>setDesc(e.target.value)} disabled={!hasCurrent} />
        </div>
        <div className="toolbar">
          <button className="button primary" onClick={save} disabled={!hasCurrent}>Save</button>
          <button className="button" onClick={removePlaylist} disabled={!hasCurrent}>Delete playlist</button>
        </div>
      </div>

      <div className="card section">
        <h3>Tracks {loadingItems ? '(loading …)' : ''}</h3>

        <div className="toolbar">
          <button className="button" onClick={()=>selectAll(true)} disabled={!hasCurrent || !items.length}>Select all</button>
          <button className="button" onClick={()=>selectAll(false)} disabled={!hasCurrent}>Clear selection</button>
          <button className="button" onClick={deleteSelected} disabled={!hasCurrent || selectedIds.length===0}>Delete selected</button>
          <button className="button primary" disabled={!hasCurrent || !orderDirty} onClick={saveOrder}>Save order</button>
        </div>

        <div style={{maxHeight:'58vh', overflow:'auto'}}>
          <table className="table">
            <thead><tr><th style={{width:110}}>Order</th><th>Title</th><th style={{width:36}}></th><th style={{width:80}}>Preview</th></tr></thead>
            <tbody>
              {items.map((it, idx) => (
                <tr key={it.id || idx}>
                  <td>
                    <button className="button" onClick={()=>move(idx,-1)} disabled={!hasCurrent}>↑</button>{' '}
                    <button className="button" onClick={()=>move(idx, 1)} disabled={!hasCurrent}>↓</button>
                  </td>
                  <td>{it.snippet?.title || getVideoId(it) || it.id}</td>
                  <td>
                    <input type="checkbox" checked={!!selection[it.id || '']} onChange={()=>toggleRow(it.id)} disabled={!hasCurrent} />
                  </td>
                  <td>
                    {getVideoId(it) && (
                      <button className="button" onClick={()=>setPreview(prev => prev===getVideoId(it)! ? null : getVideoId(it)!)}>
                        {preview===getVideoId(it) ? '■' : '▶'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!items.length && <tr><td colSpan={4}><em>No tracks.</em></td></tr>}
            </tbody>
          </table>
        </div>

        {preview && (
          <div style={{
            position:'fixed', right:16, bottom:16, width:360, maxWidth:'95vw',
            background:'#fff', border:'1px solid #e5e7eb', borderRadius:12, boxShadow:'0 6px 22px rgba(0,0,0,.18)', padding:8, zIndex:50
          }}>
            <div style={{display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:6}}>
              <strong>Preview</strong>
              <button className="button" onClick={()=>setPreview(null)}>Close</button>
            </div>
            <div style={{position:'relative', paddingTop:'56.25%'}}>
              <iframe
                src={`https://www.youtube.com/embed/${preview}?autoplay=1&origin=${typeof window!=='undefined' ? window.location.origin : ''}`}
                title="YouTube preview" allow="autoplay; encrypted-media" allowFullScreen
                style={{position:'absolute', inset:0, width:'100%', height:'100%', border:0}}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
