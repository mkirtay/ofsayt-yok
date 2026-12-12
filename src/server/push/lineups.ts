// Retained for a later release. No scheduler imports or invokes this function.
import { readCache, writeCache } from '@/lib/livescoreCache';
import { buildMatchHref } from '@/utils/matchUrl';
import type { Match } from '@/models/liveScore';
import type { PushPayload } from '@/lib/webPush';

const DAY = 86_400;
const MAX_LINEUP_CHECKS = 12;

export type PushEvent = { teamIds: number[]; payload: PushPayload };

const teamIdsOf = (m: Match) => [Number(m.home?.id ?? m.home_id), Number(m.away?.id ?? m.away_id)].filter((n) => Number.isInteger(n) && n > 0);

export async function collectLineups(favs: Set<number>) {
  const { getFixturesByDate, getMatchLineups } = await import('@/services/liveScoreService');
  const events: PushEvent[] = [];
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = (await getFixturesByDate(today)).filter((m) => m.status === 'NOT STARTED' && teamIdsOf(m).some((id) => favs.has(id)));
  let checks = 0;
  for (const m of upcoming) {
    if (checks >= MAX_LINEUP_CHECKS) break;
    const key = `push:lineup:${m.id}`;
    if (await readCache(key)) continue;
    checks += 1;
    const lu = await getMatchLineups(String(m.id));
    if (!lu?.confirmed) continue;
    await writeCache(key, 1, 2 * DAY);
    events.push({
      teamIds: teamIdsOf(m),
      payload: { title: 'Kadrolar açıklandı', body: `${m.home.name} - ${m.away.name}: ilk 11'ler belli oldu.`, url: buildMatchHref({ id: m.id, home: { name: m.home.name }, away: { name: m.away.name } }), tag: `lineup-${m.id}` },
    });
  }
  return events;
}
