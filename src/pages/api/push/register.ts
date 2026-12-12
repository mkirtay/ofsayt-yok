import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { guardPush } from '@/server/push/guard';
import { optionalString, readJsonBody } from '@/lib/gundem/validation';
import { binding, registerWeb } from '@/server/push/subscriptions';
import { webPushEnabled } from '@/lib/webPush';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST' && req.method !== 'DELETE') {
    res.setHeader('Allow', 'POST, DELETE');
    return res.status(405).end();
  }
  try {
    const userId = await guardPush(req, res, 'register');
    if (!userId) return;
    const input = readJsonBody(req);
    const token = optionalString(input.token, 2048);
    if (req.method === 'DELETE' && typeof input.binding === 'string') {
      await prisma.pushToken.deleteMany({ where: { id: input.binding, platform: 'web', userId } });
      return res.status(204).end();
    }
    if (!token) return res.status(400).end();
    if (req.method === 'DELETE') {
      const web = await binding(userId, token);
      await prisma.pushToken.deleteMany({ where: web ? { id: web.id, userId } : { token, userId } });
      return res.status(204).end();
    }
    const platform = input.platform;
    if (platform === 'web') {
      if (!webPushEnabled()) return res.status(503).end();
      return res.status(await registerWeb(userId, token)).end();
    }
    if ((platform !== 'ios' && platform !== 'android') || token.length > 1024 || token.startsWith('{'))
      return res.status(400).end();
    // Preserve native re-login transfer, never convert a web token into a mobile token.
    await prisma.pushToken.upsert({
      where: { token, platform: { in: ['ios', 'android'] } },
      create: { userId, token, platform },
      update: { userId, platform, lastSeenAt: new Date(), disabledAt: null },
    });
    return res.status(204).end();
  } catch {
    return res.status(503).end();
  }
}
