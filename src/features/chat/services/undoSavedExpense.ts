import { fetchExpenseById } from '@/features/expenses/services/expensesService';
import { removeExpenseEntry } from '@/features/outbox/entries';
import type { SerializableExpense, SerializableRecurringPayment } from '@/shared/types';
import { deleteMessage } from './messagesService';

interface UndoInput {
  userId: string;
  expenseId: string;
  /** The entry when its month is loaded. Any other month is read here. */
  loaded?: SerializableExpense;
  messageIds: string[];
}

const running = new Map<string, Promise<SerializableRecurringPayment | null>>();

/**
 * «Undo» under a saved chat card. The expense goes first and the messages
 * after it: a card that disappears must mean the money is gone too. Throws
 * when the expense could not be deleted — the caller then keeps the card.
 */
export function undoSavedExpense(input: UndoInput): Promise<SerializableRecurringPayment | null> {
  // The card stays until the deletion commits, so a second tap joins the first
  const pending = running.get(input.expenseId);
  if (pending) return pending;
  const undo = runUndo(input).finally(() => running.delete(input.expenseId));
  running.set(input.expenseId, undo);
  return undo;
}

async function runUndo({ userId, expenseId, loaded, messageIds }: UndoInput) {
  const expense = loaded ?? await fetchExpenseById(userId, expenseId).catch((error: unknown) => {
    // Deleted elsewhere already: only the card is left to clear
    if (error instanceof Error && error.message === 'expense-not-found') return null;
    throw error;
  });
  const deletion = expense ? await removeExpenseEntry(userId, expense) : null;
  // The money is settled by now; a leftover message must not read as a failed undo
  await Promise.all(messageIds.map((id) => deleteMessage(userId, id).catch(() => {})));
  return deletion?.recurring ?? null;
}
