'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppDispatch, useAppSelector, useAppStore } from '@/store/store';
import { fetchExpensesByIds } from '@/features/expenses/services/expensesService';
import { syncMonthExpenses } from '@/features/expenses/store/expensesSlice';
import { fetchIncomesByIds } from '@/features/income/services/incomeService';
import { syncMonthIncome } from '@/features/income/store/incomeSlice';
import type { ReadSource } from '@/shared/services/readSource';
import { isConnectionError, isOffline, NeedsConnectionError } from '@/shared/utils/connection';
import type { SerializableChatMessage } from '@/shared/types/message';
import { isCardNewer, type CardCatalog } from '../services/liveCard';

/** A weak signal comes back without an `online` event */
const ASK_AGAIN_MS = 15_000;

/**
 * What the saved cards are shown from: their entries and the categories as they
 * are now. With `load`, entries of months not opened yet are fetched, so that
 * an old card follows a renamed category too.
 */
export function useCardCatalog(messages: readonly SerializableChatMessage[], load: boolean): CardCatalog {
  const dispatch = useAppDispatch();
  const appStore = useAppStore();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const language = useAppSelector((s) => s.ui.language);
  const categories = useAppSelector((s) => s.categories);
  const expenses = useAppSelector((s) => s.expenses.list);
  const incomes = useAppSelector((s) => s.income.list);
  const entries = useMemo(
    () => new Map([...expenses, ...incomes].map((entry) => [entry.id, entry])),
    [expenses, incomes],
  );

  // An entry is asked for once, and again when its card changed on another device
  const asked = useRef(new Set<string>());
  const unanswered = useRef<string[]>([]);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!load) return;
    const askAgain = () => {
      if (unanswered.current.length === 0 || isOffline() || document.visibilityState !== 'visible') return;
      unanswered.current.forEach((key) => asked.current.delete(key));
      unanswered.current = [];
      setRetry((n) => n + 1);
    };
    const timer = setInterval(askAgain, ASK_AGAIN_MS);
    window.addEventListener('online', askAgain);
    document.addEventListener('visibilitychange', askAgain);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', askAgain);
      document.removeEventListener('visibilitychange', askAgain);
    };
  }, [load]);

  useEffect(() => {
    if (!load || !userId) return;
    const wanted = (kind: 'expenseId' | 'incomeId') => {
      const keys = new Map<string, string>();
      for (const message of messages) {
        const id = message.card?.kind === 'saved' ? (message.card.data as Record<string, unknown>)[kind] : undefined;
        if (typeof id !== 'string') continue;
        const entry = entries.get(id);
        const key = `${id}|${message.updatedAt ?? ''}`;
        if ((!entry || isCardNewer(entry, message.updatedAt)) && !asked.current.has(key)) keys.set(key, id);
      }
      return keys;
    };
    const read = async <T,>(
      keys: Map<string, string>, fetchByIds: (uid: string, ids: string[], source: ReadSource) => Promise<T[]>, add: (list: T[]) => void,
    ) => {
      if (keys.size === 0) return;
      keys.forEach((_, key) => asked.current.add(key));
      const ids = [...new Set(keys.values())];
      const from = async (source: ReadSource) => {
        const list = await fetchByIds(userId, ids, source);
        if (appStore.getState().auth.user?.id === userId && list.length > 0) add(list);
      };
      try {
        if (isOffline()) throw new NeedsConnectionError();
        await from('server');
      } catch (error) {
        // Meanwhile what this device holds; a card without its entry keeps its copy
        if (isConnectionError(error)) unanswered.current.push(...keys.keys());
        else console.error('card entries not read', error);
        await from('cache').catch(() => {});
      }
    };
    void read(wanted('expenseId'), fetchExpensesByIds,
      (list) => dispatch(syncMonthExpenses({ month: '', list, knownIds: [], partial: true })));
    void read(wanted('incomeId'), fetchIncomesByIds,
      (list) => dispatch(syncMonthIncome({ month: '', list, knownIds: [], partial: true })));
  }, [load, userId, messages, entries, retry, appStore, dispatch]);

  return useMemo(() => ({
    language, entries, expense: categories.expense, income: categories.income, expenseFolders: categories.folders.expense,
  }), [language, entries, categories]);
}
