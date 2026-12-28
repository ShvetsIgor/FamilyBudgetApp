import type { AddExpenseInput } from '@/features/expenses/services/expensesService';
import type { AddIncomeInput } from '@/features/income/services/incomeService';
import type { AddRecurringIncomeInput } from '@/features/income/services/recurringIncomeService';
import type { PendingState, SerializableExpense, SerializableIncome } from '@/shared/types';

interface ItemBase {
  /** The operation id, and the id of the entry it becomes: links made now stay valid after sending */
  id: string;
  userId: string;
  queuedAt: string;
  /** Grows with every change, so a change made while the item was on its way is noticed */
  rev: number;
  updatedAt: string;
  /** Some attempt may have reached the server without us hearing back */
  tried?: boolean;
  /** Changed after such an attempt could have booked the first version */
  edited?: boolean;
  /** Deleted by the user after such an attempt: must be taken back on the server */
  deleted?: boolean;
  refused?: Exclude<PendingState, 'waiting'>;
}

export type OutboxItem =
  | ItemBase & { kind: 'expense'; input: Omit<AddExpenseInput, 'date' | 'operationId'> & { date: string } }
  | ItemBase & { kind: 'income'; input: Omit<AddIncomeInput, 'date' | 'operationId'> & { date: string }; repeat?: AddRecurringIncomeInput };

export type ExpenseItem = Extract<OutboxItem, { kind: 'expense' }>;
export type IncomeItem = Extract<OutboxItem, { kind: 'income' }>;

/** One key per entry: two tabs writing at once cannot lose each other's. Carries the uid, so deleting the account clears it. */
const prefix = (userId: string) => `outbox_${userId}_`;
export const OUTBOX_EVENT = 'outbox-change';

const announce = () => window.dispatchEvent(new Event(OUTBOX_EVENT));

/** Throws when the device refuses to store it: then nothing may be called saved. */
export function putItem(item: OutboxItem): void {
  localStorage.setItem(prefix(item.userId) + item.id, JSON.stringify(item));
  announce();
}

export function getItem(userId: string, id: string): OutboxItem | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(prefix(userId) + id);
    return raw ? JSON.parse(raw) as OutboxItem : null;
  } catch { return null; }
}

export function dropItem(userId: string, id: string): void {
  localStorage.removeItem(prefix(userId) + id);
  announce();
}

/** The id in a storage key of this user's outbox, or null. */
export function itemIdOfKey(userId: string, key: string | null): string | null {
  return key?.startsWith(prefix(userId)) ? key.slice(prefix(userId).length) : null;
}

/** Oldest first: they are sent in the order they were made. */
export function listItems(userId: string): OutboxItem[] {
  if (typeof localStorage === 'undefined') return [];
  const items: OutboxItem[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const id = itemIdOfKey(userId, localStorage.key(i));
    const item = id && getItem(userId, id);
    if (item) items.push(item);
  }
  return items.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
}

/** Being saved by a form right now: a copy lies here in case the app is closed, but nobody else may send it. */
const saving = new Set<string>();
export const isBeingSaved = (id: string): boolean => saving.has(id);

export async function whileSaving<T>(id: string, work: () => Promise<T>): Promise<T> {
  saving.add(id);
  try { return await work(); } finally { saving.delete(id); }
}

export function clearOutbox(userId: string): void {
  for (const item of listItems(userId)) localStorage.removeItem(prefix(userId) + item.id);
  announce();
}

export function pendingExpense(item: ExpenseItem): SerializableExpense {
  return {
    ...item.input, id: item.id, isRecurring: false,
    createdAt: item.queuedAt, updatedAt: item.updatedAt, pending: item.refused ?? 'waiting',
  };
}

export function pendingIncome(item: IncomeItem): SerializableIncome {
  return {
    ...item.input, id: item.id, tags: item.input.tags ?? [],
    createdAt: item.queuedAt, updatedAt: item.updatedAt, pending: item.refused ?? 'waiting',
  };
}
