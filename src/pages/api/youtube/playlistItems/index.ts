import type { NextApiRequest, NextApiResponse } from 'next';
import { google } from 'googleapis';
import { getTokenSet, setTokenSet } from '@/lib/session';
import { refreshIfNeeded, setCredentials, oauth2Client } from '@/lib/google';
import { sscache, TTL } from '@/lib/sscache';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const tokenSet = getTokenSet(req); if (!tokenSet) return res.status(401).json({ error: 'Not authenticated' });
    const fresh = await refreshIfNeeded(tokenSet); setCredentials(fresh);
    if (fresh.access_token !== tokenSet.access_token) setTokenSet(res, fresh);

    const playlistId = req.query.playlistId as string;
    const pageToken = (req.query.pageToken as string) || '';
    if (!playlistId) return res.status(400).json({ error: 'playlistId required' });

    const key = `playlistItems:${playlistId}?pageToken=${pageToken}`;
    const cached = sscache.get<any>(key);
    if (cached) return res.status(200).json(cached);

    const youtube = google.youtube('v3');
    const r = await youtube.playlistItems.list({
      auth: oauth2Client,
      part: ['snippet','contentDetails'],
      playlistId, maxResults: 50, pageToken: pageToken || undefined
    });

    const data = r.data;
    sscache.set(key, data, TTL.playlistItems);
    res.status(200).json(data);
  } catch (e:any) {
    res.status(500).json({ error: e.message || 'Server error' });
  }
}
