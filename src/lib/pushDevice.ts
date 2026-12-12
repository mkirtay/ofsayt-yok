import { signOut } from 'next-auth/react';

export async function pushRequest(path: string, body: object, method = 'POST') {
  const response = await fetch('/api/push/' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    credentials: 'same-origin',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('push request failed');
  return response;
}

export async function detachPush() {
  const reg = await navigator.serviceWorker?.getRegistration('/');
  if (!reg) return;
  const sub = await reg.pushManager?.getSubscription();
  const notifications = await reg.getNotifications?.().catch(() => []);
  notifications?.forEach((n) => n.close());
  if (!sub) return;
  // Revoke locally even when the server is unreachable. Pending messages require a fresh session check.
  const token = JSON.stringify(sub);
  const [local, remote] = await Promise.allSettled([sub.unsubscribe(), pushRequest('register', { token }, 'DELETE')]);
  if (remote.status !== 'fulfilled') throw new Error('device removal pending');
  try {
    localStorage.removeItem('scor3.push.binding');
  } catch {}
  if (local.status !== 'fulfilled') throw new Error('local removal pending');
}

export async function logoutDevice() {
  await detachPush().catch(() => undefined);
  return signOut();
}
