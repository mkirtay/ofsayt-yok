import type { NextApiRequest, NextApiResponse } from 'next';
import { guardPush } from '@/server/push/guard';
import { binding } from '@/server/push/subscriptions';
import { webPushEnabled } from '@/lib/webPush';
import { prisma } from '@/lib/prisma';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const userId = await guardPush(req, res, 'status', 40);
    if (!userId) return;
    const token = req.body?.token;
    const row = typeof token === 'string' && token.length <= 2048 ? await binding(userId, token) : null;
    const active = !!row && !row.disabledAt;
    const preferences = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { pushStart: true, pushGoal: true, pushFinal: true },
    });
    const language = req.body?.language === 'en' ? 'en' : 'tr';
    if (active && (language !== row.language || Date.now() - row.lastSeenAt.getTime() > 86400000)) {
      await prisma.pushToken.updateMany({ where: { id: row.id, userId }, data: { language, lastSeenAt: new Date() } });
    }
    return res.json({ preferences, enabled: webPushEnabled(), active, binding: active ? row.id : null });
  } catch {
    return res.status(503).end();
  }
}
