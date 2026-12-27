'use client';

import { BellRing } from 'lucide-react';
import { useT } from '@/shared/hooks/useT';
import { usePushReminders } from './usePushReminders';

/** Settings: payment reminders that arrive while the app is closed. */
export function RemindersCard({ uid }: { uid: string }) {
  const t = useT();
  const { support, on, busy, note, enable, disable, test } = usePushReminders(uid);
  if (support === 'unavailable') return null;

  const hint = support === 'install' ? t('reminders.install')
    : support === 'unsupported' ? t('reminders.unsupported')
      : support === 'denied' ? t('reminders.denied')
        : on ? t('reminders.onHint') : t('reminders.offHint');
  const noteText = note === 'failed' ? t('reminders.failed') : note === 'testSent' ? t('reminders.testSent')
    : note === 'testGone' ? t('reminders.testGone') : note === 'testLater' ? t('reminders.testLater')
      : note === 'testFailed' ? t('reminders.testFailed') : null;

  return (
    <div className="fb-card flex flex-col gap-3 p-4" data-testid="reminders-card">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px]" style={{ background: '#C97B8422' }}>
          <BellRing className="h-[18px] w-[18px]" style={{ color: '#C97B84' }} strokeWidth={2} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-foreground">{t('reminders.title')}</p>
          <p className="mt-0.5 text-xs font-semibold leading-snug text-muted-foreground">{hint}</p>
        </div>
        {support === 'ready' && (
          <button
            type="button" role="switch" aria-checked={on} aria-label={t('reminders.title')} aria-busy={busy} disabled={busy}
            onClick={on ? disable : enable}
            className="flex min-h-11 shrink-0 items-center disabled:opacity-50"
          >
            <span className="relative h-[28px] w-[50px] rounded-full border border-border transition-colors"
              style={{ background: on ? 'hsl(var(--primary))' : 'hsl(var(--muted))' }}>
              <span className="absolute top-[3px] h-5 w-5 rounded-full bg-card transition-all duration-200"
                style={{ left: on ? '25px' : '3px', boxShadow: 'var(--shadow-sm)' }} />
            </span>
          </button>
        )}
      </div>
      {support === 'ready' && on && (
        <button type="button" onClick={test} disabled={busy}
          className="min-h-11 rounded-xl border border-border text-sm font-semibold text-foreground disabled:opacity-50">
          {t('reminders.test')}
        </button>
      )}
      {noteText && <p role="status" className="text-xs font-semibold text-muted-foreground">{noteText}</p>}
    </div>
  );
}
