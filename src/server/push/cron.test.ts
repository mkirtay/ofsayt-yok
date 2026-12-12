import type { NextApiRequest, NextApiResponse } from 'next';
import { expect, it, vi } from 'vitest';
const tick = vi.hoisted(() => vi.fn().mockResolvedValue({ verified: 1 }));
vi.mock('./tick', () => ({ runPushTick: tick }));
vi.mock('@/lib/redis', () => ({
  withRedis: async (fn: (redis: object) => unknown) => {
    return fn(redis);
  },
}));
const held = new Set<string>();
const redis = {
  get: async () => null,
  set: async (key: string, value: string, opts: { nx?: boolean }) => {
    if (opts?.nx && held.has(key)) return null;
    held.add(key);
    return 'OK';
  },
};
import handler from '@/pages/api/cron/push-tick';

it('accepts only one authenticated POST per scheduler window, with no query secrets', async () => {
  vi.stubEnv('CRON_SECRET', 'test-only');
  vi.stubEnv('WEB_PUSH_MODE', 'dry-run');
  const call = async (authorization = 'Bearer test-only', method = 'POST', query = {}) => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn(), end: vi.fn() };
    await handler({ method, headers: { authorization }, query } as NextApiRequest, res as unknown as NextApiResponse);
    return res.status.mock.calls[0]?.[0];
  };
  expect(await call('')).toBe(401);
  expect(await call(undefined, 'GET')).toBe(405);
  expect(await call(undefined, 'POST', { secret: 'ignored' })).toBe(400);
  expect((await Promise.all([call(), call()])).sort()).toEqual([202, 503]);
  expect(tick).toHaveBeenCalledOnce();
  vi.stubEnv('WEB_PUSH_KILL_SWITCH', '1');
  await call();
  expect(tick).toHaveBeenCalledOnce();
  vi.unstubAllEnvs();
});
