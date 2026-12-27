import type { Currency, SerializableExpense, SerializableIncome } from '@/shared/types';
import { groupByCurrency, type CurrencyTotal } from '@/shared/utils/currencyTotals';
import { toLocalDateKey, toLocalMonthKey } from '@/shared/utils/dateKey';

export type RecentEntry =
  | { kind: 'expense'; entry: SerializableExpense }
  | { kind: 'income'; entry: SerializableIncome };

export interface RecentDay {
  day: string;
  entries: RecentEntry[];
  /** Expenses only, per currency: income is not spending */
  spent: CurrencyTotal[];
}

/** Whole days, newest first: today and yesterday, then earlier ones until the list is worth reading. */
export const RECENT_MIN_ENTRIES = 8;

/** Yesterday on the 1st, or a quiet start of a month: the list needs the month before too. */
export function needsPreviousMonth(currentMonthEntries: number, now: Date): boolean {
  return now.getDate() === 1 || currentMonthEntries < RECENT_MIN_ENTRIES;
}

export function recentDays(
  expenses: readonly SerializableExpense[],
  incomes: readonly SerializableIncome[],
  now: Date,
): RecentDay[] {
  const today = toLocalDateKey(now);
  const yesterday = toLocalDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12));
  // Months opened on other screens stay in the store; only these two are complete here
  const oldest = toLocalMonthKey(new Date(now.getFullYear(), now.getMonth() - 1, 15));
  const byDay = new Map<string, RecentEntry[]>();
  const add = (item: RecentEntry) => {
    const day = toLocalDateKey(item.entry.date);
    if (day > today) return; // dated ahead: it belongs to its own day
    if (day.slice(0, 7) < oldest) return;
    byDay.set(day, [...(byDay.get(day) ?? []), item]);
  };
  expenses.forEach((entry) => add({ kind: 'expense', entry }));
  incomes.forEach((entry) => add({ kind: 'income', entry }));

  const days: RecentDay[] = [];
  let count = 0;
  for (const day of [...byDay.keys()].sort().reverse()) {
    if (count >= RECENT_MIN_ENTRIES && day < yesterday) break;
    const entries = byDay.get(day)!.sort((a, b) => b.entry.createdAt.localeCompare(a.entry.createdAt));
    count += entries.length;
    days.push({
      day, entries,
      spent: groupByCurrency(entries.flatMap((item) => item.kind === 'expense'
        ? [{ amount: item.entry.amount, currency: item.entry.currency as Currency }] : [])),
    });
  }
  return days;
}
