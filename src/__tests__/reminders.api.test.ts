// @vitest-environment node
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto';
import { EventEmitter } from 'node:events';
import https from 'node:https';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const mocks = vi.hoisted(() => ({
  auth: vi.fn(), quota: vi.fn(), report: vi.fn(), run: vi.fn(), get: vi.fn(), remove: vi.fn(), send: vi.fn(),
  sender: null as unknown,
}));
vi.mock('firebase-admin/firestore', () => ({ FieldValue: { delete: () => '<delete>' } }));
vi.mock('@/features/ai/chatAuth', () => ({ resolveChatAuthorization: mocks.auth }));
vi.mock('@/features/ai/siriRateLimit', () => ({ consumeWindowedQuota: mocks.quota }));
vi.mock('@/shared/lib/serverMonitoring', () => ({ reportServerFailure: mocks.report }));
vi.mock('@/shared/lib/firebaseAdmin', () => ({
  getAdminDb: () => ({ doc: (path: string) => ({ path, parent: { parent: { id: path.split('/')[1] } }, get: mocks.get, delete: mocks.remove }) }),
}));
vi.mock('@/features/reminders/server/webPush', async (original) => ({
  ...await original<typeof import('@/features/reminders/server/webPush')>(), getPushSender: () => mocks.sender,
}));
vi.mock('@/features/reminders/server/sendReminders', async (original) => ({
  ...await original<typeof import('@/features/reminders/server/sendReminders')>(), sendDueReminders: mocks.run,
}));
import { GET } from '@/app/api/cron/reminders/route';
import { POST } from '@/app/api/push/test/route';

