import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

vi.mock('server-only', () => ({}));
import { sendDueReminders } from '@/features/reminders/server/sendReminders';

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('This test requires the Firestore emulator.');
const app = initializeApp({ projectId: 'demo-reminders' }, 'reminders-tests');
const db = getFirestore(app);
const send = vi.fn();

const device = (uid: string, id: string, over: Record<string, unknown> = {}) => db.doc(`users/${uid}/pushDevices/${id}`).set({
  endpoint: `https://web.push.apple.com/${uid}-${id}`, p256dh: 'p', auth: 'a', timeZone: 'Asia/Jerusalem', language: 'ru',
  updatedAt: Timestamp.fromMillis(1), ...over,
});
// The app stores a payment's day as local midnight, which in Israel is still the evening before in UTC
const bill = (uid: string, id: string, due: string, over: Record<string, unknown> = {}) => db.doc(`recurringPayments/${uid}/items/${id}`).set({
  name: id, amount: 45, currency: 'ILS', frequency: 'monthly', reminderDays: 3, isActive: true, nextDueDate: Timestamp.fromDate(new Date(`${due}T00:00:00+02:00`)), ...over,
});
const at = (iso: string) => sendDueReminders({ db, send, now: new Date(iso) });
const lastDay = async (uid: string, id: string) => (await db.doc(`users/${uid}/pushDevices/${id}`).get()).data()?.lastDay;
const bodies = () => send.mock.calls.map(([target, message]) => `${target.uid}: ${message.title} ${message.body}`);

beforeEach(async () => {
  send.mockReset().mockResolvedValue('sent');
  await Promise.all(['users', 'recurringPayments'].map((name) => db.recursiveDelete(db.collection(name))));
});
afterAll(async () => { await db.terminate(); await deleteApp(app); });

it('reminds each owner of their own payments, in the morning of their own time zone', async () => {
  await device('alice', 'phone');
  await bill('alice', 'Netflix', '2026-12-31');
  await device('dana', 'phone', { timeZone: 'America/Toronto', language: 'en' });
  await db.doc('recurringPayments/dana/items/Rent').set({ name: 'Rent', amount: 900, currency: 'CAD', frequency: 'monthly', reminderDays: 0, isActive: true,
    nextDueDate: Timestamp.fromDate(new Date('2026-12-31T00:00:00-05:00')) });
  await bill('bob', 'Gym', '2026-12-31'); // nobody asked for bob's reminders

  await at('2026-12-31T03:10:00Z'); // 05:10 in Israel, the evening before in Toronto (22:10)
  expect(bodies()).toEqual([]);
  await at('2026-12-31T06:20:00Z');
  expect(bodies()).toEqual(['alice: Netflix Сегодня · ₪\u202F45']);
  await at('2026-12-31T13:20:00Z');
  expect(bodies().slice(1)).toEqual(['dana: Rent Today · CA$\u202F900']);
});

it('sends once a day even when the schedule delivers a run twice, and keeps quiet when nothing is due', async () => {
  await device('alice', 'phone');
  await bill('alice', 'Netflix', '2026-12-31');
  await Promise.all([at('2026-12-31T06:20:00Z'), at('2026-12-31T06:20:00Z')]);
  await at('2026-12-31T09:20:00Z');
  expect(send).toHaveBeenCalledTimes(1);
  await at('2027-01-02T06:20:00Z'); // the 1st was skipped: «overdue» is said a day late rather than never
  expect(bodies()[1]).toBe('alice: Netflix Просрочено 2 дн · ₪\u202F45');
  await at('2027-01-03T06:20:00Z');
  expect(send).toHaveBeenCalledTimes(2);
  expect(await lastDay('alice', 'phone')).toBe('2027-01-03');
});

it('tries again later in the day when the push service failed, and one failure does not stop the others', async () => {
  await device('alice', 'phone', { lastDay: '2026-12-30' });
  await device('bob', 'phone');
  await bill('alice', 'Netflix', '2026-12-31');
  await bill('bob', 'Gym', '2026-12-31');
  const onError = vi.fn();
  send.mockImplementation(async (target) => { if (target.uid === 'alice') throw new Error('down'); return 'sent'; });
  expect(await sendDueReminders({ db, send, onError, now: new Date('2026-12-31T06:20:00Z') })).toMatchObject({ sent: 1, failed: 1 });
  expect(onError).toHaveBeenCalledTimes(1);
  expect(await lastDay('alice', 'phone')).toBe('2026-12-30');
  send.mockResolvedValue('sent');
  await at('2026-12-31T09:20:00Z');
  expect(bodies().at(-1)).toContain('alice: Netflix');
  expect(send).toHaveBeenCalledTimes(3);
});

it('forgets a device whose browser dropped the subscription', async () => {
  await device('alice', 'old');
  await bill('alice', 'Netflix', '2026-12-31');
  send.mockResolvedValue('gone');
  expect(await at('2026-12-31T06:20:00Z')).toMatchObject({ gone: 1 });
  expect((await db.doc('users/alice/pushDevices/old').get()).exists).toBe(false);
});

it('a browser shows the bills of the account that used it last, and unusable records are skipped', async () => {
  const endpoint = 'https://fcm.googleapis.com/fcm/send/shared';
  await device('alice', 'shared', { endpoint });
  await device('bob', 'shared', { endpoint, updatedAt: Timestamp.fromMillis(2) });
  await device('carol', 'evil', { endpoint: 'https://169.254.169.254/latest' });
  await device('carol', 'zone', { timeZone: 'Nowhere/City' });
  for (const uid of ['alice', 'bob', 'carol']) await bill(uid, 'Bill', '2026-12-31');
  expect(await at('2026-12-31T06:20:00Z')).toMatchObject({ sent: 1, failed: 0 });
  expect(bodies()).toEqual(['bob: Bill Сегодня · ₪\u202F45']);
});
