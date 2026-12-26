import type { SerializableExpense } from '@/shared/types';
import { toLocalMonthKey } from '@/shared/utils/dateKey';

/**
 * Category ids the user filed purchases under in one month, most used first;
 * a tie goes to the one used later. Recurring payments are left out: nobody
 * types them in, so they say nothing about the next purchase.
 */
export function mostUsedCategoryIds(expenses: SerializableExpense[], month: string): string[] {
  const usage = new Map<string, { count: number; last: string }>();
  for (const expense of expenses) {
    if (expense.isRecurring || expense.recurringId || !expense.categoryId) continue;
    if (toLocalMonthKey(expense.date) !== month) continue;
    const seen = usage.get(expense.categoryId);
    usage.set(expense.categoryId, {
      count: (seen?.count ?? 0) + 1,
      last: seen && seen.last > expense.date ? seen.last : expense.date,
    });
  }
  return [...usage]
    .sort(([, a], [, b]) => b.count - a.count || b.last.localeCompare(a.last))
    .map(([id]) => id);
}
