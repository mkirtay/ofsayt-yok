import type { NextApiRequest, NextApiResponse } from 'next';
import { guardPush } from '@/server/push/guard';
import { prisma } from '@/lib/prisma';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).end();
  try {
    const userId = await guardPush(req, res, 'preferences', 30);
    if (!userId) return;
    const { key, value } = req.body ?? {};
    if (!['pushStart', 'pushGoal', 'pushFinal'].includes(key) || typeof value !== 'boolean')
      return res.status(400).end();
    await prisma.user.update({ where: { id: userId }, data: { [key]: value }, select: { id: true } });
    return res.status(204).end();
  } catch {
    return res.status(503).end();
  }
}
