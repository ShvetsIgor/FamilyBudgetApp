'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw, WifiOff } from 'lucide-react';
import { useAppSelector } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import { isFirestoreDown, onFirestoreDown } from '@/shared/utils/firestoreHealth';

const ROW = 'flex shrink-0 items-center gap-2 border-b border-border px-4 text-[13px] font-medium';

/** Says that nothing gets lost without a connection, and what still has to be done by hand. */
export function ConnectionNotice() {
  const t = useT();
  const offline = useAppSelector((s) => s.ui.isOffline);
  const waiting = useAppSelector((s) => s.expenses.list.filter((e) => e.pending === 'waiting').length
    + s.income.list.filter((i) => i.pending === 'waiting').length);
  const refused = useAppSelector((s) => s.expenses.list.filter((e) => e.pending && e.pending !== 'waiting').length
    + s.income.list.filter((i) => i.pending && i.pending !== 'waiting').length);
  const refusedPath = useAppSelector((s) => {
    const expense = s.expenses.list.find((e) => e.pending && e.pending !== 'waiting');
    if (expense) return `/expenses/${expense.id}`;
    const income = s.income.list.find((i) => i.pending && i.pending !== 'waiting');
    return income ? `/income/${income.id}` : null;
  });

  const down = useSyncExternalStore(onFirestoreDown, isFirestoreDown, () => false);

  return (
    <>
      {down && (
        <button type="button" onClick={() => window.location.reload()} className={`${ROW} min-h-11 w-full bg-destructive/10 text-left text-destructive`}>
          <AlertTriangle size={16} className="shrink-0" />
          <span className="flex-1">{t('outbox.down')}</span>
          <span className="font-bold">{t('outbox.restart')}</span>
        </button>
      )}
      {refusedPath && (
        <Link href={refusedPath} className={`${ROW} min-h-11 bg-destructive/10 text-destructive`}>
          <AlertTriangle size={16} className="shrink-0" />
          <span className="flex-1">{t('outbox.refused', { n: refused })}</span>
          <span className="font-bold">{t('outbox.open')}</span>
        </Link>
      )}
      {(offline || waiting > 0) && (
        <p role="status" data-testid="connection-notice" className={`${ROW} min-h-9 bg-muted py-1.5 text-muted-foreground`}>
          {offline ? <WifiOff size={16} className="shrink-0" /> : <RefreshCw size={15} className="shrink-0" />}
          <span>{offline
            ? waiting > 0 ? t('outbox.offlineWaiting', { n: waiting }) : t('outbox.offline')
            : t('outbox.waitingCount', { n: waiting })}</span>
        </p>
      )}
    </>
  );
}
