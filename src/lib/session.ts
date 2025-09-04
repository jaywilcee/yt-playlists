import { serialize, parse } from 'cookie';
const COOKIE_NAME = 'yt_auth';
const MAX_AGE = 60 * 60 * 24 * 7; // 7 days
export type TokenSet = { access_token: string; refresh_token?: string; expiry_date?: number; };
export function getTokenSet(req: any): TokenSet | null {
  const cookies = req.headers?.cookie ? parse(req.headers.cookie) : {};
  const raw = cookies[COOKIE_NAME]; if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}
export function setTokenSet(res: any, tokens: TokenSet) {
  const cookie = serialize(COOKIE_NAME, JSON.stringify(tokens), { httpOnly: true, sameSite: 'lax', secure: false, path: '/', maxAge: MAX_AGE });
  res.setHeader('Set-Cookie', cookie);
}
export function clearTokenSet(res: any) {
  const cookie = serialize(COOKIE_NAME, '', { httpOnly: true, sameSite: 'lax', secure: false, path: '/', maxAge: 0 });
  res.setHeader('Set-Cookie', cookie);
}
