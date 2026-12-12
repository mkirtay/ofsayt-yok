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
afterAll(async () => {
  await prisma?.$disconnect();
  await db?.close();
});
function token(id: string) {
  return JSON.stringify({
    endpoint: 'https://web.push.apple.com/' + id,
    keys: {
      p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
  });
}
it('reconciles only the owner and keys, supports several devices, cascades deletion', async () => {
  const { registerWeb, binding } = subscriptions;
  const a = await prisma.user.create({ data: { email: 'a@example.invalid' } });
  const b = await prisma.user.create({ data: { email: 'b@example.invalid' } });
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

it('isolates dry run, atomically creates unique deliveries and recovers expired leases', async () => {
  const { ingest, claim, deliver, counters, authorized, cleanup } = await import('@/server/push/outbox');
  const { vi } = await import('vitest');
  vi.stubEnv('WEB_PUSH_MODE', 'live');
  const user = await prisma.user.create({ data: { email: 'test@example.invalid', favoriteTeamIds: [10, 11] } });
  const now = Date.now() - 100;
  for (const id of ['a', 'b', 'c', 'd']) {
    await subscriptions.registerWeb(user.id, token(id));
  }
  await prisma.pushToken.updateMany({ data: { createdAt: new Date(now - 600000) } });
  const match = (state_id: number) =>
    ({
      id: 23,
      state_id,
      participants: [
        { name: 'A', id: 10, meta: { location: 'home' } },
        { name: 'B', id: 11, meta: { location: 'away' } },
      ],
      periods: [{ ticking: true, minutes: 1 }],
    }) as unknown as import('@/services/sportmonks/types').SportmonksFixture;
  for (const mode of ['dry-run', 'live'] as const) {
    await ingest(match(1), now - 60000, mode);
    expect((await ingest(match(2), now, mode)).verified).toBe(1);
    expect(await prisma.pushDelivery.count()).toBe(mode === 'live' ? 4 : 0);
  }
  expect((await ingest(match(2), now, 'live')).queued).toBe(0);
  const [a, b] = await Promise.all([claim(2), claim(4)]);
  const rows = [...a, ...b];
  expect(new Set(rows.map((r) => r.tokenId)).size).toBe(4);
  expect(await claim(2)).toEqual([]);
  const metrics = counters();
  const send = vi.fn().mockResolvedValue({ outcome: 'ok' });
  const last = rows[3];
  await prisma.pushDelivery.updateMany({ where: { tokenId: last.tokenId }, data: { availableAt: new Date(0) } });
  const [recovered] = await claim(1);
  expect(recovered.attempts).toBe(2);
  expect(recovered.lease).not.toBe(last.lease);
  await deliver(last, metrics, send);
  expect(send).not.toHaveBeenCalled();
  await deliver(recovered, metrics, send);
  expect(metrics.accepted).toBe(1);
  expect(await authorized(last.eventKey, last.tokenId, 'different')).toBeNull();
  await deliver(rows[0], metrics, async () => ({ outcome: 'gone' }));
  expect(metrics.disabled).toBe(1);
  await prisma.user.update({ where: { id: user.id }, data: { pushStart: false } });
  await deliver(rows[1], metrics, send);
  await prisma.user.update({ where: { id: user.id }, data: { pushStart: true, favoriteTeamIds: [] } });
  await deliver(rows[2], metrics, send);
  expect(send).toHaveBeenCalledOnce();
  expect(await authorized(last.eventKey, last.tokenId, user.id)).toBeNull();
  await cleanup(Date.now() + 864000000);
  expect(await prisma.pushEvent.count()).toBe(0);
  expect(await prisma.pushDelivery.count()).toBe(0);
  vi.unstubAllEnvs();
}, 15000);

it('backfills legacy endpoints without merging owners or touching native registrations', async () => {
  const { readFileSync } = await import('node:fs');
  const migration = readFileSync('prisma/migrations/20261212120000_push_binding/migration.sql', 'utf8');
  await db.db.exec(`
    CREATE TEMP TABLE "PushToken" (id text, token text, platform text, "disabledAt" timestamp);
    INSERT INTO "PushToken" VALUES
      ('a','{"endpoint":"https://web.push.apple.com/abc"}','web',null),
      ('b','{"endpoint":"https://web.push.apple.com/repeated"}','web',null),
      ('c','{"other":1,"endpoint":"https://web.push.apple.com/repeated"}','web',null),
      ('d','invalid','web',null),
      ('e','native','ios',null);
  `);
  try {
    await db.db.exec(migration);
    const { rows } = await db.db.query(
      'SELECT id, "endpointHash" IS NOT NULL AS hashed, "disabledAt" IS NOT NULL AS disabled FROM "PushToken" ORDER BY id',
    );
    expect(rows).toEqual([
      { id: 'a', hashed: true, disabled: false },
      ...['b', 'c', 'd'].map((id) => ({ id, hashed: false, disabled: true })),
      { id: 'e', hashed: false, disabled: false },
    ]);
  } finally {
    await db.db.exec('DROP TABLE pg_temp."PushToken"');
  }
});
