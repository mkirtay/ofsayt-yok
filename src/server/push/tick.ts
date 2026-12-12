import { prisma } from '@/lib/prisma';
import { pushMode, webPushEnabled } from '@/lib/webPush';
import { AF_ID_OFFSET } from '@/services/apiFootball/ids';
import { trackSportmonksFetches } from '@/server/sportmonks/cachedFetch';
import { cleanup, counters, drain } from './outbox';
import { poll } from './provider';

export async function runPushTick() {
  const mode = pushMode();
  if (mode === 'off') return { disabled: 1 };
  const start = Date.now();
  const metrics = counters();
  if (mode === 'live') {
    if (!webPushEnabled()) throw new Error('push configuration');
    Object.assign(metrics, await cleanup());
  }
  const rows = await prisma.user.findMany({
    where: {
      pushTokens: { some: { platform: 'web', disabledAt: null, endpointHash: { not: null } } },
      OR: [{ pushStart: true }, { pushGoal: true }, { pushFinal: true }],
      favoriteTeamIds: { isEmpty: false },
    },
    select: { favoriteTeamIds: true },
  });
  const favorites = new Set(rows.flatMap((r) => r.favoriteTeamIds).filter((id) => id > 0 && id < AF_ID_OFFSET));
  const source = Date.now();
  let provider: Record<string, number> = {};
  if (favorites.size) {
    const tracked = await trackSportmonksFetches(async () => {
      try {
        return await poll(favorites, mode, start + 27000);
      } catch {
        return { providerError: 1 };
      }
    });
    provider = {
      ...tracked.value,
      calls: tracked.calls,
      upstream: tracked.upstream,
      stale: Number(tracked.stale),
      providerMs: Date.now() - source,
    };
  }
  // Even if no fixtures are available, process retries independently.
  if (mode === 'live') await drain(start + 49000, metrics);
  const backlog = await prisma.pushDelivery.count({ where: { state: { in: ['pending', 'leased'] } } });
  return { ...metrics, ...provider, backlog, teams: favorites.size, dryRun: Number(mode === 'dry-run') };
}
