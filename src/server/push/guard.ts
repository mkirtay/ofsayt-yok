import type { NextApiRequest, NextApiResponse } from 'next';
import { requireAuth } from '@/lib/requireAuth';
import { getRedisClient } from '@/lib/redis';
import { hitFixedWindowRateLimit } from '@/lib/rateLimit';
import { BRAND } from '@/config/brand';

export function trustedMutation(req: NextApiRequest) {
  if (req.headers.authorization) return /^Bearer \S+$/i.test(req.headers.authorization) && !req.headers.cookie;
  const origin = req.headers.origin;
  if (!origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return false;
  try {
    const local =
      process.env.NODE_ENV === 'development' && ['localhost', '127.0.0.1'].includes(new URL(origin).hostname);
    return (
      (local || origin === new URL(process.env.NEXT_PUBLIC_SITE_URL || BRAND.siteUrl).origin) &&
      new URL(origin).host === req.headers.host
    );
  } catch {
    return false;
  }
}

export async function guardPush(req: NextApiRequest, res: NextApiResponse, bucket: string, max = 10) {
  res.setHeader('Cache-Control', 'private, no-store');
  const auth = await requireAuth(req, res);
  if (!auth.ok) return;
  if (req.body?.account && req.body.account !== auth.userId) {
    res.status(409).end();
    return;
  }
  if (!trustedMutation(req)) {
    res.status(403).end();
    return;
  }
  if (process.env.NODE_ENV !== 'test' && !getRedisClient()) {
    res.status(503).end();
    return;
  }
  const rl = await hitFixedWindowRateLimit('push:' + bucket + ':' + auth.userId, max, 60000, { failClosed: true });
  if (!rl.success) {
    res.setHeader('Retry-After', String(Math.ceil((rl.resetAt - Date.now()) / 1000)));
    res.status(429).end();
    return;
  }
  return auth.userId;
}
