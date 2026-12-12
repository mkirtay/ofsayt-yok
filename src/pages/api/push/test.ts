import type { NextApiRequest, NextApiResponse } from 'next';
import { guardPush } from '@/server/push/guard';
import { binding } from '@/server/push/subscriptions';
import { transmit, webPushEnabled } from '@/lib/webPush';
import { prisma } from '@/lib/prisma';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const userId = await guardPush(req, res, 'test', 2);
    if (!userId) return;
    if (!webPushEnabled()) return res.status(503).end();
    const token = req.body?.token;
    const row = typeof token === 'string' && token.length <= 2048 && (await binding(userId, token));
    if (!row || row.disabledAt) return res.status(404).end();
    const expires = Date.now() + 60000;
    const result = await transmit(row.token, { binding: row.id, test: true, expires }, expires);
    if (result.outcome === 'gone') await prisma.pushToken.deleteMany({ where: { id: row.id, userId } });
    return res.status(result.outcome === 'ok' ? 202 : 502).end();
  } catch {
    return res.status(503).end();
  }
}
