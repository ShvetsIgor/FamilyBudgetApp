import {
  addExpense, deleteExpense, restoreExpense, updateExpense, validateExpenseInput,
  type AddExpenseInput, type ExpenseDeletion, type UpdateExpenseInput,
} from '@/features/expenses/services/expensesService';
import {
  addIncome, deleteIncome, updateIncome, type AddIncomeInput, type UpdateIncomeInput,
} from '@/features/income/services/incomeService';
import { nextIncomeDueDate, type AddRecurringIncomeInput } from '@/features/income/services/recurringIncomeService';
import type { SerializableExpense, SerializableIncome, SerializableRecurringPayment } from '@/shared/types';
import { noteSpending } from '@/features/budget/recentSpending';
import { isConnectionError, isOffline, NeedsConnectionError, withLimit } from '@/shared/utils/connection';
import { noteFirestoreDown } from '@/shared/utils/firestoreHealth';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import { deleteLinkedMessages, editLinkedCards } from './linkedMessages';
import {
  dropItem, getItem, isBeingSaved, pendingExpense, pendingIncome, putItem, whileSaving, type ExpenseItem, type IncomeItem, type OutboxItem,
} from './outboxStorage';

/**
 * Saving, changing and deleting an entry the way every screen does it: the
 * server when it answers, this device when it does not. A financial write is a
 * transaction and needs the server, so an entry made without a connection
 * waits in the outbox (`outboxStorage`) and is sent by `flushOutbox`.
 */

/** Longer than a slow phone network needs, shorter than anyone waits in front of a closed shop door. */
export const SAVE_LIMIT_MS = 8_000;

export function newOperationId(): string {
  return `form-${crypto.randomUUID()}`;
}

/** The write itself. The operation id makes repeating it safe: it finds what the first attempt booked. */
export async function sendItem(item: OutboxItem): Promise<SerializableExpense | SerializableIncome> {
  const date = new Date(item.input.date);
  return item.kind === 'expense'
    ? addExpense({ ...item.input, date, operationId: item.id })
    : addIncome({ ...item.input, date, operationId: item.id }, item.repeat);
}

async function sendOrQueue(item: OutboxItem): Promise<OutboxItem | SerializableExpense | SerializableIncome> {
  // The same question answered again while its entry still waits
  const waiting = getItem(item.userId, item.id);
  if (waiting && !waiting.deleted && !isBeingSaved(item.id)) return waiting;
  if (isOffline()) {
    const queued = { ...item, tried: false };
    putItem(queued);
    return queued;
  }
  const queued = { ...item, tried: true }; // the commit may land even when no answer comes
  // Another tab shows the copy as waiting, and it may be corrected or deleted there meanwhile
  const untouched = () => getItem(item.userId, item.id)?.rev === queued.rev;
  let kept = false;
  const saved = await whileSaving(item.id, async () => {
    // Kept here before the server is asked: a phone may close the app at any
    // moment, and the entry would be in neither place. A deletion that still
    // has to reach the server stays as it is.
    kept = !waiting?.deleted && quietly(() => putItem(queued));
    try {
      const entry = await withLimit(sendItem(item), SAVE_LIMIT_MS);
      if (kept && untouched()) quietly(() => dropItem(item.userId, item.id));
      return entry;
    } catch (error) {
      if (isConnectionError(error) || noteFirestoreDown(error)) return null;
      if (kept && untouched()) quietly(() => dropItem(item.userId, item.id));
      throw error;
    }
  });
  if (saved) return saved;
  if (!kept || !getItem(item.userId, item.id) || untouched()) putItem(queued);
  return queued;
}

/** A device that stores nothing can still save to the server. */
function quietly(work: () => void): boolean {
  try { work(); return true; } catch { return false; }
}

const newItem = (userId: string, operationId?: string) => {
  const now = new Date().toISOString();
  return { id: operationId ?? newOperationId(), userId, queuedAt: now, updatedAt: now, rev: 0 };
};

const isItem = (value: OutboxItem | SerializableExpense | SerializableIncome): value is OutboxItem => 'input' in value;

/** Records an expense. `pending` on the result says it is only on this device so far. */
export async function saveExpense({ operationId, date, ...input }: AddExpenseInput): Promise<SerializableExpense> {
  validateExpenseInput({ ...input, date });
  const result = await sendOrQueue({
    ...newItem(input.userId, operationId), kind: 'expense', input: { ...input, date: date.toISOString() },
  });
  const expense = isItem(result) ? pendingExpense(result as ExpenseItem) : result as SerializableExpense;
  noteSpending(expense);
  return expense;
}

/** Records an income, with its monthly template when it repeats. */
export async function saveIncome({ operationId, date, ...input }: AddIncomeInput, repeat?: AddRecurringIncomeInput): Promise<SerializableIncome> {
  const result = await sendOrQueue({
    ...newItem(input.userId, operationId), kind: 'income', input: { ...input, date: date.toISOString() }, ...(repeat ? { repeat } : {}),
  });
  return isItem(result) ? pendingIncome(result as IncomeItem) : result as SerializableIncome;
}

