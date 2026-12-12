import { createECDH, randomBytes } from 'node:crypto';
import { expect, it, vi } from 'vitest';
const transport = vi.hoisted(() => ({ request: vi.fn(), lookup: vi.fn(), publicKey: '' }));
vi.mock('node:dns/promises', () => ({
  Resolver: class {
    resolve4 = transport.lookup;
  },
}));
vi.mock('node:https', async (actual) => ({
  ...(await actual<typeof import('node:https')>()),
  request: transport.request,
}));
vi.mock('@/config/webPush', () => ({
  get VAPID_PUBLIC_KEY() {
    return transport.publicKey;
  },
}));
import { transmit } from '@/lib/webPush';

it('encrypts, pins a single validated address with provider TLS, rejects mixed answers and redirects', async () => {
  const key = createECDH('prime256v1');
  transport.publicKey = key.generateKeys().toString('base64url');
  vi.stubEnv(
    'VAPID_PRIVATE_KEY',
    Buffer.from(key.getPrivateKey().toString('hex').padStart(64, '0'), 'hex').toString('base64url'),
  );
  vi.stubEnv('WEB_PUSH_MODE', 'live');
  const keys = {
    p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  };
  const send = () =>
    transmit(
      JSON.stringify({ endpoint: 'https://web.push.apple.com/example', keys }),
      { binding: 'demo-device' },
      Date.now() + 60000,
    );
  transport.lookup.mockResolvedValueOnce(['8.8.8.8', '10.0.0.1']).mockResolvedValue(['8.8.8.8']);
  expect((await send()).outcome).toBe('failed');
  expect(transport.request).not.toHaveBeenCalled();
  const end = vi.fn();
  transport.request.mockImplementation((options, respond) => ({
    on: vi.fn(),
    end: (body: Buffer) => {
      end(body);
      respond({ resume: vi.fn(), statusCode: 307, headers: { location: 'https://example.invalid' } });
    },
  }));
  expect((await send()).outcome).toBe('failed');
  expect(transport.request).toHaveBeenCalledOnce();
  expect(transport.request.mock.calls[0][0]).toMatchObject({
    hostname: '8.8.8.8',
    servername: 'web.push.apple.com',
    agent: false,
    headers: { Host: 'web.push.apple.com' },
    signal: expect.any(AbortSignal),
  });
  expect(end.mock.calls[0][0].includes('demo-device')).toBe(false);
  transport.lookup.mockRejectedValueOnce(new Error('timeout'));
  expect((await send()).outcome).toBe('retry');
  vi.unstubAllEnvs();
});
