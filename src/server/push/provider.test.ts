import { beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ get: vi.fn(), ingest: vi.fn(), recent: vi.fn(), cool: vi.fn() }));
vi.mock('@/lib/redis', () => ({ withRedis: async () => null }));
vi.mock('@/lib/prisma', () => ({ prisma: { pushSnapshot: { findMany: h.recent } } }));
vi.mock('@/server/sportmonks/cachedFetch', () => ({ fetchSportmonksCached: h.get }));
vi.mock('@/lib/gundem/bot/tick', () => ({ isInplayPoolCoolingDown: h.cool }));
vi.mock('./outbox', () => ({ ingest: h.ingest }));
import { poll } from './provider';
const run = () => poll(new Set([10]), 'dry-run', Date.now() + 20000);
beforeEach(() => {
  vi.resetAllMocks();
  h.recent.mockResolvedValue([]);
  h.ingest.mockResolvedValue({ detected: 1, verified: 1, queued: 0, duplicates: 0 });
});
it.each([{ stale: true, status: 200 }, { status: 429 }, { status: 503 }])(
  'rejects stale and failed provider reads %o',
  async (result) => {
    h.get.mockResolvedValue(result);
    await expect(run()).rejects.toThrow('provider');
    expect(h.ingest).not.toHaveBeenCalled();
  },
);
it('respects cooldown and idle windows', async () => {
  h.cool.mockResolvedValueOnce(true);
  expect((await run()).limited).toBe(1);
  expect(h.get).not.toHaveBeenCalled();
  h.get.mockResolvedValue({ status: 200, fetchedAt: Date.now(), body: { data: [] } });
  await run();
  expect(h.get.mock.calls.every(([path]) => path.includes('fixtures/date'))).toBe(true);
});
it('verifies a disappeared active match via fixture instead of assuming full time', async () => {
  h.recent.mockResolvedValue([{ key: 'dry-run:sm:21', data: { started: true, state: 2 } }]);
  const f = { id: 21, state_id: 5, participants: [{ id: 10 }] };
  h.get.mockImplementation(async (path) => ({
    status: 200,
    fetchedAt: Date.now(),
    body: { data: path.endsWith('/21') ? f : [] },
  }));
  await run();
  expect(h.ingest).toHaveBeenCalledWith(f, expect.any(Number), 'dry-run');
});