function pendingItem<K extends OutboxItem['kind']>(userId: string, id: string, kind: K): Extract<OutboxItem, { kind: K }> | null {
  const item = getItem(userId, id);
  return item && item.kind === kind && !item.deleted ? item as Extract<OutboxItem, { kind: K }> : null;
}

/** What an edit does to every waiting item: a new revision, and a refusal is worth another try. */
const touched = (item: OutboxItem) => ({
  rev: item.rev + 1, updatedAt: new Date().toISOString(), edited: item.edited || item.tried, refused: undefined,
});

/** Saved entries change on the server only: both versions may exist, and this device cannot know which is newer. */
async function onServer<T>(work: () => Promise<T>): Promise<T> {
  if (isOffline()) throw new NeedsConnectionError();
  try {
    return await work();
  } catch (error) {
    noteFirestoreDown(error);
    throw error;
  }
}

export async function changeExpense(input: UpdateExpenseInput): Promise<SerializableExpense> {
  const item = pendingItem(input.userId, input.id, 'expense');
  if (!item) {
    const updated = await onServer(() => updateExpense(input));
    noteSpending(updated, input.previousExpense);
    return updated;
  }
  validateExpenseInput(input);
  const before = pendingExpense(item);
  const { id: _id, previousExpense: _previous, cardDisplay, operationId: _operation, date, ...fields } = input;
  const next: ExpenseItem = {
    ...item, ...touched(item),
    // Shop fields are not on the edit form; a cleared note is
    input: { ...item.input, ...fields, comment: input.comment, date: date.toISOString() },
  };
  putItem(next);
  const after = pendingExpense(next);
  await editLinkedCards(input.userId, 'expense', before, after, cardDisplay);
  noteSpending(after, before);
  return after;
}

export async function changeIncome(input: UpdateIncomeInput): Promise<SerializableIncome> {
  const item = pendingItem(input.userId, input.id, 'income');
  if (!item) return onServer(() => updateIncome(input));
  const before = pendingIncome(item);
  const { id: _id, previous: _previous, cardDisplay, futureTemplateId: _template, operationId: _operation, date, ...fields } = input;
  const next: IncomeItem = {
    ...item, ...touched(item),
    input: { ...item.input, ...fields, comment: input.comment, date: date.toISOString() },
    // The template goes with its first entry, so a corrected salary is corrected for the next months too
    ...(item.repeat ? { repeat: {
      ...item.repeat, amount: input.amount, categoryId: input.categoryId,
      ...(toLocalDateKey(date) === toLocalDateKey(item.input.date) ? {} : {
        dayOfMonth: date.getDate(), nextDueDate: nextIncomeDueDate(toLocalDateKey(date), date.getDate()),
      }),
    } } : {}),
  };
  putItem(next);
  const after = pendingIncome(next);
  await editLinkedCards(input.userId, 'income', before, after, cardDisplay);
  return after;
}

async function takeBack(item: OutboxItem): Promise<void> {
  // One the server may have must be deleted there as well, once it answers. A monthly
  // income is sent and taken back too: its repeat stays on, as the question before deleting says
  if (item.tried || (item.kind === 'income' && item.repeat)) putItem({ ...item, rev: item.rev + 1, deleted: true, refused: undefined });
  else dropItem(item.userId, item.id);
  await deleteLinkedMessages(item.userId, item.kind, item.id);
}

export type EntryDeletion = ExpenseDeletion & { queued?: ExpenseItem };

export async function removeExpenseEntry(userId: string, expense: SerializableExpense): Promise<EntryDeletion> {
  const item = pendingItem(userId, expense.id, 'expense');
  if (!item) return onServer(() => deleteExpense(userId, expense));
  await takeBack(item);
  return { expense: pendingExpense(item), links: {}, recurring: null, queued: item };
}

export async function removeIncomeEntry(userId: string, income: SerializableIncome): Promise<void> {
  const item = pendingItem(userId, income.id, 'income');
  if (!item) return onServer(() => deleteIncome(userId, income));
  await takeBack(item);
}

/** «Undo» after a deletion. The entry returned is the one to show: a queued one comes back under a new id. */
export async function restoreExpenseEntry(
  userId: string, deletion: EntryDeletion,
): Promise<{ expense: SerializableExpense | null; recurring: SerializableRecurringPayment | null }> {
  if (!deletion.queued) return { expense: deletion.expense, recurring: await onServer(() => restoreExpense(userId, deletion)) };
  // The old operation may already be booked and taken back, and is spent either way
  const { input, queuedAt } = deletion.queued;
  const item: ExpenseItem = { ...newItem(userId), kind: 'expense', input, queuedAt };
  putItem(item);
  return { expense: pendingExpense(item), recurring: null };
}

/** Tries a refused entry again, as it is. */
export function retryPending(userId: string, id: string): void {
  const item = getItem(userId, id);
  if (item) putItem({ ...item, refused: undefined, rev: item.rev + 1 });
}
