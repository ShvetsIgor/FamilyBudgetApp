'use client';

import { useCallback, useEffect } from 'react';
import { useAppDispatch, useAppSelector, useAppStore } from '@/store/store';
import { fetchExpenseById } from '@/features/expenses/services/expensesService';
import { prependExpense, removeExpense } from '@/features/expenses/store/expensesSlice';
import { fetchIncomeById } from '@/features/income/services/incomeService';
import { prependIncome, removeIncome } from '@/features/income/store/incomeSlice';
import { setOffline } from '@/features/ui/store/uiSlice';
import type { SerializableExpense, SerializableIncome } from '@/shared/types';
import { isOffline } from '@/shared/utils/connection';
import { flushOutbox, type OutboxView } from './flushOutbox';
import { getItem, isBeingSaved, itemIdOfKey, listItems, OUTBOX_EVENT, pendingExpense, pendingIncome } from './outboxStorage';

/** `online` often comes a moment before the network really works, and a weak signal sends no event at all. */
const RETRY_MS = 15_000;

/**
 * Puts the entries waiting on this device into the lists and sends them as soon
 * as the server answers: when the connection or the app returns, right after a
 * change, and every few seconds while something waits.
 */
export function useOutbox() {
  const dispatch = useAppDispatch();
  const appStore = useAppStore();
  const userId = useAppSelector((s) => s.auth.user?.id);

  const view = useCallback((): OutboxView => ({
    active: () => appStore.getState().auth.user?.id === userId,
    show: (kind, entry) => {
      dispatch(kind === 'expense' ? prependExpense(entry as SerializableExpense) : prependIncome(entry as SerializableIncome));
    },
    hide: (kind, id) => { dispatch(kind === 'expense' ? removeExpense(id) : removeIncome(id)); },
  }), [appStore, dispatch, userId]);

  useEffect(() => {
    const report = () => { dispatch(setOffline(isOffline())); };
    report();
    window.addEventListener('online', report);
    window.addEventListener('offline', report);
    return () => {
      window.removeEventListener('online', report);
      window.removeEventListener('offline', report);
    };
  }, [dispatch]);

  useEffect(() => {
    if (!userId) return;
    const lists = view();
    // Asks the phone not to clear this app's storage when it runs short: unsent entries exist only here
    navigator.storage?.persist?.().catch(() => {});
    for (const item of listItems(userId)) {
      if (isBeingSaved(item.id)) continue;
      if (item.deleted) lists.hide(item.kind, item.id);
      else lists.show(item.kind, item.kind === 'expense' ? pendingExpense(item) : pendingIncome(item));
    }

    const flush = () => { if (listItems(userId).length > 0) void flushOutbox(userId, lists); };
    const send = () => { if (!isOffline()) flush(); };
    // Whatever the browser says about the network: some report «offline» for good
    const onReturn = () => { if (document.visibilityState === 'visible') flush(); };
    // Another tab added, sent or deleted one
    const onStorage = (event: StorageEvent) => {
      const id = itemIdOfKey(userId, event.key);
      if (!id) return;
      const item = getItem(userId, id);
      if (item) {
        if (item.deleted) lists.hide(item.kind, id);
        else lists.show(item.kind, item.kind === 'expense' ? pendingExpense(item) : pendingIncome(item));
        return;
      }
      const { expenses, income } = appStore.getState();
      const known = (entry: { id: string; pending?: string }) => entry.id === id && entry.pending;
      const kind = expenses.list.some(known) ? 'expense' : income.list.some(known) ? 'income' : null;
      if (!kind) return;
      const read: Promise<SerializableExpense | SerializableIncome | null> = kind === 'expense'
        ? fetchExpenseById(userId, id).catch((error: Error) => { if (error.message === 'expense-not-found') return null; throw error; })
        : fetchIncomeById(userId, id);
      read.then((entry) => {
        if (!lists.active()) return;
        if (entry) lists.show(kind, entry);
        else lists.hide(kind, id);
      }).catch(() => {}); // no answer proves nothing; the next read of the month settles it
    };
    send();
    const timer = setInterval(onReturn, RETRY_MS);
    window.addEventListener('online', send);
    window.addEventListener('pageshow', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener(OUTBOX_EVENT, send);
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', send);
      window.removeEventListener('pageshow', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener(OUTBOX_EVENT, send);
      window.removeEventListener('storage', onStorage);
    };
  }, [userId, view, appStore]);
}
