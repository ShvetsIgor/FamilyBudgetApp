'use client';

import { entryErrorKey } from '@/features/outbox/entryError';
import { useCallback } from 'react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import {
  removeRecurringItem, toggleRecurringItem, updateRecurringItem,
} from '@/features/recurring/store/recurringSlice';
import {
  advanceToNextFutureDue, completeRecurring, deleteRecurring,
  toggleRecurring, payRecurringOccurrence,
} from '@/features/recurring/services/recurringService';
import { prependExpense } from '@/features/expenses/store/expensesSlice';
import { noteSpending } from '@/features/budget/recentSpending';
import { haptic } from '@/shared/utils/haptics';
import { useT } from '@/shared/hooks/useT';
import type { SerializableRecurringPayment } from '@/shared/types';

/**
 * The write side of a recurring template — shared by the list and the detail
 * screen so a payment is booked by exactly one piece of code.
 *
 * Each action resolves to `true` when it went through, so a caller can react
 * (the detail screen navigates back after a delete). Failures are logged and
 * resolve to `false`; the caller's state is left untouched. A refused payment
 * is also explained to the user, since every pay button relies on this hook.
 */
export function useRecurringActions() {
  const dispatch = useAppDispatch();
  const user = useAppSelector((s) => s.auth.user);
  const t = useT();

  /** Books the pending occurrence as a real expense and moves the due date on. */
  const markPaid = useCallback(async (
    item: SerializableRecurringPayment,
    amountOverride?: number,
  ): Promise<boolean> => {
    if (!user) return false;
    const amount = amountOverride ?? item.amount;
    if (amount <= 0) return false;
    try {
      const result = await payRecurringOccurrence(user.id, item, amountOverride);
      if (result.expense) {
        dispatch(prependExpense(result.expense));
        noteSpending(result.expense);
      }
      dispatch(updateRecurringItem(result.recurring));
      haptic('success');
      return true;
    } catch (e) {
      console.error('markPaid error:', e);
      window.alert(e instanceof Error && e.message === 'recurring-category-required'
        ? t('recurring.payNeedsCategory') : t(entryErrorKey(e)));
      return false;
    }
  }, [user, dispatch, t]);

  /** Skip a missed occurrence without creating an expense. */
  const skip = useCallback(async (item: SerializableRecurringPayment): Promise<boolean> => {
    if (!user) return false;
    try {
      dispatch(updateRecurringItem(await advanceToNextFutureDue(user.id, item)));
      return true;
    } catch (e) {
      console.error('skip error:', e);
      return false;
    }
  }, [user, dispatch]);

  const toggle = useCallback(async (item: SerializableRecurringPayment): Promise<boolean> => {
    if (!user) return false;
    const next = !item.isActive;
    try {
      await toggleRecurring(user.id, item.id, next);
      dispatch(toggleRecurringItem({ id: item.id, isActive: next }));
      return true;
    } catch (e) {
      console.error('toggle error:', e);
      return false;
    }
  }, [user, dispatch]);

  const remove = useCallback(async (item: SerializableRecurringPayment): Promise<boolean> => {
    if (!user || !confirm(`${t('recurring.confirmDelete')} "${item.name}"?`)) return false;
    try {
      await deleteRecurring(user.id, item.id);
      dispatch(removeRecurringItem(item.id));
      return true;
    } catch (e) {
      console.error('remove error:', e);
      return false;
    }
  }, [user, dispatch, t]);

  /** «Я отменил подписку» — nothing more is due; the template stays as «Завершено». */
  const finish = useCallback(async (item: SerializableRecurringPayment): Promise<boolean> => {
    if (!user || !confirm(t('recurring.confirmFinish'))) return false;
    try {
      const { endDate } = await completeRecurring(user.id, item.id);
      dispatch(updateRecurringItem({ ...item, endDate, isActive: false }));
      return true;
    } catch (e) {
      console.error('finish error:', e);
      return false;
    }
  }, [user, dispatch, t]);

  return { markPaid, skip, toggle, remove, finish };
}
