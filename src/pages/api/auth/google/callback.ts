import type { NextApiRequest, NextApiResponse } from 'next';
import { oauth2Client } from '@/lib/google';
import { setTokenSet } from '@/lib/session';
import type { TokenSet } from '@/lib/session';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const code = req.query.code as string | undefined;
  if (!code) return res.status(400).send('Missing code');

  const stateRaw = (req.query.state as string) || '';
  let redirect = '/';
  try {
    if (stateRaw) {
      const parsed = JSON.parse(Buffer.from(stateRaw, 'base64url').toString('utf8'));
      if (parsed?.redirect) redirect = parsed.redirect;
    }
  } catch {}

  const { tokens } = await oauth2Client.getToken(code);
  const tokenSet: TokenSet = {
    access_token: tokens.access_token as string,
    refresh_token: tokens.refresh_token ?? undefined,
    expiry_date: tokens.expiry_date ?? undefined,
  };
  setTokenSet(res, tokenSet);
  res.redirect(redirect);
}
