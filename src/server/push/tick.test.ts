import { afterEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ users: vi.fn(), poll: vi.fn(), drain: vi.fn(), enabled: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { user: { findMany: h.users }, pushDelivery: { count: async () => 0 } } }));
vi.mock('./provider', () => ({ poll: h.poll }));
vi.mock('./outbox', () => ({ cleanup: async () => ({}), drain: h.drain, counters: () => ({}) }));
vi.mock('@/lib/webPush', async (original) => ({
  ...(await original<typeof import('@/lib/webPush')>()),
  webPushEnabled: h.enabled,
}));
import { runPushTick } from './tick';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
it('skips on off/missing configuration, rejects DB failure and skips provider with no subscriptions', async () => {
  vi.stubEnv('WEB_PUSH_MODE', 'off');
  expect(await runPushTick()).toEqual({ disabled: 1 });
  vi.stubEnv('WEB_PUSH_MODE', 'live');
  await expect(runPushTick()).rejects.toThrow('configuration');
  h.enabled.mockReturnValue(true);
  h.users.mockRejectedValueOnce(new Error('db'));
  await expect(runPushTick()).rejects.toThrow('db');
  h.users.mockResolvedValue([]);
  await runPushTick();
  expect(h.poll).not.toHaveBeenCalled();
  expect(h.drain).toHaveBeenCalledOnce();
});
it('deduplicates teams, omits AF, drains deliveries even if provider fails', async () => {
  vi.stubEnv('WEB_PUSH_MODE', 'live');
  h.enabled.mockReturnValue(true);
  h.users.mockResolvedValue([{ favoriteTeamIds: [34, 34, 2000000001] }, { favoriteTeamIds: [88] }]);
  h.poll.mockRejectedValue(new Error('provider'));
  expect(await runPushTick()).toMatchObject({ providerError: 1 });
  expect(h.poll.mock.calls[0][0]).toEqual(new Set([34, 88]));
  expect(h.drain).toHaveBeenCalledOnce();
});
it('dry run has no outbound delivery', async () => {
  vi.stubEnv('WEB_PUSH_MODE', 'dry-run');
  h.users.mockResolvedValue([{ favoriteTeamIds: [34] }]);
  expect(await runPushTick()).toMatchObject({ dryRun: 1 });
  expect(h.drain).not.toHaveBeenCalled();
});
