import { createHash } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { parseSubscription } from '@/lib/webPush';

export function device(token: string) {
  const sub = parseSubscription(token);
  if (!sub) return null;
  return {
    endpointHash: createHash('sha256').update(sub.endpoint).digest('hex'),
    token: JSON.stringify(sub),
  };
}

export async function binding(userId: string, token: string) {
  const d = device(token);
  if (!d) return null;
  const row = await prisma.pushToken.findUnique({ where: { endpointHash: d.endpointHash } });
  return row && row.userId === userId && row.platform === 'web' && device(row.token)?.token === d.token ? row : null;
}

export async function registerWeb(userId: string, token: string) {
  const d = device(token);
  if (!d) return 400;
  const current = await binding(userId, token);
  if (current && !current.disabledAt) {
    const result = await prisma.pushToken.updateMany({
      where: { id: current.id, userId, disabledAt: null },
      data: { lastSeenAt: new Date() },
    });
    return result.count ? 204 : 409;
  }
  // A conflicting account or changed keys require a fresh browser subscription.
  const created = await prisma.pushToken.createMany({
    data: [{ userId, ...d, platform: 'web' }],
    skipDuplicates: true,
  });
  return created.count ? 204 : 409;
}
