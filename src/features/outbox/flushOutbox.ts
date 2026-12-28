import { waitForPendingWrites } from 'firebase/firestore';
import { getDb } from '@/shared/lib/firebase';
import { deleteExpense, updateExpense } from '@/features/expenses/services/expensesService';
import { deleteIncome, updateIncome } from '@/features/income/services/incomeService';
import type { SerializableExpense, SerializableIncome } from '@/shared/types';
import { isConnectionError, isNoAnswer, withLimit } from '@/shared/utils/connection';
import { noteFirestoreDown } from '@/shared/utils/firestoreHealth';
import { sendItem } from './entries';
import { relinkMessages } from './linkedMessages';
import { dropItem, getItem, isBeingSaved, listItems, pendingExpense, pendingIncome, putItem, type OutboxItem } from './outboxStorage';

export interface OutboxView {
  /** The account may change while a request is under way */
  active(): boolean;
  /** Shows this version in the lists, in place of the one with the same id */
  show(kind: OutboxItem['kind'], entry: SerializableExpense | SerializableIncome): void;
  hide(kind: OutboxItem['kind'], id: string): void;
}

const SEND_LIMIT_MS = 20_000;
const SYNC_LIMIT_MS = 10_000;

async function applyEdit(item: OutboxItem, entry: SerializableExpense | SerializableIncome) {
  const date = new Date(item.input.date);
  // Outlives its time limit on a stalled network: by then a later edit may be on the server
  const isCurrent = () => getItem(item.userId, item.id)?.rev === item.rev;
  return item.kind === 'expense'
    ? updateExpense({ ...item.input, id: entry.id, date }, isCurrent)
    : updateIncome({
      ...item.input, id: entry.id, date, previous: entry as SerializableIncome,
      // The monthly template was booked with the first version
      ...(item.repeat ? { futureTemplateId: (entry as SerializableIncome).recurringIncomeId } : {}),
    }, isCurrent);
}

async function takeBackOnServer(item: OutboxItem, entry: SerializableExpense | SerializableIncome): Promise<void> {
  if (item.kind === 'expense') await deleteExpense(item.userId, entry as SerializableExpense);
  else await deleteIncome(item.userId, entry as SerializableIncome);
}

/** One item, until what the server holds is what the device last said. */
async function settle(id: string, userId: string, view: OutboxView, categoriesSynced: boolean): Promise<void> {
  for (;;) {
    let item = getItem(userId, id);
    if (!item || (item.refused && !item.deleted) || !view.active()) return;
    if (!item.tried) {
      // Before sending, not after: whatever interrupts it, the entry may be on the server from here on
      item = { ...item, tried: true };
      putItem(item);
    }
    let entry: SerializableExpense | SerializableIncome;
    let booked = false;
    try {
      entry = await withLimit(sendItem(item), SEND_LIMIT_MS);
      booked = true;
      if (item.deleted) await withLimit(takeBackOnServer(item, entry), SEND_LIMIT_MS);
      else if (item.edited) entry = await withLimit(applyEdit(item, entry), SEND_LIMIT_MS);
    } catch (error) {
      // Signed out meanwhile: the refusal is about the session, not about this entry
      if (!view.active() || isConnectionError(error) || noteFirestoreDown(error)) throw error;
      const message = error instanceof Error ? error.message : '';
      // A category made without a connection can still be on its way
      if (message === 'category-unavailable' && !categoriesSynced) throw error;
      // It is on the server and must still go
      if (item.deleted && booked) throw error;
      if (message === 'entry-already-deleted' || item.deleted) {
        // Booked and deleted since, or never booked at all: nothing is left to do
        dropItem(userId, id);
        if (view.active()) view.hide(item.kind, id);
        return;
      }
      console.error('outbox entry refused', error);
      const latest = getItem(userId, id);
      // Changed meanwhile: the new version deserves its own answer
      if (!latest || latest.rev !== item.rev) continue;
      const refused: OutboxItem = { ...latest, refused: message === 'category-unavailable' ? 'no-category' : 'refused' };
      putItem(refused);
      if (view.active()) view.show(refused.kind, refused.kind === 'expense' ? pendingExpense(refused) : pendingIncome(refused));
      return;
    }
    const latest = getItem(userId, id);
    // Gone meanwhile: everything was deleted, and this entry with it
    if (!latest) return;
    if (latest.rev !== item.rev) {
      putItem({ ...latest, edited: true });
      continue;
    }
    if (!item.deleted && entry.id !== id) await relinkMessages(userId, item.kind, id, entry.id);
    dropItem(userId, id);
    if (!view.active()) return;
    if (item.deleted || entry.id !== id) view.hide(item.kind, id);
    if (!item.deleted) view.show(item.kind, entry);
    return;
  }
}

let running: Promise<void> | null = null;

/** Sends what waits, oldest first. Without an answer it stops; the caller tries again later. */
export function flushOutbox(userId: string, view: OutboxView): Promise<void> {
  running ??= run(userId, view).catch(noteFirestoreDown).then(() => {}).finally(() => { running = null; });
  return running;
}

/** Nothing is being sent any more. With the outbox emptied, that is after the entry under way. */
export const outboxIdle = (): Promise<void> => running ?? Promise.resolve();

async function run(userId: string, view: OutboxView): Promise<void> {
  const due = () => listItems(userId).filter((item) => (!item.refused || item.deleted) && !isBeingSaved(item.id));
  if (due().length === 0) return;
  // Chat messages and categories written offline go first: an entry needs its category there
  const synced = await withLimit(waitForPendingWrites(getDb()), SYNC_LIMIT_MS).then(() => true, () => false);
  const send = async () => {
    for (const { id } of due()) {
      try { await settle(id, userId, view, synced); } catch (error) { if (isNoAnswer(error)) return; }
    }
  };
  // Two tabs would only repeat each other's work; the operation id keeps it harmless without locks
  if (typeof navigator !== 'undefined' && navigator.locks) {
    await navigator.locks.request(`outbox-${userId}`, { ifAvailable: true }, (lock) => lock ? send() : undefined);
  } else await send();
}
