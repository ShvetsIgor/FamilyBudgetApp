'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useAppDispatch, useAppSelector, useAppStore } from '@/store/store';
import { fetchMonthExpenses } from '@/features/expenses/services/expensesService';
import { syncMonthExpenses } from '@/features/expenses/store/expensesSlice';
import { fetchMonthIncome } from '@/features/income/services/incomeService';
import { loadCurrentMonthIncomes } from '@/features/income/services/incomeStartupService';
import { setIncomeStatus, syncMonthIncome } from '@/features/income/store/incomeSlice';
import { toLocalDateKey, toLocalMonthKey } from '@/shared/utils/dateKey';

/** Switching between two apps should not re-read the month every time. */
const MIN_INTERVAL_MS = 15_000;
/** A card older than this names an entry deleted long ago, not one still to load. */
const CARD_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * An installed app is not restarted, it is brought back: entries made by Siri
 * or on another device meanwhile must show up without a reload. Re-reads the
 * current month when the app or the connection returns, and when a saved card arrives in the
 * chat for an entry this device has not loaded.
 */
export function useMonthRefresh() {
  const dispatch = useAppDispatch();
  const appStore = useAppStore();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const messages = useAppSelector((s) => s.chat.messages);
  const lastRef = useRef(0);
  const dayRef = useRef(toLocalDateKey(new Date()));
  const askedRef = useRef(new Set<string>());

  const refresh = useCallback(async () => {
    if (!userId) return;
    const state = appStore.getState();
    // The first load failed: let the app shell try it again
    if (state.income.status === 'error') dispatch(setIncomeStatus('idle'));
    // Whoever loads the month first is already on it
    if (state.income.status !== 'ready') return;
    lastRef.current = Date.now();
    const now = new Date();
    const month = toLocalMonthKey(now);
    const today = toLocalDateKey(now);
    const newDay = dayRef.current !== today;
    let bookingFailed = false;
    const current = () => appStore.getState().auth.user?.id === userId;
    const expenseIds = state.expenses.list.map((entry) => entry.id);
    const incomeIds = state.income.list.map((entry) => entry.id);
    await Promise.all([
      // From the server: a cached answer may lack entries, and they would vanish
      fetchMonthExpenses(userId, month, 'server')
        .then((list) => { if (current()) dispatch(syncMonthExpenses({ month, list, knownIds: expenseIds })); }),
      (newDay
        // A monthly salary may be due today
        ? loadCurrentMonthIncomes(userId, () => { bookingFailed = true; }, true)
        : fetchMonthIncome(userId, month, 'server'))
        .then((list) => {
          if (!current()) return;
          dispatch(syncMonthIncome({ month, list, knownIds: incomeIds }));
          // Not booked for lack of a connection: the next return tries again
          if (!bookingFailed) dayRef.current = today;
        }),
    ]).catch(() => {}); // offline: what is loaded stays, the next return tries again
  }, [userId, appStore, dispatch]);

  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRef.current > MIN_INTERVAL_MS) void refresh();
    };
    const onOnline = () => void refresh();
    // Left open over midnight: a new day may bring a salary, or a new month
    let triedDay = dayRef.current;
    const timer = setInterval(() => {
      const today = toLocalDateKey(new Date());
      if (document.visibilityState !== 'visible' || today === triedDay) return;
      triedDay = today;
      if (dayRef.current !== today) void refresh();
    }, 30_000);
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('pageshow', onReturn);
    window.addEventListener('online', onOnline);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('pageshow', onReturn);
      window.removeEventListener('online', onOnline);
    };
  }, [refresh]);

  useEffect(() => {
    const { expenses, income } = appStore.getState();
    if (expenses.status !== 'ready' || income.status !== 'ready') return;
    const loaded = new Set([...expenses.list, ...income.list].map((entry) => entry.id));
    const missing = messages.filter((message) => {
      const id = message.expenseId ?? message.incomeId;
      return message.card?.kind === 'saved' && id && !loaded.has(id) && !askedRef.current.has(id)
        && Date.now() - Date.parse(message.createdAt) < CARD_MAX_AGE_MS;
    });
    if (missing.length === 0) return;
    missing.forEach((message) => askedRef.current.add((message.expenseId ?? message.incomeId)!));
    void refresh();
  }, [messages, appStore, refresh]);
}
