'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { subDays } from 'date-fns';
import { CalendarClock, X } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { markRead } from '@/features/notifications/store/notificationsSlice';
import { useT } from '@/shared/hooks/useT';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import { remindersOn } from './pushClient';

/**
 * An iPhone that brings the app back by a tap on a reminder often does not say
 * that it was tapped, and the person lands wherever they were. So after coming
 * back, today's unread reminder is offered above the screen. Never opened by
 * itself: something may be half typed.
 */
export function ReminderBar() {
  const t = useT();
  const dispatch = useAppDispatch();
  const pathname = usePathname();
  const uid = useAppSelector((s) => s.auth.user?.id);
  const [returned, setReturned] = useState(false);
  const today = toLocalDateKey(new Date());
  const bills = useAppSelector((s) => s.notifications.items.find((n) =>
    n.kind === 'bills' && !n.read && toLocalDateKey(n.createdAt) === today));
  // Paid meanwhile: its date has moved on
  const stillDue = useAppSelector((s) => s.recurring.list.some((item) => item.isActive
    && toLocalDateKey(subDays(new Date(item.nextDueDate), item.reminderDays)) <= today));

  useEffect(() => {
    const onChange = () => { if (document.visibilityState === 'visible') setReturned(true); };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  const seen = !!bills && pathname.startsWith('/recurring');
  useEffect(() => {
    if (seen) dispatch(markRead(bills.id));
  }, [seen, bills, dispatch]);

  if (!returned || !bills || seen || !stillDue || !uid || !remindersOn(uid)) return null;
  const read = () => dispatch(markRead(bills.id));
  return (
    <div data-testid="reminder-bar" className="flex shrink-0 items-center border-b border-border bg-primary/10 pl-4 text-[13px] font-medium text-primary">
      <Link href="/recurring" onClick={read} className="flex min-h-11 min-w-0 flex-1 items-center gap-2">
        <CalendarClock size={16} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">{bills.title}</span>
        <span className="font-bold">{t('outbox.open')}</span>
      </Link>
      <button type="button" onClick={read} aria-label={t('common.close')} className="flex h-11 w-11 shrink-0 items-center justify-center"><X size={16} /></button>
    </div>
  );
}
