import { fetchSportmonksCached, type SportmonksQuery } from '@/server/sportmonks/cachedFetch';
import { LIVE_INCLUDE, LIVE_MAX_PAGES, LIVE_PER_PAGE } from '@/server/liveMatch';
import { SPORTMONKS_LIST_PARAMS, MATCH_CORE_INCLUDE, MATCH_CORE_FILTERS } from '@/services/liveScoreService';
import { isInplayPoolCoolingDown } from '@/lib/gundem/bot/tick';
import { AF_ID_OFFSET } from '@/services/apiFootball/ids';
import { prisma } from '@/lib/prisma';
import { cacheKeyPrefix } from '@/lib/cacheNamespace';
import { withRedis } from '@/lib/redis';
import type { SportmonksFixture, SportmonksEnvelope } from '@/services/sportmonks/types';
import { liveStates, finals, type Snapshot } from './events';
import { ingest } from './outbox';

type Sample = { fixture: SportmonksFixture; at: number };
const minute = 60000;

async function fetchPage<T>(path: string, query: SportmonksQuery, deadline: number) {
  if (Date.now() + 2100 >= deadline) throw new Error('budget');
  const r = await fetchSportmonksCached('football/' + path, query, { origin: 'server', timeoutMs: 2000 });
  if (r.stale || r.rateLimited || r.status !== 200 || !r.fetchedAt) throw new Error('provider');
  return { envelope: r.body as SportmonksEnvelope<T>, at: r.fetchedAt };
}
async function list(
  path: string,
  query: SportmonksQuery,
  size: number,
  cap: number,
  deadline: number,
  summary: { partial: number },
) {
  const samples: Sample[] = [];
  for (let page = 1; page <= cap; page++) {
    const { envelope, at } = await fetchPage<SportmonksFixture[]>(
      path,
      { ...query, per_page: String(size), page: String(page) },
      deadline,
    );
    for (const fixture of envelope.data ?? []) samples.push({ fixture, at });
    if (!envelope.pagination?.has_more) return samples;
  }
  summary.partial++;
  // Never infer a finish from truncation. Any missing active fixture must be checked individually.
  return samples;
}

export function relevant(f: SportmonksFixture, favorites: Set<number>, now: number) {
  if (!f.id || f.id >= AF_ID_OFFSET || !f.participants?.some((p) => favorites.has(p.id))) return false;
  const start = Date.parse((f.starting_at ?? '').replace(' ', 'T') + 'Z');
  const state = f.state_id ?? f.state?.id ?? 0;
  return liveStates.includes(state) || (state === 1 && start - now <= 10 * minute && start - now >= -30 * minute);
}

export async function poll(favorites: Set<number>, mode: 'live' | 'dry-run', deadline: number) {
  const summary = { detected: 0, verified: 0, queued: 0, duplicates: 0, limited: 0, partial: 0 };
  const now = Date.now();
  if (await isInplayPoolCoolingDown(new Date(now))) return { ...summary, limited: 1 };
  const date = (offset: number) => new Date(now + offset).toISOString().slice(0, 10);
  const dates = new Set([date(0), date(-4 * 3600000), date(10 * minute)]);
  const idleKey = cacheKeyPrefix() + 'push:idle:' + mode;
  // Only skip discovery when no tracked fixture is nearby. TTL is shorter than the kickoff window.
  if (await withRedis((r) => r.get(idleKey), null)) return summary;
  const nearby = new Map<number, Sample>();
  for (const day of dates) {
    const rows = await list('fixtures/date/' + day, SPORTMONKS_LIST_PARAMS, 50, 24, deadline, summary);
    for (const s of rows) if (relevant(s.fixture, favorites, now)) nearby.set(s.fixture.id, s);
  }
  // Like the X bot: disappearance alone is never a final. Recheck the last active fixtures.
  const recent = await prisma.pushSnapshot.findMany({
    where: { key: { startsWith: mode + ':sm:' }, updatedAt: { gte: new Date(now - 4 * minute) } },
    select: { key: true, data: true },
  });
  const active = new Set<number>();
  for (const row of recent) {
    const snap = row.data as Snapshot;
    if (
      snap?.started &&
      ((!snap.finished && (liveStates.includes(snap.state) || finals.includes(snap.state))) ||
        snap.marks?.some((m) => m.phase === 'verified' && m.missing))
    )
      active.add(Number(row.key.split(':')[2]));
  }
  if (!nearby.size && !active.size) {
    await withRedis((r) => r.set(idleKey, 1, { ex: 240 }), null);
    return summary;
  }
  const observe = async ({ fixture, at }: Sample) => {
    if (Date.now() + 500 >= deadline) {
      summary.partial++;
      return;
    }
    const result = await ingest(fixture, at, mode);
    for (const key of ['detected', 'verified', 'queued', 'duplicates'] as const) summary[key] += result[key];
  };
  const needLive =
    active.size ||
    [...nearby.values()].some(
      ({ fixture: f }) =>
        liveStates.includes(f.state_id ?? f.state?.id ?? 0) ||
        Date.parse((f.starting_at ?? '').replace(' ', 'T') + 'Z') <= now + minute,
    );
  if (needLive) {
    const live = await list(
      'livescores/inplay',
      { include: LIVE_INCLUDE },
      LIVE_PER_PAGE,
      LIVE_MAX_PAGES,
      deadline,
      summary,
    );
    for (const sample of live) {
      if (!relevant(sample.fixture, favorites, now)) continue;
      await observe(sample);
      active.delete(sample.fixture.id);
      nearby.delete(sample.fixture.id);
    }
  }
  for (const sample of nearby.values()) {
    const f = sample.fixture;
    if (liveStates.includes(f.state_id ?? f.state?.id ?? 0)) active.add(f.id);
    else if (!active.has(f.id)) await observe(sample);
  }
  let remaining = 8;
  for (const id of active) {
    if (remaining-- <= 0 || Date.now() + 2100 >= deadline) {
      summary.partial++;
      continue;
    }
    const { envelope, at } = await fetchPage<SportmonksFixture>(
      'fixtures/' + id,
      { include: MATCH_CORE_INCLUDE, filters: MATCH_CORE_FILTERS },
      deadline,
    );
    const f = envelope.data;
    if (f?.id === id && f.participants?.some((p) => favorites.has(p.id))) await observe({ fixture: f, at });
  }
  return summary;
}
