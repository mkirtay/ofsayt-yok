import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { listenForInstall } from './install';

function browser(ios = false, standalone = false) {
  const mode = Object.assign(new EventTarget(), { matches: standalone });
  const storage = new Map<string, string>();
  const win = Object.assign(new EventTarget(), {
    navigator: { userAgent: ios ? 'iPhone' : 'Chrome' },
    localStorage: { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) },
    matchMedia: () => mode,
  }) as unknown as Window;
  const show = vi.fn();
  const stop = listenForInstall(win, show);
  return { win, show, stop, storage, mode };
}

describe('kurulum', () => {
  it('yalnız kullanıcı eyleminde bir kez sorar, tarayıcı reddini hatırlar', async () => {
    const { win, show, stop, storage } = browser();
    expect(show).not.toHaveBeenCalled();
    const prompt = vi.fn();
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt, userChoice: Promise.resolve({ outcome: 'dismissed' }),
    });
    win.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(prompt).not.toHaveBeenCalled();
    const offer = show.mock.calls[0][0];
    await offer.install();
    await offer.install();
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(Number([...storage.values()][0])).toBeGreaterThan(Date.now());
    stop();
    show.mockClear();
    listenForInstall(win, show);
    win.dispatchEvent(event);
    expect(show).not.toHaveBeenCalled();
  });

  it('iOS rehberini kapatınca yeniden göstermez', () => {
    const { show, win, stop } = browser(true);
    expect(show.mock.calls[0][0].install).toBeUndefined();
    show.mock.calls[0][0].dismiss();
    expect(show).toHaveBeenLastCalledWith(null);
    stop();
    show.mockClear();
    listenForInstall(win, show);
    expect(show).not.toHaveBeenCalled();
  });

  it('standalone modda ve yükleme sonrasında gizler', () => {
    expect(browser(true, true).show).not.toHaveBeenCalled();
    const { win, show } = browser();
    win.dispatchEvent(new Event('appinstalled'));
    win.dispatchEvent(new Event('beforeinstallprompt'));
    expect(show).toHaveBeenCalledExactlyOnceWith(null);
  });
});

function worker() {
  const handlers: Record<string, (event: unknown) => void> = {};
  const origin = 'https://www.getscor3.com';
  const caches = { delete: vi.fn().mockResolvedValue(true), open: vi.fn(), match: vi.fn() };
  const fetch = vi.fn();
  runInNewContext(readFileSync('public/sw.js', 'utf8'), {
    self: {
      location: { origin }, navigator: { language: 'tr' }, clients: { claim: vi.fn() },
      addEventListener: (name: string, fn: typeof handlers[string]) => { handlers[name] = fn; },
    },
    URL, Response, caches, fetch,
  });
  const request = (path: string, overrides = {}) => {
    const respondWith = vi.fn();
    handlers.fetch({ request: {
      url: new URL(path, origin).href, method: 'GET', mode: 'navigate', destination: 'document',
      headers: new Headers(), ...overrides,
    }, respondWith });
    return respondWith.mock.calls[0]?.[0];
  };
  return { request, handlers, caches, fetch };
}

describe('sw.js', () => {
  it('yalnız eski Scor3 yedeğini siler, push dinleyicilerini korur', async () => {
    const { handlers, caches } = worker();
    await new Promise(resolve => handlers.activate({ waitUntil: resolve }));
    expect(caches.delete).toHaveBeenCalledExactlyOnceWith('scor3-offline-v1');
    expect(handlers.push).toBeDefined();
    expect(handlers.notificationclick).toBeDefined();
  });

  it('API, Next verisi, özel sayfa, POST ve üçüncü taraf isteklerine dokunmaz', () => {
    const { request, fetch, caches } = worker();
    for (const path of ['/api/live', '/api/matches/1', '/api/ai', '/api/auth/session', '/api/user', '/api/payment',
      '/auth/signin', '/profile', '/odeme/tamamlandi', '/_next/data/a.json', '/?_rsc=x', 'https://example.org/']) {
      expect(request(path)).toBeUndefined();
    }
    expect(request('/', { method: 'POST' })).toBeUndefined();
    expect(request('/', { mode: 'cors' })).toBeUndefined();
    expect(request('/', { headers: new Headers({ RSC: '1' }) })).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    expect(caches.open).not.toHaveBeenCalled();
  });

  it('SSR yanıtını olduğu gibi iletir, yalnız ağ hatasında skorsuz 503 döner', async () => {
    const { request, fetch, caches } = worker();
    const response = new Response('SSR', { status: 404 });
    fetch.mockResolvedValueOnce(response).mockRejectedValueOnce(new Error('offline'));
    expect(await request('/')).toBe(response);
    const fallback = await request('/matches/test');
    expect(fallback.status).toBe(503);
    expect(fallback.headers.get('cache-control')).toBe('no-store');
    expect(await fallback.text()).toContain('Bağlantı yok');
    expect(caches.open).not.toHaveBeenCalled();
    expect(caches.match).not.toHaveBeenCalled();
  });
});

it('offers a prompt received before hydration once', () => {
  const {win,stop}=browser();
  stop();
  const prompt=vi.fn();
  const scor3Install=Object.assign(new Event('beforeinstallprompt'),{prompt});
  const show=vi.fn();
  listenForInstall(Object.assign(win,{scor3Install}),show)();
  listenForInstall(win,show)();
  expect(show).toHaveBeenCalledOnce();
  expect(prompt).not.toHaveBeenCalled();
});
