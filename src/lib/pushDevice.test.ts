import { expect, it, vi } from 'vitest';
import { logoutDevice } from './pushDevice';
const signOut = vi.hoisted(() => vi.fn());
vi.mock('next-auth/react', () => ({ signOut }));
it('revokes the local subscription and logs out even on network failure', async () => {
  const unsubscribe = vi.fn().mockResolvedValue(true);
  const close = vi.fn();
  vi.stubGlobal('navigator', {
    serviceWorker: {
      getRegistration: async () => ({
        getNotifications: async () => [{ close }],
        pushManager: { getSubscription: async () => ({ unsubscribe }) },
      }),
    },
  });
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  await logoutDevice();
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(close).toHaveBeenCalledOnce();
  expect(signOut).toHaveBeenCalledOnce();
  vi.unstubAllGlobals();
});
