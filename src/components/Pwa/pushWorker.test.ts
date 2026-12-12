import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

function setup(online = true) {
  const origin = 'https://www.getscor3.com';
  const handlers: Record<string, (event: unknown) => void> = {};
  const client = { url: origin + '/matches/123-a?x=1#stats', focus: vi.fn(), postMessage: vi.fn(), navigate: vi.fn() };
  client.navigate.mockResolvedValue(client);
  const openWindow = vi.fn();
  const showNotification = vi.fn();
  const fetch = vi
    .fn()
    .mockResolvedValue({
      ok: true,
      json: async () => ({ title: 'Gol', body: '1-0', tag: 'goal', url: '/matches/123-a' }),
    });
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    self: {
      location: { origin },
      navigator: { onLine: online },
      clients: { openWindow, matchAll: async () => [client] },
      registration: { showNotification, pushManager: { getSubscription: async () => ({}) } },
      addEventListener: (kind: string, handler: (typeof handlers)[string]) => {
        handlers[kind] = handler;
      },
    },
    URL,
    fetch,
    AbortSignal,
  });
  const dispatch = (kind: string, data: object) =>
    new Promise((resolve) =>
      handlers[kind]({
        notification: { close: vi.fn(), data },
        data: { json: () => data },
        waitUntil: resolve,
      }),
    );
  const click = (url: string) => dispatch('notificationclick', { url, binding: 'device' });
  const push = (expires: number) => dispatch('push', { binding: 'device', eventKey: 'sm:123:goal:8', expires });
  return { client, click, push, openWindow, fetch, showNotification };
}
it('rechecks the current session, rejects stale or unbound pushes and never caches', async () => {
  const { push, fetch, showNotification } = setup();
  await push(1);
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce({ ok: false });
  await push(Date.now() + 60000);
  expect(showNotification).not.toHaveBeenCalled();
  await push(Date.now() + 60000);
  expect(fetch.mock.calls[1][1]).toMatchObject({ cache: 'no-store', redirect: 'error' });
  expect(showNotification).toHaveBeenCalledOnce();
});
it('rejects external and sensitive links, focuses the right tab and reuses the PWA', async () => {
  const { click, client, openWindow } = setup();
  for (const path of ['https://other.example/matches/1', '//other.example/', '/api/user', '/odeme', '/auth/signin'])
    await click(path);
  expect(client.focus).not.toHaveBeenCalled();
  await click('/matches/123-a');
  expect(client.focus).toHaveBeenCalledOnce();
  expect(client.navigate).not.toHaveBeenCalled();
  client.url = 'https://www.getscor3.com/profile?tab=favorites';
  await click('/matches/42-b');
  expect(client.navigate).toHaveBeenCalledWith('/matches/42-b');
  expect(openWindow).not.toHaveBeenCalled();
});
it('offline navigation reveals no account-specific match', async () => {
  const { click, client } = setup(false);
  await click('/matches/52');
  expect(client.navigate).toHaveBeenCalledWith('/');
});
