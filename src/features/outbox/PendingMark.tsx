'use client';

import { AlertTriangle, Clock } from 'lucide-react';
import { useAppSelector } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import type { PendingState } from '@/shared/types';
import { retryPending } from './entries';

/** In a list: this one is on the phone only, so far. */
export function PendingMark({ state }: { state: PendingState | undefined }) {
  const t = useT();
  if (!state) return null;
  const waiting = state === 'waiting';
  const Icon = waiting ? Clock : AlertTriangle;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${waiting ? 'text-muted-foreground' : 'text-destructive'}`}>
      <Icon size={12} className="shrink-0" />{t(waiting ? 'outbox.waiting' : 'outbox.notSent')}
    </span>
  );
}

/** On the entry's own page: what is going on and what to do about it. */
export function PendingNotice({ entry, onRetry }: { entry: { id: string; pending?: PendingState }; onRetry: () => void }) {
  const t = useT();
  const userId = useAppSelector((s) => s.auth.user?.id);
  if (!entry.pending || !userId) return null;
  const waiting = entry.pending === 'waiting';
  return (
    <div role={waiting ? 'status' : 'alert'}
      className={`rounded-2xl border p-4 text-sm ${waiting ? 'border-border bg-muted/50' : 'border-destructive/40 bg-destructive/5'}`}>
      <p>{t(waiting ? 'outbox.waitingHint' : entry.pending === 'no-category' ? 'outbox.noCategoryHint' : 'outbox.refusedHint')}</p>
      {entry.pending === 'refused' && (
        <button type="button" onClick={() => { retryPending(userId, entry.id); onRetry(); }}
          className="mt-1 min-h-11 font-bold text-primary">{t('outbox.retry')}</button>
      )}
    </div>
  );
}
