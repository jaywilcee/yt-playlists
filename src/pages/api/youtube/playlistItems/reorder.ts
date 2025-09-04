import type { NextApiRequest, NextApiResponse } from 'next';
import { google } from 'googleapis';
import { getTokenSet, setTokenSet } from '@/lib/session';
import { refreshIfNeeded, setCredentials, oauth2Client } from '@/lib/google';
import { sscache } from '@/lib/sscache';

type Update = { playlistItemId: string; playlistId: string; videoId: string; position: number };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const tokenSet = getTokenSet(req); if (!tokenSet) return res.status(401).json({ error: 'Not authenticated' });
    const fresh = await refreshIfNeeded(tokenSet); setCredentials(fresh);
    if (fresh.access_token !== tokenSet.access_token) setTokenSet(res, fresh);

    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const updates: Update[] = Array.isArray(body?.updates) ? body.updates : [];
    if (!updates.length) return res.status(400).json({ error: 'updates[] required' });

    const youtube = google.youtube('v3');
    for (const u of updates) {
      await youtube.playlistItems.update({
        auth: oauth2Client,
        part: ['snippet'],
        requestBody: {
          id: u.playlistItemId,
          snippet: {
            playlistId: u.playlistId,
            position: u.position,
            resourceId: { kind: 'youtube#video', videoId: u.videoId },
          },
        },
      });
    }
    await youtube.playlistItems.update({/* in a loop */});
    for (const u of updates) sscache.invalidatePrefix(`playlistItems:${u.playlistId}`);
    res.status(200).json({ updated: updates.length });
  } catch (e:any) {
    console.error(e);
    res.status(500).json({ error: e.message || 'Server error' });
  }
}
