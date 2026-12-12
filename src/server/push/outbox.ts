import { randomUUID } from 'node:crypto';
import { Prisma, type PushDelivery } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { pushMode, transmit, type Result } from '@/lib/webPush';
import type { SportmonksFixture } from '@/services/sportmonks/types';
import { advance, ttl, type Kind, type Notice, type Snapshot } from './events';

export const preference = (kind: Kind) =>
  kind === 'MATCH_STARTED' ? 'pushStart' : kind === 'MATCH_FINISHED' ? 'pushFinal' : 'pushGoal';
type Mode = 'live' | 'dry-run';
const maxAttempts = 4;
export const snapshotKey = (mode: Mode, id: number) => mode + ':sm:' + id;

export async function ingest(f: SportmonksFixture, at: number, mode: Mode) {
  const key = snapshotKey(mode, f.id);
  return prisma.$transaction(async (tx) => {
    await tx.pushSnapshot.createMany({ data: [{ key, data: Prisma.JsonNull }], skipDuplicates: true });
    const [row] = await tx.$queryRaw<
      { data: Snapshot | null }[]
    >`SELECT data FROM "PushSnapshot" WHERE key=${key} FOR UPDATE`;
    const step = advance(f, at, row.data, Date.now());
    const summary = { detected: 0, verified: 0, queued: 0, duplicates: 0 };
    if (!step) return summary;
    await tx.pushSnapshot.update({ where: { key }, data: { data: step.next } });
    summary.detected =
      step.next.marks.filter((m) => m.firstSeen === at && m.phase === 'pending').length +
      step.events.filter((e) => e.kind !== 'GOAL').length;
    summary.verified = step.events.length;
    if (mode === 'dry-run') return summary;
    if (step.invalidated.length)
      await tx.pushEvent.updateMany({ where: { key: { in: step.invalidated } }, data: { cancelled: true } });
    for (const n of step.events) {
      const expiresAt = new Date(n.firstSeen + ttl[n.kind] * 1000);
      const created = await tx.pushEvent.createMany({
        data: [{ key: n.key, kind: n.kind, notice: n, expiresAt }],
        skipDuplicates: true,
      });
      if (!created.count) {
        summary.duplicates++;
        continue;
      }
      const pref = Prisma.raw('u."' + preference(n.kind) + '"');
      const correction = n.correctionOf
        ? Prisma.sql`AND EXISTS (
        SELECT 1 FROM "PushDelivery" d WHERE d."tokenId"=p.id AND d."eventKey"=${n.correctionOf} AND d.state='accepted'
      )`
        : Prisma.empty;
      // One set-based insert, no subscription keys or user list materialized in the worker.
      summary.queued += await tx.$executeRaw`
        INSERT INTO "PushDelivery" ("eventKey","tokenId",owner,"expiresAt")
        SELECT ${n.key},p.id,p."userId",${expiresAt} FROM "PushToken" p JOIN "User" u ON u.id=p."userId"
        WHERE p.platform='web' AND p."disabledAt" IS NULL AND p."endpointHash" IS NOT NULL
          AND p."createdAt" <= ${new Date(n.firstSeen)} AND ${pref}
          AND u."favoriteTeamIds" && ARRAY[${Prisma.join(n.teams)}]::int[] ${correction}
        ON CONFLICT DO NOTHING`;
    }
    return summary;
  });
}

export async function claim(limit: number) {
  const lease = randomUUID();
  return prisma.$queryRaw<PushDelivery[]>`
    WITH due AS (
      SELECT "eventKey","tokenId" FROM "PushDelivery"
      WHERE state IN ('pending','leased') AND "availableAt" <= now()
        AND "expiresAt" > now() AND attempts < ${maxAttempts}
      ORDER BY "availableAt","eventKey","tokenId" LIMIT ${limit} FOR UPDATE SKIP LOCKED
    )
    UPDATE "PushDelivery" d SET state='leased', lease=${lease},
      "availableAt"=now()+interval '30 seconds', attempts=attempts+1
    FROM due WHERE d."eventKey"=due."eventKey" AND d."tokenId"=due."tokenId" RETURNING d.*`;
}

