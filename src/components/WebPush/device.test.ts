import { expect, it, vi } from 'vitest';
import { capability } from './device';

it('requires Home Screen on iOS, checks permission without prompting', () => {
  const nav = { userAgent: 'iPhone', serviceWorker: {} } as unknown as Navigator;
  const requestPermission = vi.fn();
  const win = {
    matchMedia: () => ({ matches: false }),
    isSecureContext: true,
    Notification: { permission: 'denied', requestPermission },
    PushManager: {},
  } as unknown as Window & typeof globalThis;
  expect(capability(nav, win)).toBe('ios');
  expect(capability(Object.assign(nav, { standalone: true }), win)).toBe('denied');
  expect(requestPermission).not.toHaveBeenCalled();
  expect(capability(nav, {} as typeof win)).toBe('unsupported');
});

it('cleans revoked or rotated bindings without automatically subscribing or taking ownership', async () => {
  const { reconcile } = await import('./device');
  const subscribe = vi.fn();
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ active: true, binding: 'current' }) });
  vi.stubGlobal('navigator', {
    serviceWorker: { getRegistration: async () => ({ pushManager: { subscribe, getSubscription: async () => ({}) } }) },
  });
  vi.stubGlobal('Notification', { permission: 'denied' });
  vi.stubGlobal('localStorage', { getItem: () => 'old', removeItem: vi.fn() });
  vi.stubGlobal('fetch', fetch);
  expect((await reconcile('account', 'en')).active).toBe(false);
  expect(fetch.mock.calls.slice(1).map(([, init]) => [init.method, JSON.parse(init.body)])).toEqual([
    ['DELETE', { binding: 'old', account: 'account' }],
    ['DELETE', { binding: 'current', account: 'account' }],
  ]);
  expect(subscribe).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
