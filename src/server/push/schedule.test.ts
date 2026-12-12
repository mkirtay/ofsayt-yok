import { expect, it, vi } from 'vitest';
vi.mock('@/lib/redis', () => ({ withRedis: async (_fn: unknown, fallback: unknown) => fallback }));
import { acquireCronLock } from '@/server/cronJobs';
it('rejects admission on Redis outage', async () => {
  expect(await acquireCronLock('push-tick')).toBeNull();
});