// Called again by the service worker through an authenticated, no-store request.
export async function authorized(eventKey: string, tokenId: string, owner: string, lease?: string) {
  const delivery = await prisma.pushDelivery.findFirst({
    where: {
      eventKey,
      tokenId,
      owner,
      expiresAt: { gt: new Date() },
      ...(lease
        ? { lease, state: 'leased', availableAt: { gt: new Date() } }
        : { state: { in: ['leased', 'accepted'] } }),
      event: { cancelled: false },
      device: { userId: owner, platform: 'web', disabledAt: null, endpointHash: { not: null } },
    },
    include: {
      event: true,
      device: {
        include: { user: { select: { favoriteTeamIds: true, pushStart: true, pushGoal: true, pushFinal: true } } },
      },
    },
  });
  if (!delivery) return null;
  const n = delivery.event.notice as Notice;
  const user = delivery.device.user;
  if (!user[preference(n.kind)] || !n.teams.some((id) => user.favoriteTeamIds.includes(id))) return null;
  return { notice: n, device: delivery.device };
}

export function transition(result: Result, attempts: number, expires: number, now: number) {
  const delay = Math.max(result.retryMs ?? 0, 10000 * 2 ** (attempts - 1));
  if (result.outcome === 'ok') return { state: 'accepted' };
  if (result.outcome !== 'retry' || attempts >= maxAttempts) return { state: 'failed' };
  return now + delay >= expires ? { state: 'expired' } : { state: 'pending', availableAt: new Date(now + delay) };
}

export const counters = () => ({
  accepted: 0,
  failed: 0,
  retried: 0,
  expired: 0,
  disabled: 0,
  skipped: 0,
  latencyMs: 0,
});
export async function deliver(row: PushDelivery, metrics: ReturnType<typeof counters>, send = transmit) {
  const { eventKey, tokenId, owner, lease, attempts } = row;
  if (!lease || pushMode() !== 'live') return;
  const where = { eventKey, tokenId, lease, state: 'leased' };
  const check = await authorized(eventKey, tokenId, owner, lease);
  if (!check) {
    metrics.skipped++;
    await prisma.pushDelivery.updateMany({ where, data: { state: 'skipped', lease: null } });
    return;
  }
  const expires = row.expiresAt.getTime();
  const result = await send(check.device.token, { binding: tokenId, eventKey, expires }, expires);
  if (result.outcome === 'gone') {
    metrics.disabled += (
      await prisma.pushToken.deleteMany({ where: { id: tokenId, userId: owner, token: check.device.token } })
    ).count;
    return;
  }
  const data = transition(result, attempts, expires, Date.now());
  const updated = await prisma.pushDelivery.updateMany({ where, data: { ...data, lease: null } });
  if (!updated.count) return;
  if (data.state === 'accepted') {
    metrics.accepted++;
    metrics.latencyMs += Date.now() - check.notice.firstSeen;
  } else if (data.state === 'pending') metrics.retried++;
  else if (data.state === 'expired') metrics.expired++;
  else metrics.failed++;
}

export async function drain(until: number, metrics: ReturnType<typeof counters>) {
  if (pushMode() !== 'live') return;
  for (let batch = 0; batch < 25 && Date.now() + 7500 < until; batch++) {
    const rows = await claim(6);
    if (!rows.length) {
      // A second minute may be too late for a goal verified on the following tick.
      if (!metrics.retried) break;
      const retry = await prisma.pushDelivery.findFirst({
        where: { state: 'pending', attempts: { gt: 0 } },
        orderBy: { availableAt: 'asc' },
        select: { availableAt: true },
      });
      if (!retry || retry.availableAt.getTime() + 7500 >= until) break;
      await new Promise((resolve) => setTimeout(resolve, Math.max(50, retry.availableAt.getTime() - Date.now())));
      continue;
    }
    await Promise.all(rows.map((row) => deliver(row, metrics)));
  }
}

export async function cleanup(now = Date.now()) {
  const day = 86400000;
  const expired = await prisma.pushDelivery.updateMany({
    where: { state: { in: ['pending', 'leased'] }, expiresAt: { lte: new Date(now) } },
    data: { state: 'expired', lease: null },
  });
  const failed = await prisma.pushDelivery.updateMany({
    where: { state: 'leased', availableAt: { lte: new Date(now) }, attempts: { gte: maxAttempts } },
    data: { state: 'failed', lease: null },
  });
  await prisma.pushEvent.deleteMany({ where: { expiresAt: { lt: new Date(now - 7 * day) } } });
  await prisma.pushSnapshot.deleteMany({ where: { updatedAt: { lt: new Date(now - 2 * day) } } });
  await prisma.pushToken.deleteMany({ where: { platform: 'web', disabledAt: { lt: new Date(now - 7 * day) } } });
  return { expired: expired.count, failed: failed.count };
}
