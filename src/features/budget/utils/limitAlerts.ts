import type { TFunc } from '@/shared/utils/makeT';
import type { Currency, SerializableExpense } from '@/shared/types';
import { formatAmount } from '@/shared/utils/currency';
import { toLocalMonthKey } from '@/shared/utils/dateKey';
import { spentByCategory, type Envelope } from './envelopes';

export interface ReachedLimit {
  catId: string;
  name: string;
  limit: number;
  /** Below zero once the limit is exceeded */
  left: number;
  level: 85 | 100;
}

/** Limits that are nearly used up or already exceeded, the fullest first. */
export function reachedLimits(envelopes: Envelope[]): ReachedLimit[] {
  return envelopes.flatMap(({ catId, name, limit, spent }) => {
    const left = Math.round((limit - spent) * 100) / 100 || 0; // 0.1 + 0.2 must not exceed 0.3, and «-0» is 0
    const level = left <= 0 ? 100 : spent >= limit * 0.85 ? 85 : 0;
    return level === 0 ? [] : [{ catId, name, limit, left, level: level as 85 | 100 }];
  });
}

export function limitText(t: TFunc, { name, limit, left }: ReachedLimit, currency: Currency): string {
  const params = { name: t.cat(name), limit: formatAmount(limit, currency) };
  if (left > 0) return t('budget.limitLeft', { ...params, left: formatAmount(left, currency) });
  if (left === 0) return t('budget.limitUsedUp', params);
  return t('budget.limitOver', { ...params, over: formatAmount(-left, currency) });
}

/** Where the limits stood when the bell last looked, for one month. */
export interface LimitMarks {
  month: string;
  told: Record<string, { limit: number; level: number }>;
}

/**
 * Something new to say: a limit reached 85% or 100%, or was changed since. The
 * marks follow the spending down too, so a mistyped amount that was taken back
 * does not use up the warning about a real one.
 */
export function compareLimits(marks: LimitMarks | null, month: string, reached: ReachedLimit[]): { fresh: boolean; marks: LimitMarks } {
  const told = marks?.month === month ? marks.told : {};
  return {
    fresh: reached.some(({ catId, limit, level }) => told[catId]?.limit !== limit || told[catId].level < level),
    marks: { month, told: Object.fromEntries(reached.map(({ catId, limit, level }) => [catId, { limit, level }])) },
  };
}

type Spent = Pick<SerializableExpense, 'amount' | 'categoryId' | 'currency' | 'date' | 'splits'>;

/** Categories this entry adds spending to; for an edit, only those it adds more to than before. */
export function raisedCategoryIds(expense: Spent, previous?: Spent): string[] {
  const comparable = previous && previous.currency === expense.currency && toLocalMonthKey(previous.date) === toLocalMonthKey(expense.date);
  const before = comparable ? spentByCategory([previous]) : {};
  return Object.entries(spentByCategory([expense]))
    .filter(([catId, amount]) => amount > (before[catId] ?? 0))
    .map(([catId]) => catId);
}
