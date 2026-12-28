/** The finished month in the bell: compared with full months only, and never with numbers that may be incomplete. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import type { Category, SerializableExpense, UserProfile } from '@/shared/types';
import type { MonthStats } from '@/features/stats/services/statsService';

const f = vi.hoisted(() => ({ fetchMonthStats: vi.fn(), fetchRecurringIncome: vi.fn() }));
vi.mock('@/features/stats/services/statsService', async (original) => ({ ...(await original<object>()), fetchMonthStats: f.fetchMonthStats }));
vi.mock('@/features/income/services/recurringIncomeService', async (original) => ({ ...(await original<object>()), fetchRecurringIncome: f.fetchRecurringIncome }));

import { store } from '@/store/store';
import { setUser } from '@/features/auth/store/authSlice';
import { setCategories } from '@/features/categories/store/categoriesSlice';
import { forgetExpenses, prependExpense } from '@/features/expenses/store/expensesSlice';
import { setIncome } from '@/features/income/store/incomeSlice';
import { hydrateNotifications } from '@/features/notifications/store/notificationsSlice';
import { buildMonthSummary, dueMonthSummary, summaryMonths } from '@/features/chat/bot/monthly';
import { useMonthSummary } from '@/features/chat/hooks/useMonthSummary';

const cat = (id: string, name = id): Category => ({
  id, name, userId: 'u1', icon: 'box', color: '#111111', isPrivate: false, order: 0, type: 'expense',
});
const CATS = [cat('cafe', 'Кофейня'), cat('food', 'Еда'), cat('wear', 'Вещи'), cat('savings', 'Savings')];
const month = (key: string, byCategory: Record<string, number>, income = 0, usd = 0): MonthStats => {
  const spent = Object.values(byCategory).reduce((sum, amount) => sum + amount, 0);
  return {
    month: key, totalExpenses: spent + usd, totalIncome: income, byCategory,
    totalsByCurrency: { ILS: spent, ...(usd ? { USD: usd } : {}) }, incomeByCurrency: { ILS: income },
    byCategoryByCurrency: { ILS: byCategory }, currencyBreakdownComplete: true,
  };
};
const empty = (key: string) => month(key, {});
const KEYS = ['2026-12', '2026-11', '2026-10', '2026-09', '2026-08'];
const say = (stats: MonthStats[], language = 'ru') => {
  const summary = buildMonthSummary({ stats, currency: 'ILS', language, categories: CATS });
  return summary && { title: summary.title, lines: summary.text.replace(/\u202F/g, ' ').split('\n') };
};

describe('buildMonthSummary', () => {
  it('compares with the average of the three months before and names what grew', () => {
    const usual = KEYS.slice(1).map((key) => month(key, { cafe: 200, food: 800, savings: 100 }));
    expect(say([month('2026-12', { cafe: 500, food: 820, wear: 210, savings: 900 }, 4000), ...usual])).toEqual({
      title: 'Итог месяца: декабрь',
      lines: ['Потрачено ₪ 2,430, на 121% больше обычного.', 'Больше обычного: Кофейня +₪ 300, Вещи +₪ 210.', 'Осталось ₪ 1,570 из дохода ₪ 4,000.'],
    });
  });

  it('does not take someone’s first month for a usual one', () => {
    // August is empty, so September began somewhere in its middle
    const stats = [month('2026-12', { food: 1000 }), month('2026-11', { food: 1000 }), month('2026-10', { food: 1000 }), month('2026-09', { food: 10 }), empty('2026-08')];
    expect(say(stats)!.lines).toEqual(['Потрачено ₪ 1,000, как обычно.', 'Больше всего ушло на: Еда ₪ 1,000.']);
    // And with nothing to compare with, it only says what was spent
    expect(say([stats[0], month('2026-11', { food: 5 }), ...KEYS.slice(2).map(empty)])!.lines[0]).toBe('Потрачено ₪ 1,000.');
  });

  it('says when more was spent than earned, and keeps other currencies apart', () => {
    const lines = say([month('2026-12', { food: 900 }, 500, 120), ...KEYS.slice(1).map((key) => month(key, { food: 1000 }))], 'en')!.lines;
    expect(lines).toEqual(['Spent ₪ 900, 10% less than usual.', 'Most went to: Еда ₪ 900.', 'Spent ₪ 400 more than you earned.', 'In other currencies: $ 120.']);
  });

  it('is silent about a month without entries', () => {
    expect(say([empty('2026-12'), ...KEYS.slice(1).map((key) => month(key, { food: 5 }))])).toBeNull();
  });

  it('is due in the first ten days, for the month before, across the year', () => {
    localStorage.clear();
    expect(dueMonthSummary('u1', new Date(2027, 0, 1))).toBe('2026-12');
    expect(dueMonthSummary('u1', new Date(2027, 0, 10, 23))).toBe('2026-12');
    expect(dueMonthSummary('u1', new Date(2027, 0, 11))).toBeNull();
    expect(summaryMonths('2026-02')).toEqual(['2026-02', '2026-01', '2025-12', '2025-11', '2025-10']);
  });
});

describe('sending it', () => {
  const Shell = () => { useMonthSummary(); return null; };
  const sent = () => store.getState().notifications.items.filter((n) => n.kind === 'monthly');
  const show = async () => { const view = render(<Provider store={store}><Shell /></Provider>); await act(async () => {}); return view; };
  const later = async (ms: number) => { vi.setSystemTime(Date.now() + ms); await act(async () => { fireEvent(document, new Event('visibilitychange')); }); };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 1, 9) });
    f.fetchRecurringIncome.mockResolvedValue([]);
    f.fetchMonthStats.mockImplementation(async (_uid: string, key: string) => month(key, { food: 100 }));
    store.dispatch(setUser(null));
    store.dispatch(setUser({ id: 'u1', name: 'A', email: 'a@x.com', currency: 'ILS', language: 'en' } as UserProfile));
    store.dispatch(hydrateNotifications('u1'));
    store.dispatch(setCategories({ type: 'expense', categories: CATS }));
    store.dispatch(setIncome([]));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('goes out once, from the server’s numbers', async () => {
    await (await show()).unmount();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ title: 'Month in review: December', data: { month: '2026-12' } });
    expect(f.fetchMonthStats.mock.calls.every(([, , source]) => source === 'server')).toBe(true);
    await show();
    expect(sent()).toHaveLength(1);
  });

  it('goes out when the month turns with the app left open', async () => {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59));
    await show();
    expect(sent()).toHaveLength(0);
    await later(2 * 60_000);
    expect(sent()).toHaveLength(1);
  });

  it('a failed read marks nothing and is tried again', async () => {
    f.fetchMonthStats.mockRejectedValueOnce(new Error('offline'));
    await show();
    expect(sent()).toHaveLength(0);
    await later(30_000);
    expect(sent()).toHaveLength(0);
    await later(60_000);
    expect(sent()).toHaveLength(1);
  });

  it('waits for last month’s salary to be booked and for its entries to be sent', async () => {
    store.dispatch(setCategories({ type: 'income', categories: [{ ...cat('pay'), type: 'income' }] }));
    f.fetchRecurringIncome.mockResolvedValueOnce([{ isActive: true, nextDueDate: '2026-12-28', categoryId: 'pay' }]);
    await show();
    expect(sent()).toHaveLength(0);
    f.fetchRecurringIncome.mockResolvedValue([{ isActive: true, nextDueDate: '2027-01-28' }, { isActive: false, nextDueDate: '2026-05-01' }]);
    act(() => { store.dispatch(prependExpense({ id: 'w', userId: 'u1', amount: 5, currency: 'ILS', categoryId: 'food', date: '2026-12-31T20:00:00', splits: [], tags: [], pending: 'waiting' } as unknown as SerializableExpense)); });
    await later(120_000);
    expect(sent()).toHaveLength(0);
    act(() => { store.dispatch(forgetExpenses(['w'])); });
    await later(60_000);
    expect(sent()).toHaveLength(1);
  });

  it('a salary in a removed category does not hold it back, but leaves the income out', async () => {
    f.fetchMonthStats.mockImplementation(async (_uid: string, key: string) => month(key, { food: 100 }, 5000));
    store.dispatch(setCategories({ type: 'income', categories: [{ ...cat('pay'), type: 'income', archived: true }] }));
    f.fetchRecurringIncome.mockResolvedValue([{ isActive: true, nextDueDate: '2026-12-28', categoryId: 'pay' }]);
    await show();
    expect(sent()).toHaveLength(1);
    expect(sent()[0].text).not.toMatch(/income/);
  });

  it('does not reach the next account', async () => {
    let answer!: (stats: MonthStats) => void;
    f.fetchMonthStats.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    await show();
    act(() => { store.dispatch(setUser({ id: 'u2', name: 'B', email: 'b@x.com', currency: 'ILS', language: 'en' } as UserProfile)); });
    await act(async () => { answer(month('2026-12', { food: 1 })); });
    expect(sent()).toHaveLength(0);
  });
});
