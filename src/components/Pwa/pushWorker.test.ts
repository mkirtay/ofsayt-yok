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
  const unsubscribe = vi.fn().mockResolvedValue(true);
  const fetch = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ title: 'Gol', body: '1-0', tag: 'goal', url: '/matches/123-a' }),
  });
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    self: {
      location: { origin },
      navigator: { onLine: online },
      clients: { openWindow, matchAll: async () => [client] },
      registration: { showNotification, pushManager: { getSubscription: async () => ({ unsubscribe }) } },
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
  const click = (url: string, extra: object = {}) =>
    dispatch('notificationclick', { url, binding: 'device', ...extra });
  const push = (expires: number) => dispatch('push', { binding: 'device', eventKey: 'sm:123:goal:8', expires });
  return { client, click, push, openWindow, fetch, showNotification, unsubscribe };
}
const shown = (mock: ReturnType<typeof vi.fn>, call = -1) => mock.mock.calls.at(call) as [string, { body: string; data: { url: string } }];

it('rechecks the current session and never caches', async () => {
  const { push, fetch, showNotification } = setup();
  await push(Date.now() + 60000);
  expect(fetch.mock.calls[0][1]).toMatchObject({ cache: 'no-store', redirect: 'error' });
  expect(shown(showNotification)[0]).toBe('Gol');
  expect(shown(showNotification)[1].data.url).toBe('/matches/123-a');
});
it('always shows a neutral notice when the content cannot be checked', async () => {
  const { push, fetch, showNotification, unsubscribe } = setup();
  await push(1);
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce({ ok: false, status: 503 });
  await push(Date.now() + 60000);
  fetch.mockRejectedValueOnce(new Error('offline'));
  await push(Date.now() + 60000);
  fetch.mockResolvedValueOnce({ ok: false, status: 404 });
  await push(Date.now() + 60000);
  expect(showNotification).toHaveBeenCalledTimes(4);
  for (const [title, options] of showNotification.mock.calls) {
    expect(title).toBe('Scor3');
    expect(options).toMatchObject({ tag: 'scor3-update-123', data: { url: '/matches/123', fallback: true } });
    expect(options.body).not.toMatch(/1-0|Gol/);
  }
  expect(unsubscribe).not.toHaveBeenCalled();
});
it('signed-out devices get a sign-in notice; only an unbound subscription is removed', async () => {
  const { push, fetch, showNotification, unsubscribe, client } = setup();
  fetch.mockResolvedValueOnce({ ok: false, status: 401 });
  await push(Date.now() + 60000);
  expect(shown(showNotification)[1].data.url).toBe('/');
  expect(unsubscribe).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce({ ok: false, status: 410 });
  await push(Date.now() + 60000);
  expect(shown(showNotification)[1].data.url).toBe('/');
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(client.postMessage).toHaveBeenCalledWith({ type: 'scor3-push-change' });
});
it('opens fallback notices without an account check', async () => {
  const { click, fetch, client } = setup();
  await click('/matches/77', { fallback: true });
  expect(fetch).not.toHaveBeenCalled();
  expect(client.navigate).toHaveBeenCalledWith('/matches/77');
  fetch.mockResolvedValueOnce({ ok: false, status: 410 });
  await click('/matches/78');
  expect(client.navigate).not.toHaveBeenCalledWith('/matches/78');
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
