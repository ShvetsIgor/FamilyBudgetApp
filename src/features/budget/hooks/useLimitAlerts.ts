'use client';

import { useEffect } from 'react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { putNotification } from '@/features/notifications/store/notificationsSlice';
import { compareLimits, limitText, type LimitMarks } from '@/features/budget/utils/limitAlerts';
import { useT } from '@/shared/hooks/useT';
import { toLocalMonthKey } from '@/shared/utils/dateKey';
import { useReachedLimits } from './useReachedLimits';

/**
 * One bell item a month about the category limits that are running out, whoever
 * spent the money: this device, another one or Siri. It keeps up with the
 * spending, so it never names a sum that was corrected since.
 */
export function useLimitAlerts(): void {
  const t = useT();
  const dispatch = useAppDispatch();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const currency = useAppSelector((s) => s.ui.currency);
  const reached = useReachedLimits();

  useEffect(() => {
    if (!userId || !reached) return;
    const key = `limit_alerts_${userId}`;
    const month = toLocalMonthKey(new Date());
    let fresh: boolean;
    try {
      const told = JSON.parse(localStorage.getItem(key) ?? 'null') as LimitMarks | null;
      const next = compareLimits(told, month, reached);
      fresh = next.fresh;
      localStorage.setItem(key, JSON.stringify(next.marks));
    } catch { return; } // nothing can be remembered, and telling it on every start is worse than not at all
    dispatch(putNotification({
      id: `limits_${month}`,
      kind: 'limit',
      title: t('notifications.limitTitle'),
      text: reached.map((limit) => limitText(t, limit, currency)).join('\n'),
      createdAt: new Date().toISOString(),
      fresh,
    }));
  }, [userId, reached, currency, t, dispatch]);
}
