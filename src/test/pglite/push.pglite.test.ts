import { afterAll, beforeAll, expect, it } from 'vitest';
import { createECDH, randomBytes } from 'node:crypto';
import { startPgliteServer, type PgliteServer } from './pgliteServer';

let db: PgliteServer;
let prisma: typeof import('@/lib/prisma').prisma;
let subscriptions: typeof import('@/server/push/subscriptions');
beforeAll(async () => {
  db = await startPgliteServer();
  process.env.DATABASE_URL = db.url;
  ({ prisma } = await import('@/lib/prisma'));
  subscriptions = await import('@/server/push/subscriptions');
}, 60000);
afterAll(async () => { await prisma?.$disconnect(); await db?.close(); });
function token(id: string) {
  return JSON.stringify({ endpoint: 'https://web.push.apple.com/' + id,
    keys: { p256dh: createECDH('prime256v1').generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') } });
}
it('reconciles only the owner and keys, supports several devices, cascades deletion', async () => {
  const { registerWeb, binding } = subscriptions;
  const a = await prisma.user.create({ data: { email:'a@example.invalid' } });
  const b = await prisma.user.create({ data: { email:'b@example.invalid' } });
  const first = token('one');
  expect(await registerWeb(a.id, first)).toBe(204);
  expect(await registerWeb(a.id, first)).toBe(204);
  expect(await registerWeb(b.id, first)).toBe(409);
  expect(await registerWeb(b.id, token('one'))).toBe(409);
  expect(await binding(b.id, first)).toBeNull();
  expect(await binding(a.id, token('one'))).toBeNull();
  expect(await registerWeb(a.id, token('two'))).toBe(204);
  expect(await prisma.pushToken.count()).toBe(2);
  await prisma.user.delete({ where: { id: a.id } });
  expect(await prisma.pushToken.count()).toBe(0);
});
