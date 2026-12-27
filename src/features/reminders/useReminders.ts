'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { addNotification } from '@/features/notifications/store/notificationsSlice';
import { useT } from '@/shared/hooks/useT';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import { billsToRemind, reminderMessage } from './bills';
import { refreshReminders } from './pushClient';

/** Runs once for the signed-in app: the bell's own reminder, and upkeep of the device's registration. */
export function useReminders() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const t = useT();
  const uid = useAppSelector((s) => s.auth.user?.id);
  const language = useAppSelector((s) => s.ui.language);
  const { list, status } = useAppSelector((s) => s.recurring);
  const [today, setToday] = useState(() => toLocalDateKey(new Date()));
  const bellReady = useAppSelector((s) => s.notifications.storageKey === `app_notifications_${uid}`);

  useEffect(() => {
    if (uid) refreshReminders(uid, language).catch(() => {});
  }, [uid, language]);

  // An app left open for days must notice the new one
  useEffect(() => {
    const check = () => setToday(toLocalDateKey(new Date()));
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, []);

  // The bell works everywhere, also where the phone allows no notifications
  useEffect(() => {
    if (!uid || !bellReady || status !== 'ready') return;
    const key = `bills_reminded_${uid}`;
    let last: string | null = null;
    try {
      last = localStorage.getItem(key);
      if (last && last >= today) return;
      localStorage.setItem(key, today);
    } catch { return; } // it could not remember having reminded, and would repeat on every launch
    const due = billsToRemind(list.map((item) => ({
      id: item.id, name: item.name, amount: item.amount, currency: item.currency,
      frequency: item.frequency, reminderDays: item.reminderDays, isActive: item.isActive,
      dueKey: toLocalDateKey(item.nextDueDate), endKey: item.endDate && toLocalDateKey(item.endDate),
    })), today, last ?? undefined);
    if (due.length === 0) return;
    const { title, body } = reminderMessage(due, t);
    dispatch(addNotification({ kind: 'bills', title, text: body, createdAt: new Date().toISOString() }));
  }, [uid, bellReady, status, list, today, dispatch, t]);

  // A tapped notification moves the open app instead of reloading it: a reload would lose what is being typed
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const open = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string } | null;
      if (data?.type === 'open-reminder' && data.url?.startsWith('/recurring')) router.push(data.url);
    };
    navigator.serviceWorker.addEventListener('message', open);
    return () => navigator.serviceWorker.removeEventListener('message', open);
  }, [router]);
}
