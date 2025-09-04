import type { NextApiRequest, NextApiResponse } from 'next';
import { google } from 'googleapis';
import { getTokenSet, setTokenSet } from '@/lib/session';
import { refreshIfNeeded, setCredentials, oauth2Client } from '@/lib/google';
import { sscache } from '@/lib/sscache';
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const tokenSet = getTokenSet(req); if (!tokenSet) return res.status(401).json({ error: 'Not authenticated' });
    const fresh = await refreshIfNeeded(tokenSet); setCredentials(fresh);
    if (fresh.access_token !== tokenSet.access_token) setTokenSet(res, fresh);
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const { playlistItemIds } = body || {};
    if (!Array.isArray(playlistItemIds) || !playlistItemIds.length) return res.status(400).json({ error: 'playlistItemIds[] required' });
    const youtube = google.youtube('v3');
    let deleted = 0;
    for (const id of playlistItemIds) { await youtube.playlistItems.delete({ auth: oauth2Client, id }); deleted++; }
    await youtube.playlistItems.delete({/* loop over ids */});
    for (const id of playlistItemIds) {
      // we don't know exact playlistId per item here; nuke all items cache
      sscache.invalidatePrefix('playlistItems:');
    }
    res.status(200).json({ ok: true });
  } catch (e:any) { console.error(e); res.status(500).json({ error: e.message || 'Server error' }); }
}
