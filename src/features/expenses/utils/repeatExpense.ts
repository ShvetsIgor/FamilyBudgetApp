import type { AddExpenseInput } from '@/features/expenses/services/expensesService';
import { resolveExpensePrivacy } from './expensePrivacy';
import type { Category, SerializableExpense } from '@/shared/types';

/** Tags that tie an entry to a payment template or a goal, which a repeated purchase does not touch. */
const LINK_TAGS = new Set(['recurring', 'savings']);

/**
 * Whether the same purchase can be recorded again as it is. A bill is paid from
 * its template and a contribution belongs to its goal: a plain copy of either
 * would move money without them. Nothing is recorded in a removed category.
 */
export function canRepeatExpense(expense: SerializableExpense, categories: Category[]): boolean {
  if (expense.isRecurring || expense.recurringId || expense.goalId || expense.tags.some((tag) => LINK_TAGS.has(tag))) return false;
  if (expense.pending && expense.pending !== 'waiting') return false;
  const active = new Set(categories.filter((c) => !c.archived).map((c) => c.id));
  return [expense.categoryId, ...expense.splits.map((split) => split.categoryId)].every((id) => active.has(id));
}

export function repeatedExpenseInput(expense: SerializableExpense, categories: Category[], userId: string, date: Date): AddExpenseInput {
  const { amount, currency, categoryId, paymentMethod, store, storeId, storeGroup, comment, tags, splits } = expense;
  return {
    userId, amount, currency, categoryId, paymentMethod, date,
    store, storeId, storeGroup, comment,
    tags: [...tags],
    splits: splits.map((split) => ({ ...split })),
    privacy: resolveExpensePrivacy({
      categories, categoryId, splitCategoryIds: splits.map((split) => split.categoryId), previousPrivacy: expense.privacy,
    }),
  };
}
