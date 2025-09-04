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
    const { title, description, privacyStatus } = body || {};
    if (!title) return res.status(400).json({ error: 'Missing title' });
    const youtube = google.youtube('v3');
    const r = await youtube.playlists.insert({
      auth: oauth2Client,
      part: ['snippet','status'],
      requestBody: { snippet: { title, description }, status: { privacyStatus: privacyStatus || 'private' } }
    });
    
    sscache.invalidatePrefix('playlists'); // playlists list changed
    res.status(200).json({ id: r.data.id });
  } catch (e:any) { console.error(e); res.status(500).json({ error: e.message || 'Server error' }); }
}
