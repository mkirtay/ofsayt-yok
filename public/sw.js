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

function destination(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > 512) return null;
  try {
    const url = new URL(raw, self.location.origin);
    if (url.origin !== self.location.origin || url.username || url.password) return null;
    if (url.pathname !== '/' && !/^\/matches\/[1-9]\d*(?:-[a-z0-9-]+)?$/.test(url.pathname)) return null;
    return url.pathname;
  } catch { return null; }
}

const validBinding = (data) => !!data && typeof data.binding === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(data.binding);

// Returns the server response, or null when the check could not run at all.
async function resolveMessage(data, click) {
  if (!validBinding(data)) return null;
  const sub = await self.registration.pushManager.getSubscription();
  if (!sub) return null;
  const res = await fetch('/api/push/resolve', {
    method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: JSON.stringify(sub), binding: data.binding, test: data.test, eventKey: data.eventKey, click }),
    signal: AbortSignal.timeout(5000),
  });
  if (res.status === 410) {
    // This subscription belongs to no signed-in account here anymore: stop further pushes to it.
    await sub.unsubscribe().catch(() => false);
    const list = await self.clients.matchAll({ type: 'window' });
    for (const client of list) client.postMessage({ type: 'scor3-push-change' });
  }
  return res;
}

// Browsers require a visible notification for every push: Safari revokes subscriptions that stay silent and
// Chrome shows its own generic message. When the content cannot be checked, show a neutral notice that
// carries no account data and opens a public page.
function fallback(data, status) {
  const en = String(self.navigator.language || '').startsWith('en');
  const match = typeof data?.eventKey === 'string' && /^sm:(\d+):/.exec(data.eventKey);
  const signedOut = status === 401 || status === 410;
  const url = !signedOut && match && data.test !== true ? '/matches/' + match[1] : '/';
  const body = signedOut
    ? (en ? 'Sign in to Scor3 to see your match alerts.' : 'Maç bildirimlerini görmek için Scor3\'e giriş yap.')
    : (en ? 'There is an update in a match you follow. Tap for the latest score.'
      : 'Takip ettiğin maçta yeni gelişme var. Güncel skor için dokun.');
  const tag = match ? 'scor3-update-' + match[1] : 'scor3-update';
  return self.registration.showNotification('Scor3', {
    body, tag, icon: '/brand/icon-192.png', badge: '/brand/icon-192.png', data: { url, fallback: true },
  });
}

async function displayPush(event) {
  let data = null;
  try { data = event.data?.json() ?? null; } catch { data = null; }
  const fresh = !!data && Number.isSafeInteger(data.expires) && data.expires > Date.now() &&
    (data.test === true || /^sm:\d+:(?:goal:\d+|correction:\d+|start|final)$/.test(data.eventKey));
  let res = null;
  try { res = fresh ? await resolveMessage(data, false) : null; } catch { res = null; }
  let notice = null;
  if (res?.ok) { try { notice = await res.json(); } catch { notice = null; } }
  const url = notice && destination(notice.url);
  if (!url || typeof notice.body !== 'string' || typeof notice.title !== 'string' || typeof notice.tag !== 'string')
    return fallback(data, res?.status);
  await self.registration.showNotification(notice.title.slice(0, 100), {
    body: notice.body.slice(0, 240), tag: notice.tag.slice(0, 100),
    icon: '/brand/icon-192.png', badge: '/brand/icon-192.png', data: { url, binding: data.binding },
  });
}

async function openNotice(data) {
  const target = destination(data?.url);
  if (!target) return;
  const offline = self.navigator.onLine === false;
  // Fallback notices were built here, link to a public page and need no account check.
  if (!offline && data.fallback !== true && !(await resolveMessage(data, true))?.ok) return;
  const path = offline ? '/' : target;
  const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const windows = list.filter(c => new URL(c.url).origin === self.location.origin);
  let client = windows.find(c => destination(c.url) === path);
  if (!client) {
    const current = windows.find(c => 'navigate' in c &&
      !/^\/(auth|admin|odeme|api|hesap-silme)(\/|$)/.test(new URL(c.url).pathname));
    if (current) client = await current.navigate(path).catch(() => null);
  }
  if (!client) client = await self.clients.openWindow(path);
  if (client) {
    await client.focus();
    client.postMessage({ type: 'scor3-push-click' });
  }
}

self.addEventListener('push', event => event.waitUntil(displayPush(event).catch(() => fallback(null).catch(() => undefined))));
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(openNotice(event.notification.data).catch(() => undefined));
});

// A new endpoint requires explicit confirmation in the profile.
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => {
    for (const client of list) client.postMessage({ type: 'scor3-push-change' });
  }));
});
