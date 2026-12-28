/**
 * Canonical archived-category policy.
 *
 * Invariants:
 * - Active category   → available for new entries; shown in pickers, suggestions, analytics
 * - Archived category → hidden from pickers and suggestions; still resolvable by ID for
 *   historical display (old transactions retain their category reference)
 * - Resolution        → always succeeds by ID regardless of archived status; the caller
 *   decides whether to display the name or suppress the entry
 *
 * All "is this category selectable?" checks must go through isActiveCategory().
 * Direct `!c.archived` inline is acceptable in one-liner filter chains but use
 * isActiveCategory in selector and hook layer for semantic clarity.
 */

import type { Category } from '@/shared/types';

/** True when the category is available for new expense/income entries. */
export function isActiveCategory(c: Category): boolean {
  return !c.archived;
}

/**
 * The savings flow's own bucket, not a category the user chose. It carries the
 * stable id 'savings' when seeded, but `savingsExpenseService` historically
 * created it under a random id and finds it by name — both shapes count, and
 * so does one the user renamed (`role`).
 */
export function isAppManagedSavingsCategory(c: Pick<Category, 'id' | 'name' | 'type' | 'role'>): boolean {
  return c.id === 'savings' || c.role === 'savings' || (c.type === 'expense' && c.name === 'Savings');
}

/** Where contributions are booked, under whatever name it has now. */
export function findSavingsCategory(categories: readonly Category[]): Category | undefined {
  return categories.find((c) => c.type === 'expense' && !c.archived && isAppManagedSavingsCategory(c));
}

/** Without the mark a renamed bucket is lost, and the next contribution starts a second one. */
export function keepSavingsRole(previous: Category | undefined, next: Category): Category {
  return previous && isAppManagedSavingsCategory(previous) ? { ...next, role: 'savings' } : next;
}
