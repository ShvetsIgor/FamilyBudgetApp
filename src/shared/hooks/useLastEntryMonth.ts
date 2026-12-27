'use client';

import { useEffect, useState } from 'react';
import { toLocalMonthKey } from '@/shared/utils/dateKey';

/**
 * The month of the latest entry dated ahead of the current month, or null.
 * Without it an entry for 5 January saved in December could not be opened
 * from any list until January begins.
 */
export function useLastEntryMonth(
  userId: string | undefined,
  currentMonth: string,
  loaded: readonly { date: string }[],
  fetchLater: (userId: string, currentMonth: string) => Promise<string | null>,
): string | null {
  const [found, setFound] = useState<{ key: string; month: string | null } | null>(null);
  const key = `${userId}|${currentMonth}`;
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchLater(userId, currentMonth)
      .then((month) => { if (!cancelled) setFound({ key, month }); })
      .catch(() => {}); // the bar simply ends with the current month
    return () => { cancelled = true; };
  }, [userId, currentMonth, key, fetchLater]);

  const stored = found?.key === key ? found.month : null;
  return loaded.reduce<string | null>((last, { date }) => {
    const month = toLocalMonthKey(date);
    return month > currentMonth && (!last || month > last) ? month : last;
  }, stored);
}
