/** The merged report: which months it reads, what it compares, and that currencies stay apart. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const svc = vi.hoisted(() => ({ stats: vi.fn(), expenses: vi.fn() }));
vi.mock('@/features/stats/services/statsService', async (original) => ({
  ...(await original<typeof import('@/features/stats/services/statsService')>()), fetchMonthStats: svc.stats,
}));
vi.mock('@/features/expenses/services/expensesService', () => ({ fetchMonthExpenses: svc.expenses }));

import { loadReport } from '@/features/analytics/services/reportService';
import { comparedMonthKey, reportMonthKeys } from '@/features/analytics/utils/reportRange';

const base = { userId: 'u1', currency: 'ILS' as const, weekStart: 'monday' as const, recurringOnly: false };
const stats = (month: string, ils: number, usd = 0) => ({
  month, totalExpenses: ils + usd, totalIncome: 0, byCategory: { food: ils + usd },
  totalsByCurrency: { ILS: ils, USD: usd }, incomeByCurrency: { ILS: 900 },
  byCategoryByCurrency: { ILS: { food: ils } }, currencyBreakdownComplete: true,
});
const expense = (id: string, date: Date, amount: number, extra = {}) =>
  ({ id, date: date.toISOString(), amount, currency: 'ILS', categoryId: 'food', ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  svc.stats.mockImplementation(async (_u: string, month: string) => stats(month, 100, 12));
  svc.expenses.mockResolvedValue([]);
});

describe('report ranges', () => {
  const now = new Date(2026, 0, 31, 12);
  it('spans the year boundary, oldest first', () => {
    expect(reportMonthKeys('month', now)).toEqual(['2026-01']);
    expect(reportMonthKeys('last', now)).toEqual(['2025-12']);
    expect(reportMonthKeys('3m', now)).toEqual(['2025-11', '2025-12', '2026-01']);
    expect(reportMonthKeys('12m', now)).toHaveLength(12);
  });
  it('compares single months only', () => {
    expect(comparedMonthKey('month', now)).toBe('2025-12');
    expect(comparedMonthKey('last', now)).toBe('2025-11');
    expect(comparedMonthKey('6m', now)).toBeNull();
  });
});

describe('loadReport', () => {
  it('reads the current month, the one before, and keeps other currencies out of the total', async () => {
    const report = await loadReport({ ...base, range: 'month', now: new Date(2026, 11, 26, 12) });
    expect(svc.stats.mock.calls.map((c) => c[1])).toEqual(['2026-12', '2026-11']);
    expect(report.months[0].totalExpenses).toBe(100);
    expect(report.previous?.totalExpenses).toBe(100);
    expect(report.foreign).toEqual([{ currency: 'USD', total: 12 }]); // the compared month adds nothing
  });
  it('covers a week that began in the previous month', async () => {
    const now = new Date(2026, 9, 2, 12); // Friday; the week began on Monday 28 September
    svc.expenses.mockImplementation(async (_u: string, month: string) =>
      month === '2026-09' ? [expense('a', new Date(2026, 8, 29, 1), 40)] : [expense('b', now, 5), expense('c', now, 7, { currency: 'USD' })]);
    const { week } = await loadReport({ ...base, range: 'month', now });
    expect(week.map((d) => d.amount)).toEqual([0, 40, 0, 0, 5, 0, 0]);
  });
  it('reads no raw expenses for a longer range', async () => {
    const report = await loadReport({ ...base, range: '6m', now: new Date(2026, 11, 26, 12) });
    expect(svc.expenses).not.toHaveBeenCalled();
    expect(report.months).toHaveLength(6);
    expect(report.previous).toBeNull();
    expect(report.week).toEqual([]);
  });
  it('rebuilds a recurring-only report from the entries, foreign ones apart', async () => {
    const now = new Date(2026, 11, 26, 12);
    svc.expenses.mockResolvedValue([
      expense('a', now, 30, { isRecurring: true }), expense('b', now, 500), expense('c', now, 9, { isRecurring: true, currency: 'USD' }),
    ]);
    const report = await loadReport({ ...base, range: 'month', recurringOnly: true, now });
    expect(report.months[0].totalExpenses).toBe(30);
    expect(report.foreign).toEqual([{ currency: 'USD', total: 9 }]);
    expect(svc.stats).not.toHaveBeenCalled();
    expect(svc.expenses).toHaveBeenCalledTimes(1); // the week reuses the month
  });
});
