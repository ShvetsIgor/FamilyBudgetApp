import { addDays, format, startOfWeek } from 'date-fns';
import { fetchMonthExpenses } from '@/features/expenses/services/expensesService';
import { fetchMonthStats, foreignTotals, toOwnCurrency, type MonthStats } from '@/features/stats/services/statsService';
import { isRecurringExpense, monthStatsFromExpenses } from '@/features/analytics/utils/monthStatsFromExpenses';
import { comparedMonthKey, reportMonthKeys, type ReportRange } from '@/features/analytics/utils/reportRange';
import { groupByCurrency } from '@/shared/utils/currencyTotals';
import { toLocalDateKey, toLocalMonthKey } from '@/shared/utils/dateKey';
import type { Currency, SerializableExpense } from '@/shared/types';

export interface ReportData {
  /** The range's months in the account currency, oldest first */
  months: MonthStats[];
  /** The month before a single-month range */
  previous: MonthStats | null;
  /** Spend in other currencies: there is no rate to fold it into the totals */
  foreign: { currency: Currency; total: number }[];
  /** The current week, only for the current month */
  week: { isoDate: string; amount: number }[];
}

interface ReportInput {
  userId: string;
  range: ReportRange;
  currency: Currency;
  weekStart: 'monday' | 'sunday';
  recurringOnly: boolean;
  now: Date;
}

export async function loadReport({ userId, range, currency, weekStart, recurringOnly, now }: ReportInput): Promise<ReportData> {
  const keys = reportMonthKeys(range, now);
  const weekBegin = startOfWeek(now, { weekStartsOn: weekStart === 'monday' ? 1 : 0 });
  const weekDays = range === 'month' ? Array.from({ length: 7 }, (_, i) => addDays(weekBegin, i)) : [];
  // A week can start in the previous month or end in the next one
  const weekMonths = [...new Set(weekDays.map((day) => toLocalMonthKey(day)))];

  const raw = new Map<string, Promise<SerializableExpense[]>>();
  const expensesOf = (month: string) => {
    if (!raw.has(month)) raw.set(month, fetchMonthExpenses(userId, month));
    return raw.get(month)!;
  };
  const weekExpenses = Promise.all(weekMonths.map(expensesOf)).then((lists) => lists.flat()
    .filter((e) => e.currency === currency && (!recurringOnly || isRecurringExpense(e))));

  const week = async () => {
    const expenses = await weekExpenses;
    return weekDays.map((day) => {
      const isoDate = format(day, 'yyyy-MM-dd');
      return {
        isoDate,
        amount: expenses.filter((e) => toLocalDateKey(e.date) === isoDate).reduce((sum, e) => sum + e.amount, 0),
      };
    });
  };

  if (recurringOnly) {
    // Stored monthlyStats carry no recurring flag, so this view is rebuilt from raw expenses
    const [lists, weekData] = await Promise.all([Promise.all(keys.map(expensesOf)), week()]);
    const recurring = lists.flat().filter(isRecurringExpense);
    return {
      months: monthStatsFromExpenses(recurring.filter((e) => e.currency === currency), keys),
      previous: null,
      foreign: groupByCurrency(recurring.filter((e) => e.currency !== currency)),
      week: weekData,
    };
  }

  const compared = comparedMonthKey(range, now);
  const [stats, previous, weekData] = await Promise.all([
    Promise.all(keys.map((month) => fetchMonthStats(userId, month))),
    compared ? fetchMonthStats(userId, compared) : null,
    week(),
  ]);
  return {
    months: stats.map((m) => toOwnCurrency(m, currency)),
    previous: previous && toOwnCurrency(previous, currency),
    foreign: foreignTotals(stats, currency),
    week: weekData,
  };
}
