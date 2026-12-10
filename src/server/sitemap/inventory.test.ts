import { expect, it, vi } from 'vitest';
import { matchesSection, teamsSection } from './sections';

const fixtures = vi.hoisted(() => vi.fn(async () => [{ id: 1, home: { id: 2, name: 'Ordu' }, away: { id: 3, name: 'Van' } }]));
const cache = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/lib/livescoreCache', () => ({
  readCache: (key: string) => cache.get(key),
  writeCache: (key: string, value: unknown) => cache.set(key, value),
}));
vi.mock('@/services/liveScoreService', () => ({ sportmonksFetchFixturesByDate: fixtures }));
vi.mock('@/config/nationalMatches', () => ({ nationalMatchesEnabled: () => false }));
vi.mock('@/server/leagueWeeks', () => ({ loadCurrentSeason: () => null, loadSeasonFixtureHrefs: vi.fn() }));

it('eşzamanlı ve sonraki takım isteği maç envanterini yeniden çekmez', async () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const [matches, teams] = await Promise.all([matchesSection(now), teamsSection(now)]);
  expect(matches.matches).toHaveLength(1);
  expect(teams).toHaveLength(2);
  expect(teams[0]).not.toHaveProperty('lastmod');
  expect(await teamsSection(now)).toEqual(teams);
  expect(fixtures).toHaveBeenCalledTimes(11);
});
