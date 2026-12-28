'use client';

import { useMemo } from 'react';
import { useAppSelector } from '@/store/store';
import { buildEnvelopes } from '@/features/budget/utils/envelopes';
import { reachedLimits, type ReachedLimit } from '@/features/budget/utils/limitAlerts';
import { toLocalMonthKey } from '@/shared/utils/dateKey';

/**
 * This month's limits at 85% and above. Null until the server has answered for
 * the month: what the device alone holds may promise money already spent.
 */
export function useReachedLimits(): ReachedLimit[] | null {
  const month = toLocalMonthKey(new Date());
  const ready = useAppSelector((s) => !!s.auth.user && s.budget.status === 'ready' && s.categories.status === 'ready'
    && s.expenses.completeMonths.includes(month));
  const expenses = useAppSelector((s) => s.expenses.list);
  const limits = useAppSelector((s) => s.budget.limits);
  const categories = useAppSelector((s) => s.categories.expense);
  const currency = useAppSelector((s) => s.ui.currency);
  return useMemo(
    () => (ready ? reachedLimits(buildEnvelopes(expenses, limits, categories, month, currency)) : null),
    [ready, expenses, limits, categories, month, currency],
  );
}
