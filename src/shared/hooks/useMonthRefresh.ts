'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useAppDispatch, useAppSelector, useAppStore } from '@/store/store';
import { fetchMonthExpenses } from '@/features/expenses/services/expensesService';
import { syncMonthExpenses } from '@/features/expenses/store/expensesSlice';
import { fetchMonthIncome } from '@/features/income/services/incomeService';
import { isIncomeBookingDue, loadCurrentMonthIncomes } from '@/features/income/services/incomeStartupService';
import { setIncomeStatus, syncMonthIncome } from '@/features/income/store/incomeSlice';
import { noteFirestoreDown } from '@/shared/utils/firestoreHealth';
import { knownIdsOf } from '@/shared/utils/syncMonth';
import { toLocalDateKey, toLocalMonthKey } from '@/shared/utils/dateKey';

/** Switching between two apps should not re-read the month every time. */
const MIN_INTERVAL_MS = 15_000;
/** The card of an entry made without a connection arrives before the entry itself: look again after these. */
const LOOK_AGAIN_MS = [10_000, 40_000];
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
  const timersRef = useRef(new Set<ReturnType<typeof setTimeout>>());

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
    const expenseIds = knownIdsOf(state.expenses.list);
    const incomeIds = knownIdsOf(state.income.list);
    await Promise.all([
      // From the server: a cached answer may lack entries, and they would vanish
      fetchMonthExpenses(userId, month, 'server')
        .then((list) => { if (current()) dispatch(syncMonthExpenses({ month, list, knownIds: expenseIds })); }),
      (newDay || isIncomeBookingDue(userId)
        // A monthly salary may be due today, or could not be booked for lack of a connection
        ? loadCurrentMonthIncomes(userId, () => { bookingFailed = true; }, true)
        : fetchMonthIncome(userId, month, 'server'))
        .then((list) => {
          if (!current()) return;
          dispatch(syncMonthIncome({ month, list, knownIds: incomeIds }));
          // Not booked for lack of a connection: the next return tries again
          if (!bookingFailed) dayRef.current = today;
        }),
    ]).catch(noteFirestoreDown); // offline: what is loaded stays, the next return tries again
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
    const ids = missing.map((message) => (message.expenseId ?? message.incomeId)!);
    ids.forEach((id) => askedRef.current.add(id));
    const look = async (pauses: number[]) => {
      await refresh();
      const state = appStore.getState();
      const here = new Set([...state.expenses.list, ...state.income.list].map((entry) => entry.id));
      if (pauses.length === 0 || ids.every((id) => here.has(id))) return;
      const timer = setTimeout(() => { timersRef.current.delete(timer); void look(pauses.slice(1)); }, pauses[0]);
      timersRef.current.add(timer);
    };
    void look(LOOK_AGAIN_MS);
  }, [messages, appStore, refresh]);

  // Another account, or signed out: nothing left to look for
  useEffect(() => {
    const timers = timersRef.current;
    return () => { timers.forEach(clearTimeout); timers.clear(); };
  }, [refresh]);
}
