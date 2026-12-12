import { pushRequest } from '@/lib/pushDevice';

export type Preferences = Record<'pushStart' | 'pushGoal' | 'pushFinal', boolean>;
export type Status = { active: boolean; enabled: boolean; preferences: Preferences; binding: string | null };
export const STORAGE = 'scor3.push.binding';

export function capability(nav: Navigator & { standalone?: boolean }, win: Window & typeof globalThis) {
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  if (ios && !nav.standalone && !win.matchMedia('(display-mode: standalone)').matches) return 'ios';
  if (!win.isSecureContext || !nav.serviceWorker || !win.PushManager || !win.Notification) return 'unsupported';
  return win.Notification.permission === 'denied' ? 'denied' : 'supported';
}

export async function currentSubscription() {
  const reg = await navigator.serviceWorker?.getRegistration('/');
  return (await reg?.pushManager?.getSubscription()) ?? null;
}

export async function reconcile(account: string, language: string): Promise<Status> {
  const sub = await currentSubscription();
  const valid =
    sub && Notification.permission === 'granted' && (!sub.expirationTime || sub.expirationTime > Date.now());
  let old: string | null = null;
  try {
    old = localStorage.getItem(STORAGE);
  } catch {}
  const response = await pushRequest('status', { account, token: sub && JSON.stringify(sub), language });
  const state: Status = await response.json();
  if (old && old !== state.binding) await pushRequest('register', { binding: old, account }, 'DELETE');
  if (state.active && !valid) {
    await pushRequest('register', { binding: state.binding, account }, 'DELETE');
    state.active = false;
    state.binding = null;
  }
  try {
    if (state.binding) localStorage.setItem(STORAGE, state.binding);
    else localStorage.removeItem(STORAGE);
  } catch {}
  return state;
}

// Called only from an explicit user activation. Never transfer an unknown device.
export async function enableDevice(account: string) {
  const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
  await navigator.serviceWorker.ready;
  const previous = await reg.pushManager.getSubscription();
  if (previous) {
    const state: Status = await (
      await pushRequest('status', { token: JSON.stringify(previous), account, language: document.documentElement.lang })
    ).json();
    if (state.active && (!previous.expirationTime || previous.expirationTime > Date.now())) return;
    if (!(await previous.unsubscribe())) throw new Error('device');
  }
  const { VAPID_PUBLIC_KEY } = await import('@/config/webPush');
  const key = atob(VAPID_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/'));
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: Uint8Array.from(key, (c) => c.charCodeAt(0)),
  });
  try {
    await pushRequest('register', { account, token: JSON.stringify(sub), platform: 'web' });
  } catch (error) {
    await sub.unsubscribe().catch(() => false);
    throw error;
  }
}
