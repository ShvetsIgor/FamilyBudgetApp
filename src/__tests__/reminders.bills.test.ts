import { describe, expect, it } from 'vitest';
import { billsToRemind, reminderMessage, type Bill } from '@/features/reminders/bills';
import { isPushEndpoint } from '@/features/reminders/pushEndpoint';
import { makeT } from '@/shared/utils/makeT';

const bill = (over: Partial<Bill> = {}): Bill => ({
  id: 'rent', name: 'Аренда', amount: 3500, currency: 'ILS', frequency: 'monthly', reminderDays: 3, isActive: true, dueKey: '2026-12-31', ...over,
});
const days = (today: string, last?: string, over: Partial<Bill> = {}) => billsToRemind([bill(over)], today, last).map((b) => b.days);

describe('when a payment is reminded of', () => {
  it('ahead of time, on the day and once after it, and on no other day', () => {
    const month = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, 11, 25 + i)).toISOString().slice(0, 10));
    expect(month.filter((today) => days(today).length > 0)).toEqual(['2026-12-28', '2026-12-31', '2027-01-01']);
  });
  it('with «0 days before» only on the day and after it', () => {
    expect(days('2026-12-30', undefined, { reminderDays: 0 })).toEqual([]);
    expect(days('2026-12-31', undefined, { reminderDays: 0 })).toEqual([0]);
  });
  it('a moment that fell on skipped days is still reported, once', () => {
    expect(days('2026-12-29', '2026-12-27')).toEqual([2]); // the 28th was skipped
    expect(days('2026-12-29', '2026-12-28')).toEqual([]);
    expect(days('2027-01-03', '2026-12-30')).toEqual([-3]);
  });
  it('a long absence does not bring up old debts', () => {
    expect(days('2027-02-20', '2026-12-01')).toEqual([]);
  });
  it('a payment never marked as paid is still reminded of every month', () => {
    const over = { dueKey: '2026-12-01' };
    const month = Array.from({ length: 34 }, (_, i) => new Date(Date.UTC(2026, 11, 3 + i)).toISOString().slice(0, 10));
    expect(month.filter((today) => days(today, undefined, over).length > 0)).toEqual(['2026-12-29', '2027-01-01', '2027-01-02']);
    expect(days('2027-01-01', undefined, { ...over, endKey: '2026-12-31' })).toEqual([]);
  });
  it('a weekly payment on its day is «today», also when last week\'s was missed or the next is already near', () => {
    expect(days('2026-12-31', undefined, { frequency: 'weekly', reminderDays: 7 })).toEqual([0]);
    expect(days('2027-01-07', undefined, { frequency: 'weekly', reminderDays: 7 })).toEqual([0]);
  });
  it('says nothing about paused payments and finished terms', () => {
    expect(days('2026-12-31', undefined, { isActive: false })).toEqual([]);
    expect(days('2026-12-31', undefined, { endKey: '2026-12-30' })).toEqual([]);
    expect(days('2026-12-31', undefined, { endKey: '2026-12-31' })).toEqual([0]);
  });
});

describe('what the reminder says', () => {
  const ru = makeT('ru');
  it('one payment: its name, day and amount, and it opens that payment', () => {
    const due = billsToRemind([bill()], '2026-12-31');
    expect(reminderMessage(due, ru)).toEqual({ title: 'Аренда', body: 'Сегодня · ₪\u202F3,500', url: '/recurring/rent' });
    expect(reminderMessage(billsToRemind([bill({ reminderDays: 1 })], '2026-12-30'), makeT('en')).body).toBe('Tomorrow · ₪\u202F3,500');
    expect(reminderMessage(billsToRemind([bill()], '2027-01-01'), ru).body).toBe('Просрочено 1 дн · ₪\u202F3,500');
  });
  it('several: the most urgent first, each in its own currency, and the rest counted', () => {
    const many = [bill({ dueKey: '2027-01-03' }), ...['a', 'b', 'c', 'd', 'e'].map((id) => bill({ id, name: id, amount: 10, currency: 'USD' }))];
    const { title, body, url } = reminderMessage(billsToRemind(many, '2026-12-31'), ru);
    expect(title).toBe('Платежи: 6');
    expect(body.split('\n')).toEqual([...['a', 'b', 'c', 'd'].map((id) => `${id} · Сегодня · $\u202F10`), 'и ещё 2']);
    expect(url).toBe('/recurring');
  });
});

describe('addresses the server may send to', () => {
  it.each(['https://web.push.apple.com/QA', 'https://fcm.googleapis.com/fcm/send/x:y',
    'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x'])('accepts %s', (url) => {
    expect(isPushEndpoint(url)).toBe(true);
  });
  it.each(['http://web.push.apple.com/x', 'https://169.254.169.254/latest', 'https://evil.example/web.push.apple.com',
    'https://push.apple.com.evil.example/x', 'https://evilpush.apple.com/x', 'https://fcm.googleapis.com:8443/x',
    'https://user@web.push.apple.com/x', 'not a url', '', null, `https://web.push.apple.com/${'x'.repeat(1100)}`])('refuses %s', (url) => {
    expect(isPushEndpoint(url)).toBe(false);
  });
});
