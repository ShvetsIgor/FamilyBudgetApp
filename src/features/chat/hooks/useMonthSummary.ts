'use client';

import { useEffect, useRef } from 'react';
import { useAppSelector } from '@/store/store';
import { dueMonthSummary, sendMonthSummary } from '@/features/chat/bot/monthly';
import { useClock } from '@/shared/hooks/useClock';
import { isOffline } from '@/shared/utils/connection';
import { toLocalMonthKey } from '@/shared/utils/dateKey';

const RETRY_MS = 60_000;

/**
 * In the first days of a month, sums the finished one up in the bell. In the
 * shell and by the clock: an installed app is brought back rather than started,
 * and may be on any screen when the month turns.
 */
export function useMonthSummary(): void {
  const clock = useClock();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const ready = useAppSelector((s) => s.categories.status === 'ready' && s.income.status === 'ready');
  const month = userId && ready ? dueMonthSummary(userId, new Date(clock)) : null;
  // The totals come from the server, and these have not reached it yet
  const unsent = useAppSelector((s) => !!month && [...s.expenses.list, ...s.income.list]
    .some((entry) => entry.pending === 'waiting' && toLocalMonthKey(entry.date) === month));
  const triedRef = useRef(0);

  useEffect(() => {
    if (!userId || !month || unsent || isOffline()) return;
    if (clock - triedRef.current < RETRY_MS) return;
    triedRef.current = clock;
    sendMonthSummary(userId, month).catch(() => {}); // tried again in a minute
  }, [userId, month, unsent, clock]);
}
