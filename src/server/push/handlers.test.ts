import { beforeEach, expect, it, vi } from 'vitest';
import type { NextApiRequest, NextApiResponse } from 'next';
const m = vi.hoisted(() => ({
  send: vi.fn(),
  enabled: vi.fn(),
  remove: vi.fn(),
  guard: vi.fn(),
  binding: vi.fn(),
  update: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({ prisma: { pushToken: { deleteMany: m.remove }, user: { update: m.update } } }));
vi.mock('@/lib/webPush', () => ({ transmit: m.send, webPushEnabled: m.enabled }));
vi.mock('./guard', () => ({ guardPush: m.guard }));
vi.mock('./subscriptions', () => ({ binding: m.binding }));
import testDevice from '@/pages/api/push/test';
import preferences from '@/pages/api/push/preferences';

const call = async (handler: typeof testDevice, body: object) => {
  const res = { status: vi.fn().mockReturnThis(), end: vi.fn() };
  await handler({ method: 'POST', body } as NextApiRequest, res as unknown as NextApiResponse);
  return res.status.mock.calls[0]?.[0];
};
beforeEach(() => {
  vi.resetAllMocks();
  m.enabled.mockReturnValue(true);
  m.guard.mockResolvedValue('owner');
  m.binding.mockResolvedValue({ id: 'device', token: 'stored' });
});
it('accepts only the current verified device, with a fixed payload and a dedicated rate limit', async () => {
  const body = { token: 'input', title: 'forged', url: 'https://example.invalid', userId: 'other' };
  m.guard.mockResolvedValueOnce(undefined);
  await call(testDevice, body);
  expect(m.binding).not.toHaveBeenCalled();
  m.enabled.mockReturnValueOnce(false);
  expect(await call(testDevice, body)).toBe(503);
  m.binding.mockResolvedValueOnce(null).mockResolvedValueOnce({ disabledAt: new Date() });
  for (let i = 0; i < 2; i++) expect(await call(testDevice, body)).toBe(404);
  expect(m.send).not.toHaveBeenCalled();
  m.send.mockResolvedValueOnce({ outcome: 'ok' }).mockResolvedValueOnce({ outcome: 'gone' });
  expect(await call(testDevice, body)).toBe(202);
  expect(m.guard.mock.calls[0].slice(2)).toEqual(['test', 2]);
  expect(m.binding).toHaveBeenCalledWith('owner', 'input');
  expect(m.send).toHaveBeenCalledWith(
    'stored',
    { binding: 'device', test: true, expires: expect.any(Number) },
    expect.any(Number),
  );
  expect(await call(testDevice, body)).toBe(502);
  expect(m.remove).toHaveBeenCalledWith({ where: { id: 'device', userId: 'owner' } });
});
it('allows only explicit booleans and scoped account preferences', async () => {
  for (const body of [
    { key: 'role', value: true },
    { key: 'pushGoal', value: 'false' },
  ])
    expect(await call(preferences, body)).toBe(400);
  expect(m.update).not.toHaveBeenCalled();
  expect(await call(preferences, { key: 'pushGoal', value: false, userId: 'other' })).toBe(204);
  expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'owner' }, data: { pushGoal: false } }));
});
