import { beforeEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => ({ setDoc: vi.fn(), deleteDoc: vi.fn() }));
vi.mock('firebase/firestore', () => ({ ...fs, doc: (_db: unknown, ...path: string[]) => path.join('/'), serverTimestamp: () => '<now>' }));
const session = vi.hoisted(() => ({ uid: 'alice' as string | null }));
vi.mock('@/shared/lib/firebase', () => ({
  getDb: () => ({}), getFirebaseAuth: () => ({ currentUser: session.uid && { uid: session.uid, getIdToken: async () => 'token' } }),
}));
import { openReminder, showReminder } from '@/app/pushEvents';

type Client = typeof import('@/features/reminders/pushClient');
const KEY = 'AQID'; // bytes 1, 2, 3
let subscription: { endpoint: string; key: number[]; unsubscribe: ReturnType<typeof vi.fn> } | null;
let created: number;
let permission: NotificationPermission;

async function client(key = KEY): Promise<Client> {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', key);
  return import('@/features/reminders/pushClient');
}
const make = (key: number[]) => {
  created += 1;
  subscription = { endpoint: `https://web.push.apple.com/${created}`, key, unsubscribe: vi.fn(async () => { subscription = null; return true; }) };
};
const asSubscription = () => subscription && {
  options: { applicationServerKey: new Uint8Array(subscription.key).buffer }, unsubscribe: subscription.unsubscribe,
  toJSON: () => ({ endpoint: subscription!.endpoint, keys: { p256dh: 'p', auth: 'a' } }),
};
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  fs.setDoc.mockResolvedValue(undefined);
  fs.deleteDoc.mockResolvedValue(undefined);
  subscription = null; created = 0; permission = 'granted'; session.uid = 'alice';
  const pushManager = {
    getSubscription: async () => asSubscription(),
    subscribe: async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => { make([...applicationServerKey]); return asSubscription(); },
  };
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', { get permission() { return permission; }, requestPermission: async () => permission });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve({ pushManager }), getRegistration: async () => ({ pushManager }) } });
});

describe('this device and payment reminders', () => {
  it('turning on registers the browser; a launch writes again only when something changed', async () => {
    const c = await client();
    expect(await c.enableReminders('alice', 'ru')).toBe('on');
    expect(fs.setDoc).toHaveBeenCalledWith(expect.stringMatching(/users\/alice\/pushDevices\/[0-9a-f]{64}$/),
      expect.objectContaining({ endpoint: 'https://web.push.apple.com/1', language: 'ru', updatedAt: '<now>' }), { merge: true });
    await c.refreshReminders('alice', 'ru');
    expect(fs.setDoc).toHaveBeenCalledTimes(1);
    await c.refreshReminders('alice', 'en');
    expect(fs.setDoc).toHaveBeenCalledTimes(2);
  });
  it('a refusal registers nothing', async () => {
    const c = await client();
    permission = 'denied';
    expect(await c.enableReminders('alice', 'ru')).toBe('denied');
    expect([c.remindersOn('alice'), c.pushSupport(), fs.setDoc.mock.calls.length]).toEqual([false, 'denied', 0]);
  });
  it('signing out silences the device, and signing in again registers it anew', async () => {
    const c = await client();
    await c.enableReminders('alice', 'ru');
    await c.pauseReminders('alice');
    expect([subscription, fs.deleteDoc.mock.calls.length]).toEqual([null, 1]);
    expect(c.remindersOn('bob')).toBe(false);
    await c.refreshReminders('alice', 'ru');
    expect(fs.setDoc).toHaveBeenCalledTimes(2);
  });
  it('is registered again after signing back in even if the browser kept the same address', async () => {
    const c = await client();
    await c.enableReminders('alice', 'ru');
    subscription!.unsubscribe.mockImplementation(async () => false);
    await c.pauseReminders('alice');
    await c.refreshReminders('alice', 'ru');
    expect(fs.setDoc).toHaveBeenCalledTimes(2);
  });
  it('turning off is remembered', async () => {
    const c = await client();
    await c.enableReminders('alice', 'ru');
    await c.disableReminders('alice');
    await c.refreshReminders('alice', 'ru');
    expect([c.remindersOn('alice'), subscription, fs.setDoc.mock.calls.length]).toEqual([false, null, 1]);
  });
  it('replaces a subscription made with an older key', async () => {
    make([9, 9, 9]);
    const old = subscription!;
    const c = await client();
    await c.enableReminders('alice', 'ru');
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(fs.setDoc).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ endpoint: 'https://web.push.apple.com/2' }), expect.anything());
  });
  it('does not register one account\'s browser for another', async () => {
    const c = await client();
    session.uid = 'bob';
    await c.enableReminders('alice', 'ru');
    expect(fs.setDoc).not.toHaveBeenCalled();
  });
  it('a failed save is not shown as on', async () => {
    const c = await client();
    fs.setDoc.mockRejectedValue(Object.assign(new Error('no'), { code: 'permission-denied' }));
    await expect(c.enableReminders('alice', 'ru')).rejects.toThrow();
    expect(c.remindersOn('alice')).toBe(false);
  });
  it('is hidden without keys, and an iPhone tab is sent to the Home Screen', async () => {
    expect((await client('')).pushSupport()).toBe('unavailable');
    const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)');
    expect((await client()).pushSupport()).toBe('install');
    agent.mockRestore();
  });
});

describe('the worker', () => {
  const run = async (handler: (sw: never, event: never) => void, sw: object, event: object) => {
    let work: Promise<unknown> = Promise.resolve();
    handler(sw as never, { ...event, waitUntil: (p: Promise<unknown>) => { work = p; } } as never);
    await work;
  };
  const push = async (json: () => unknown) => {
    const showNotification = vi.fn(async () => {});
    await run(showReminder, { registration: { showNotification } }, { data: { json } });
    return showNotification.mock.calls[0] as unknown as [string, { body: string; data: { url: string } }];
  };
  it('shows every push, also an unreadable one, and opens only the payments', async () => {
    expect(await push(() => ({ title: 'Аренда', body: 'Сегодня', url: '/recurring/rent' }))).toMatchObject(['Аренда', { body: 'Сегодня', renotify: true, data: { url: '/recurring/rent' } }]);
    expect((await push(() => { throw new Error('not json'); }))[0]).toBe('Family Budget');
    expect((await push(() => ({ title: 'x', url: 'https://evil.example' })))[1].data.url).toBe('/recurring');
  });
  it('a tap moves the open app without reloading it, and opens a closed one', async () => {
    const event = { notification: { close: vi.fn(), data: { url: '/recurring/rent' } } };
    const open = { focused: false, focus: vi.fn(async () => {}), postMessage: vi.fn() };
    const openWindow = vi.fn(async () => null);
    await run(openReminder, { clients: { matchAll: async () => [open], openWindow } }, event);
    expect([open.postMessage.mock.calls, openWindow.mock.calls]).toEqual([[[{ type: 'open-reminder', url: '/recurring/rent' }]], []]);
    await run(openReminder, { clients: { matchAll: async () => [], openWindow } }, event);
    expect(openWindow).toHaveBeenCalledWith('/recurring/rent');
  });
});
