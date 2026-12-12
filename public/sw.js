/* Yalnız halka açık sayfa gezinmeleri. Cache Storage'a yazma, HTTP yanıtlarını değiştirme. */
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.delete('scor3-offline-v1').catch(() => false).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate' || request.destination !== 'document') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.headers.has('RSC') || url.searchParams.has('_rsc')) return;
  if (url.pathname !== '/' && !/^\/(matches|teams|players|lig|standings|news|bugun|offline)(\/|$)/.test(url.pathname)) return;

  // Next HTML/JS önbelleği gerektirmeyen, kişisel veri ve skor içermeyen hata ekranı.
  event.respondWith(fetch(request).catch(() => {
    const en = self.navigator.language.startsWith('en');
    const title = en ? 'No connection' : 'Bağlantı yok';
    const message = en ? 'Reconnect and reload for live scores.' : 'Canlı skorlar için bağlantın gelince sayfayı yenile.';
    return new Response(`<!doctype html><html lang="${en ? 'en' : 'tr'}"><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark light">
      <title>${title} · Scor3</title><main style="font:1rem system-ui;text-align:center;padding:10vh 1rem">
      <h1>${title}</h1><p>${message}</p><a href="">${en ? 'Retry' : 'Tekrar dene'}</a></main></html>`, {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }));
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Scor3', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Scor3';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/brand/icon-192.png',
      badge: '/brand/icon-192.png',
      tag: data.tag || undefined,
      data: { url: data.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.endsWith(url) && 'focus' in c) return c.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
