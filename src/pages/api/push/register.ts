import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { guardPush } from '@/server/push/guard';
import { captureError } from '@/lib/logger';
import { optionalString, readJsonBody } from '@/lib/gundem/validation';
import { parseSubscription } from '@/lib/webPush';

const PLATFORMS = ['ios', 'android', 'web'];
const MAX_TOKEN_LENGTH = 1024;

/**
 * POST: cihaz push token'ını kaydeder/yeniler (token benzersiz; başka kullanıcıdaysa bu kullanıcıya devredilir).
 * DELETE: token'ı siler (çıkış yaparken). Web gönderimi: server/push/tick.ts (büyüme raporu 3.1); mobil gönderim Faz B.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST' && req.method !== 'DELETE') {
    res.setHeader('Allow', 'POST, DELETE');
    return res.status(405).end();
  }

  try {
    const userId = await guardPush(req, res, 'register');
    if (!userId) return;
    const input = readJsonBody(req);
    const token = optionalString(input.token, MAX_TOKEN_LENGTH);
    if (!token) return res.status(400).json({ error: 'Geçersiz token.' });

    if (req.method === 'DELETE') {
      await prisma.pushToken.deleteMany({ where: { token, userId } });
      return res.status(204).end();
    }

    const platform = typeof input.platform === 'string' ? input.platform : '';
    if (!PLATFORMS.includes(platform)) {
      return res.status(400).json({ error: 'Geçersiz platform (ios, android veya web).' });
    }
    // Web: token = Push API abonelik JSON'u (endpoint + anahtarlar); bozuk abonelik kaydedilmez (lib/webPush.ts).
    if (platform === 'web' && !parseSubscription(token)) return res.status(400).json({ error: 'Geçersiz web aboneliği.' });

    const now = new Date();
    await prisma.pushToken.upsert({
      where: { token },
      create: { userId, token, platform },
      update: { userId, platform, lastSeenAt: now, disabledAt: null },
    });
    return res.status(204).end();
  } catch {
    captureError('push:register', new Error('registration failed'));
    return res.status(500).json({ error: 'Sunucu hatası.' });
  }
}
