import { google } from 'googleapis';
import type { TokenSet } from '@/lib/session';
const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI = 'http://localhost:3000/api/auth/google/callback' } = process.env as Record<string,string>;
if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) throw new Error('Missing GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET env vars');
export const oauth2Client = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI);
export const YT_SCOPES_READ = ['https://www.googleapis.com/auth/youtube.readonly'];
export const YT_SCOPES_WRITE = ['https://www.googleapis.com/auth/youtube']; // read+write
export function setCredentials(tokens: TokenSet) { oauth2Client.setCredentials(tokens); }
export function isExpired(tokens: TokenSet){ if (!tokens.expiry_date) return false; return Date.now() >= tokens.expiry_date - 60_000; }
export async function refreshIfNeeded(tokens: TokenSet): Promise<TokenSet> {
  setCredentials(tokens);
  // @ts-ignore - method exists at runtime
  const need = !tokens.access_token || (tokens.expiry_date && Date.now() >= tokens.expiry_date - 60_000);
  if (need) {
    const { credentials } = await (oauth2Client as any).refreshAccessToken();
    return { access_token: credentials.access_token as string, refresh_token: (credentials.refresh_token ?? tokens.refresh_token) || undefined, expiry_date: credentials.expiry_date ?? undefined };
  }
  return tokens;
}
