import { createECDH, randomBytes } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import type { NextApiRequest } from 'next';
import { classify, parseSubscription, publicAddress, trustedPushUrl, webPushEnabled, pushMode } from '@/lib/webPush';
import { scrubSecretParams } from '@/lib/sentryScrub';
import { trustedMutation } from './guard';

it('accepts only known HTTPS push routes and real uncompressed P-256 keys', () => {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/example';
  const keys = {
    p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  };
  expect(parseSubscription(JSON.stringify({ endpoint, keys }))).toEqual({ endpoint, keys });
  for (const patch of [{ auth: 'x' }, { p256dh: Buffer.alloc(65).toString('base64url') }]) {
    expect(parseSubscription(JSON.stringify({ endpoint, keys: { ...keys, ...patch } }))).toBeNull();
  }
  for (const host of [
    '127.0.0.1',
    '[::1]',
    'web.push.apple.com.invalid',
    'a@web.push.apple.com',
    'web.push.apple.com:8443',
  ]) {
    expect(trustedPushUrl('https://' + host + '/abc')).toBe(false);
  }
  expect(trustedPushUrl('http://web.push.apple.com/abc')).toBe(false);
  expect(scrubSecretParams(endpoint)).not.toContain('example');
});
it('rejects private, reserved and non IPv4 answers', () => {
  for (const ip of [
    '127.0.0.1',
    '10.1.1.1',
    '169.254.1.2',
    '::ffff:127.0.0.1',
    '192.0.2.3',
    '224.0.0.1',
    '0.0.0.0',
    '100.64.0.1',
    '172.31.1.1',
  ])
    expect(publicAddress(ip)).toBe(false);
  expect(publicAddress('8.8.8.8')).toBe(true);
});
it('requires same origin JSON or cookie-free bearer', () => {
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://example.org');
  const ok = (headers: object) =>
    trustedMutation({
      headers: { host: 'example.org', 'content-type': 'application/json', ...headers },
    } as NextApiRequest);
  expect(ok({ origin: 'https://example.org' })).toBe(true);
  expect(ok({ origin: 'https://other.example.org' })).toBe(false);
  expect(ok({ authorization: 'Bearer x', cookie: 'a=b' })).toBe(false);
  expect(ok({ authorization: 'Bearer x' })).toBe(true);
  vi.unstubAllEnvs();
});
it('never follows redirects, distinguishes retryable errors and rejected subscriptions', () => {
  expect(classify(201).outcome).toBe('ok');
  for (const status of [301, 302, 307, 308, 400, 403]) expect(classify(status).outcome).toBe('failed');
  for (const status of [404, 410]) expect(classify(status).outcome).toBe('gone');
  expect(classify(429, '20')).toEqual({ outcome: 'retry', retryMs: 20000 });
  expect(classify(503).outcome).toBe('retry');
});
it('defaults off and fails closed for missing or mismatched keys and kill switch', () => {
  vi.stubEnv('WEB_PUSH_MODE', '');
  expect(pushMode()).toBe('off');
  vi.stubEnv('WEB_PUSH_MODE', 'live');
  vi.stubEnv('VAPID_PRIVATE_KEY', '');
  expect(webPushEnabled()).toBe(false);
  vi.stubEnv('VAPID_PRIVATE_KEY', randomBytes(32).toString('base64url'));
  expect(webPushEnabled()).toBe(false);
  vi.stubEnv('WEB_PUSH_KILL_SWITCH', '1');
  expect(pushMode()).toBe('off');
  vi.unstubAllEnvs();
});
