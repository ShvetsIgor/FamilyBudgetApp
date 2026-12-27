'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { useT } from '@/shared/hooks/useT';
import { usePushReminders } from './usePushReminders';

/** Offered where the payments are; gone once it is on, or once the user says no. */
export function RemindersHint({ uid }: { uid: string }) {
  const t = useT();
  const { support, on, busy, note, enable } = usePushReminders(uid);
  const key = `push_hint_${uid}`;
  const [hidden, setHidden] = useState(() => {
    try { return !!localStorage.getItem(key); } catch { return false; }
  });
  if (hidden || on || support !== 'ready') return null;

  return (
    <div className="mx-4 my-3 flex items-center gap-2 rounded-2xl border border-border bg-card py-2 pl-4 pr-2 lg:mx-0" data-testid="reminders-hint">
      <p className="min-w-0 flex-1 text-xs font-semibold leading-snug text-foreground">
        {note === 'failed' ? t('reminders.failed') : t('reminders.offer')}
      </p>
      <button type="button" onClick={enable} disabled={busy} aria-busy={busy}
        className="min-h-11 shrink-0 rounded-xl px-3 text-sm font-bold text-primary disabled:opacity-50">
        {t('reminders.turnOn')}
      </button>
      <button type="button" aria-label={t('common.close')}
        onClick={() => { try { localStorage.setItem(key, '1'); } catch { /* asks again next time */ } setHidden(true); }}
        className="flex h-11 w-9 shrink-0 items-center justify-center text-muted-foreground">
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