const device = { endpoint: 'https://web.push.apple.com/secret-address', p256dh: 'p', auth: 'a', timeZone: 'Asia/Jerusalem', language: 'ru' };
const deviceId = 'a'.repeat(64);
beforeEach(() => {
  vi.resetAllMocks();
  mocks.sender = mocks.send;
  mocks.send.mockResolvedValue('sent');
  mocks.auth.mockResolvedValue('alice');
  mocks.quota.mockResolvedValue({ allowed: true });
  mocks.get.mockResolvedValue({ data: () => device });
  mocks.run.mockResolvedValue({ devices: 1, sent: 1, gone: 0, failed: 0 });
  vi.stubEnv('CRON_SECRET', 'a-long-enough-secret');
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('GET /api/cron/reminders', () => {
  const call = (authorization?: string) => GET(new Request('https://app/api/cron/reminders', { headers: authorization ? { authorization } : {} }));
  it('runs only for the schedule', async () => {
    for (const header of [undefined, 'Bearer wrong', 'a-long-enough-secret']) expect((await call(header)).status).toBe(401);
    expect(mocks.run).not.toHaveBeenCalled();
    const ok = await call('Bearer a-long-enough-secret');
    expect([ok.status, await ok.json()]).toEqual([200, { ok: true, devices: 1, sent: 1, gone: 0, failed: 0 }]);
  });
  it('is closed, not open, when no secret is set', async () => {
    vi.stubEnv('CRON_SECRET', '');
    expect((await call('Bearer ')).status).toBe(401);
    expect((await call('Bearer undefined')).status).toBe(401);
  });
  it('answers 503 without keys and when the run fails', async () => {
    mocks.sender = null;
    expect((await call('Bearer a-long-enough-secret')).status).toBe(503);
    mocks.sender = mocks.send;
    mocks.run.mockRejectedValue(new Error('down'));
    expect((await call('Bearer a-long-enough-secret')).status).toBe(503);
    expect(mocks.report).toHaveBeenCalledWith(expect.objectContaining({ route: 'reminders', stage: 'context' }));
  });
});

describe('POST /api/push/test', () => {
  const call = (body: unknown = { deviceId }) => POST(new Request('https://app/api/push/test', { method: 'POST', body: JSON.stringify(body) }));
  it('sends a sample in the language of the device', async () => {
    expect((await call()).status).toBe(200);
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ uid: 'alice', endpoint: device.endpoint }),
      expect.objectContaining({ title: 'Напоминания работают', url: '/recurring' }));
  });
  it('refuses strangers, malformed ids and too many attempts before sending', async () => {
    mocks.auth.mockResolvedValueOnce(null);
    expect((await call()).status).toBe(401);
    expect((await call({ deviceId: '../../bob' })).status).toBe(400);
    mocks.quota.mockResolvedValueOnce({ allowed: false, retryAfter: 30 });
    expect((await call()).status).toBe(429);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it('forgets a device whose browser dropped the subscription', async () => {
    mocks.send.mockResolvedValue('gone');
    expect((await call()).status).toBe(410);
    expect(mocks.remove).toHaveBeenCalled();
  });
});

describe('the message on the wire', () => {
  const b64 = (value: Buffer) => value.toString('base64url');
  async function sender(status: number) {
    const { getPushSender } = await vi.importActual<typeof import('@/features/reminders/server/webPush')>('@/features/reminders/server/webPush');
    const vapid = createECDH('prime256v1'); vapid.generateKeys();
    const sent: { options: https.RequestOptions; body: Buffer }[] = [];
    vi.spyOn(https, 'request').mockImplementation(((options: https.RequestOptions, done: (res: EventEmitter) => void) => {
      const request = Object.assign(new EventEmitter(), {
        write: (body: Buffer) => { sent.push({ options, body }); },
        end: () => { const res = Object.assign(new EventEmitter(), { statusCode: status, headers: {} }); done(res); res.emit('end'); },
      });
      return request;
    }) as never);
    const send = getPushSender({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: b64(vapid.getPublicKey()), VAPID_PRIVATE_KEY: b64(vapid.getPrivateKey()) })!;
    const phone = createECDH('prime256v1'); phone.generateKeys();
    const auth = randomBytes(16);
    return { send, sent, phone, auth, vapid, target: { endpoint: device.endpoint, p256dh: b64(phone.getPublicKey()), auth: b64(auth) } };
  }
  const hkdf = (salt: Buffer, key: Buffer, info: Buffer, length: number) => {
    const prk = createHmac('sha256', salt).update(key).digest();
    return createHmac('sha256', prk).update(Buffer.concat([info, Buffer.from([1])])).digest().subarray(0, length);
  };

  it('only the phone can read it, and it is signed for that push service without a personal address', async () => {
    const { send, sent, phone, auth, vapid, target } = await sender(201);
    const message = { title: 'Аренда', body: 'Сегодня', url: '/recurring/rent', tag: 'bills' };
    expect(await send(target, message)).toBe('sent');
    const { options, body } = sent[0];
    expect(options.hostname).toBe('web.push.apple.com');
    expect(options.headers).toMatchObject({ TTL: 43200, Topic: 'bills', 'Content-Encoding': 'aes128gcm' });

    // RFC 8291, from the phone's side
    const salt = body.subarray(0, 16), serverKey = body.subarray(21, 86), cipher = body.subarray(86);
    const ikm = hkdf(auth, phone.computeSecret(serverKey), Buffer.concat([Buffer.from('WebPush: info\0'), phone.getPublicKey(), serverKey]), 32);
    const open = createDecipheriv('aes-128-gcm', hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12));
    open.setAuthTag(cipher.subarray(-16));
    const plain = Buffer.concat([open.update(cipher.subarray(0, -16)), open.final()]).toString();
    expect(JSON.parse(plain.slice(0, plain.lastIndexOf('}') + 1))).toEqual(message);

    const [head, claims, signature] = /t=([^,]+)/.exec((options.headers as Record<string, string>).Authorization)![1].split('.');
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toMatchObject({ aud: 'https://web.push.apple.com', sub: expect.stringMatching(/^https:/) });
    const point = vapid.getPublicKey();
    const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(point.subarray(1, 33)), y: b64(point.subarray(33)) } });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true);
  });

  it('tells a dropped subscription from a failure, and the failure does not name the address', async () => {
    const gone = await sender(410);
    expect(await gone.send(gone.target, { title: 'x', body: '', url: '/recurring', tag: 'bills' })).toBe('gone');
    vi.restoreAllMocks();
    const failed = await sender(500);
    const error = await failed.send(failed.target, { title: 'x', body: '', url: '/recurring', tag: 'bills' }).catch((e) => e);
    expect(error).toMatchObject({ code: 500 });
    expect(JSON.stringify({ ...error, m: error.message, s: error.stack })).not.toContain('secret-address');
  });
});
