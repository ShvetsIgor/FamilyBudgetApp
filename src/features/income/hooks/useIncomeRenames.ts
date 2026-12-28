'use client';

import { useEffect } from 'react';
import { useAppDispatch, useAppSelector, useAppStore } from '@/store/store';
import { updateIncome } from '@/features/income/store/incomeSlice';
import { isConnectionError } from '@/shared/utils/connection';
import { followIncomeRenames } from '../services/repeatNames';

/** Booked salaries follow a renamed category: at the start (another device may have renamed it) and after a rename here. */
export function useIncomeRenames() {
  const dispatch = useAppDispatch();
  const appStore = useAppStore();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const ready = useAppSelector((s) => s.categories.status === 'ready' && s.income.status === 'ready');
  const names = useAppSelector((s) => JSON.stringify(s.categories.income.map((category) => [category.id, category.name])));

  useEffect(() => {
    if (!userId || !ready) return;
    let active = true;
    let busy = false;
    let done = false;
    const run = async () => {
      if (busy || done) return;
      busy = true;
      try {
        const changed = new Set(await followIncomeRenames(userId, appStore.getState().categories.income));
        done = true;
        // Also when a newer rename took over meanwhile: these entries did change
        if (appStore.getState().auth.user?.id !== userId) return;
        appStore.getState().income.list
          .filter((income) => changed.has(income.id))
          .forEach((income) => dispatch(updateIncome({ ...income, comment: undefined })));
      } catch (error) {
        if (active && !isConnectionError(error)) console.error('income renames failed', error);
      } finally {
        busy = false;
      }
    };
    void run();
    window.addEventListener('online', run);
    return () => { active = false; window.removeEventListener('online', run); };
  }, [userId, ready, names, appStore, dispatch]);
}
