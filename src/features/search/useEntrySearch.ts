'use client';

import { useCallback, useDeferredValue, useEffect, useMemo } from 'react';
import { useAppDispatch, useAppSelector, useAppStore } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import { findEntries, indexExpenses, indexIncomes, isSearchable, type SearchCatalog } from './entrySearch';
import { loadHistory } from './loadHistory';

/** The user's own expenses and incomes of every month that match the query. */
export function useEntrySearch(query: string, enabled = true) {
  const dispatch = useAppDispatch();
  const appStore = useAppStore();
  const t = useT();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const language = useAppSelector((s) => s.ui.language);
  const categories = useAppSelector((s) => s.categories);
  const expenses = useAppSelector((s) => s.expenses.list);
  const incomes = useAppSelector((s) => s.income.list);
  const history = useAppSelector((s) => s.search.history);
  const active = enabled && isSearchable(query);
  const deferred = useDeferredValue(query);

  const load = useCallback(() => { void loadHistory(dispatch, appStore.getState); }, [dispatch, appStore]);

  useEffect(() => {
    if (!active || !userId) return;
    load();
    window.addEventListener('online', load);
    return () => window.removeEventListener('online', load);
  }, [active, userId, load]);

  const catalog = useMemo<SearchCatalog>(() => ({
    expense: categories.expense, income: categories.income,
    expenseFolders: categories.folders.expense, incomeFolders: categories.folders.income,
    language, t,
  }), [categories.expense, categories.income, categories.folders.expense, categories.folders.income, language, t]);
  const expenseIndex = useMemo(() => (active ? indexExpenses(expenses, catalog) : []), [active, expenses, catalog]);
  const incomeIndex = useMemo(() => (active ? indexIncomes(incomes, catalog) : []), [active, incomes, catalog]);
  const foundExpenses = useMemo(() => findEntries(expenseIndex, deferred), [expenseIndex, deferred]);
  const foundIncomes = useMemo(() => findEntries(incomeIndex, deferred), [incomeIndex, deferred]);

  return {
    active,
    expenses: foundExpenses,
    incomes: foundIncomes,
    /** Older months are still on their way: finding nothing means nothing yet */
    loading: active && (history === 'loading' || history === 'idle'),
    /** Only what this device holds was searched */
    failed: active && history === 'failed',
    retry: load,
  };
}
