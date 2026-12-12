import { expect, it, vi } from 'vitest';
import { capability } from './device';

it('requires Home Screen on iOS, checks permission without prompting', () => {
  const nav = { userAgent:'iPhone', serviceWorker:{} } as unknown as Navigator;
  const requestPermission = vi.fn();
  const win = { matchMedia: () => ({ matches:false }), isSecureContext:true,
    Notification: { permission:'denied', requestPermission }, PushManager: {} } as unknown as Window & typeof globalThis;
  expect(capability(nav,win)).toBe('ios');
  expect(capability(Object.assign(nav,{ standalone:true }),win)).toBe('denied');
  expect(requestPermission).not.toHaveBeenCalled();
  expect(capability(nav,{} as typeof win)).toBe('unsupported');
});
