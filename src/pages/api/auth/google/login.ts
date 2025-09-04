import type { NextApiRequest, NextApiResponse } from 'next';
import { oauth2Client, YT_SCOPES_READ, YT_SCOPES_WRITE } from '@/lib/google';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const write = req.query.write === '1' || req.query.scope === 'write';
  const redirect = (req.query.redirect as string) || '/';
  const state = Buffer.from(JSON.stringify({ redirect })).toString('base64url');

  const url = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: write ? YT_SCOPES_WRITE : YT_SCOPES_READ,
    state,
  });

  res.redirect(url);
}
