import { createECDH, ECDH } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { isIPv4 } from 'node:net';
import { request } from 'node:https';
import webpush from 'web-push';
import { VAPID_PUBLIC_KEY } from '@/config/webPush';

export type PushPayload = { title: string; body: string; url: string; tag?: string };
export type Result = { outcome: 'ok' | 'gone' | 'retry' | 'failed'; retryMs?: number };

export function pushMode() {
  const mode = process.env.WEB_PUSH_MODE;
  return process.env.WEB_PUSH_KILL_SWITCH !== '1' && (mode === 'live' || mode === 'dry-run') ? mode : 'off';
}

function vapid() {
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!privateKey || !/^[A-Za-z0-9_-]{43}$/.test(privateKey)) return null;
  try {
    const curve = createECDH('prime256v1');
    curve.setPrivateKey(Buffer.from(privateKey, 'base64url'));
    if (curve.getPublicKey().toString('base64url') !== VAPID_PUBLIC_KEY) return null;
    const subject = process.env.VAPID_SUBJECT || 'mailto:destek@getscor3.com';
    if (!/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(subject)) return null;
    webpush.setVapidDetails(subject, VAPID_PUBLIC_KEY, privateKey);
    return { subject, publicKey: VAPID_PUBLIC_KEY, privateKey };
  } catch {
    return null;
  }
}

export const webPushEnabled = () => pushMode() === 'live' && !!vapid();

export function trustedPushUrl(raw: string) {
  if (!/^https:\/\/[a-z0-9.-]+\/[!-~]+$/.test(raw) || /[\\#]/.test(raw)) return false;
  try {
    const u = new URL(raw);
    if (u.href !== raw || u.pathname.length < 2) return false;
    return (
      (u.hostname === 'fcm.googleapis.com' && /^\/(fcm|wp)\//.test(u.pathname)) ||
      u.hostname === 'updates.push.services.mozilla.com' ||
      u.hostname === 'web.push.apple.com' ||
      /^([a-z0-9-]+\.)*notify\.windows\.com$/.test(u.hostname)
    );
  } catch {
    return false;
  }
}

function bytes(key: unknown, length: number) {
  if (typeof key !== 'string' || !/^[\w-]+$/.test(key)) return false;
  const b = Buffer.from(key, 'base64url');
  return b.length === length && b.toString('base64url') === key;
}

export function parseSubscription(token: string): webpush.PushSubscription | null {
  try {
    const { endpoint, keys } = JSON.parse(token);
    if (typeof endpoint !== 'string' || !trustedPushUrl(endpoint) || !bytes(keys?.auth, 16) || !bytes(keys.p256dh, 65))
      return null;
    const point = Buffer.from(keys.p256dh, 'base64url');
    if (point[0] !== 4 || !Buffer.from(ECDH.convertKey(point, 'prime256v1') as Buffer).equals(point)) return null;
    return { endpoint, keys: { auth: keys.auth, p256dh: keys.p256dh } };
  } catch {
    return null;
  }
}

// Only A records. Pin a checked address for the connection and keep the original TLS name.
export function publicAddress(ip: string) {
  if (!isIPv4(ip)) return false;
  const [a, b, c] = ip.split('.').map(Number);
  return (
    a > 0 &&
    a < 224 &&
    ![10, 127].includes(a) &&
    !(a === 100 && b >= 64 && b <= 127) &&
    !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) &&
    !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) &&
    !(a === 203 && b === 0 && c === 113)
  );
}

export function classify(status: number, after?: string): Result {
  if (status >= 200 && status < 300) return { outcome: 'ok' };
  if (status === 404 || status === 410) return { outcome: 'gone' };
  if (status !== 408 && status !== 429 && status < 500) return { outcome: 'failed' };
  const delay = after && /^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after ?? '') - Date.now();
  return { outcome: 'retry', retryMs: Number.isFinite(delay) ? Math.max(0, delay) : undefined };
}

export async function transmit(token: string, payload: object, expires: number): Promise<Result> {
  const sub = parseSubscription(token);
  if (!sub) return { outcome: 'gone' };
  const vapidDetails = vapid();
  if (!vapidDetails || pushMode() !== 'live') return { outcome: 'failed' };
  const { hostname, pathname, search } = new URL(sub.endpoint);
  try {
    const addresses = await new Resolver({ timeout: 1200, tries: 1 }).resolve4(hostname);
    if (!addresses.length || !addresses.every(publicAddress)) return { outcome: 'failed' };
    const TTL = Math.floor((expires - Date.now()) / 1000);
    if (TTL <= 0) return { outcome: 'failed' };
    const { headers, body } = webpush.generateRequestDetails(sub, JSON.stringify(payload), {
      TTL,
      urgency: 'high',
      vapidDetails,
    });
    // No redirects, no second DNS lookup, no pooled socket or provider response logging.
    return await new Promise<Result>((resolve) => {
      const req = request(
        {
          hostname: addresses[0],
          servername: hostname,
          path: pathname + search,
          agent: false,
          method: 'POST',
          headers: { ...headers, Host: hostname },
          signal: AbortSignal.timeout(4500),
        },
        (res) => {
          res.resume();
          resolve(classify(res.statusCode ?? 500, res.headers['retry-after']));
        },
      );
      req.on('error', () => resolve({ outcome: 'retry' }));
      req.end(body);
    });
  } catch {
    return { outcome: 'retry' };
  }
}
