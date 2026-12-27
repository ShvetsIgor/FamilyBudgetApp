'use client';

import { useEffect, useState } from 'react';
import { useAppSelector } from '@/store/store';
import { disableReminders, enableReminders, pushSupport, remindersOn, sendTestReminder, type PushSupport } from './pushClient';

export type ReminderNote = 'failed' | 'testSent' | 'testGone' | 'testLater' | 'testFailed';

export function usePushReminders(uid: string) {
  const language = useAppSelector((s) => s.ui.language);
  const [support, setSupport] = useState<PushSupport>(pushSupport);
  const [on, setOn] = useState(() => remindersOn(uid));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<ReminderNote | null>(null);

  // Notifications are allowed or blocked in the phone's settings, and then people come back here
  useEffect(() => {
    const check = () => { setSupport(pushSupport()); setOn(remindersOn(uid)); };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => { window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); };
  }, [uid]);

  async function run(work: () => Promise<ReminderNote | null>) {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try { setNote(await work()); } catch { setNote('failed'); } finally {
      setSupport(pushSupport());
      setOn(remindersOn(uid));
      setBusy(false);
    }
  }

  return {
    support, on, busy, note,
    enable: () => run(async () => { await enableReminders(uid, language); return null; }),
    disable: () => run(async () => { await disableReminders(uid); return null; }),
    test: () => run(async () => {
      const result = await sendTestReminder(uid);
      return result === 'sent' ? 'testSent' : result === 'gone' ? 'testGone' : result === 'later' ? 'testLater' : 'testFailed';
    }),
  };
}
