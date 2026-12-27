'use client';

import { useT } from '@/shared/hooks/useT';

/** An unread month must not look like a month without entries, nor a part of one like all of it. */
export function MonthLoadFailed({ partial, onRetry }: { partial: boolean; onRetry: () => void }) {
  const t = useT();
  return (
    <div role="alert" className={`flex flex-col items-center gap-3 px-8 text-center ${partial ? 'py-5' : 'py-16'}`}>
      <p className="font-medium">{t(partial ? 'common.monthPartial' : 'home.loadFailed')}</p>
      <button onClick={onRetry} className="min-h-11 rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground">
        {t('common.retry')}
      </button>
    </div>
  );
}
