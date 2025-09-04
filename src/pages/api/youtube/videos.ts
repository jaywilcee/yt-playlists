import type { NextApiRequest, NextApiResponse } from 'next';
import { google } from 'googleapis';
import { getTokenSet, setTokenSet } from '@/lib/session';
import { refreshIfNeeded, setCredentials, oauth2Client } from '@/lib/google';
import { sscache, TTL } from '@/lib/sscache';
import { youtube_v3 } from 'googleapis';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const tokenSet = getTokenSet(req); if (!tokenSet) return res.status(401).json({ error: 'Not authenticated' });
    const fresh = await refreshIfNeeded(tokenSet); setCredentials(fresh);
    if (fresh.access_token !== tokenSet.access_token) setTokenSet(res, fresh);

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const ids: string[] = body?.ids || [];
    if (!ids.length) return res.status(400).json({ error: 'ids[] required' });

    // Split into cached+missing
    const results: any[] = [];
    const missing: string[] = [];
    for (const id of ids) {
      const hit = sscache.get<any>(`video:${id}`);
      if (hit) results.push(hit); else missing.push(id);
    }

    if (missing.length) {
      const youtube = google.youtube('v3');
      for (let i = 0; i < missing.length; i += 50) {
        const slice = missing.slice(i, i + 50);

        const r = await youtube.videos.list({
          auth: oauth2Client,
          part: ['snippet','contentDetails'],
          id: slice,
          maxResults: 50,
        }) as youtube_v3.Schema$VideoListResponse;

        const items = r.items || [];
        for (const v of items) {
          if (v.id) {
            sscache.set(`video:${v.id}`, v, TTL.videos);
            results.push(v);
          }
        }
      }
    }

    res.status(200).json({ items: results });
  } catch (e:any) {
    res.status(500).json({ error: e.message || 'Server error' });
  }
}
