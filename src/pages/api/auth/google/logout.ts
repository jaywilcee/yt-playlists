import type { NextApiRequest, NextApiResponse } from 'next';
import { clearTokenSet } from '@/lib/session';
export default async function handler(_req: NextApiRequest, res: NextApiResponse) {
  clearTokenSet(res); res.status(200).json({ ok: true });
}
