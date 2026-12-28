'use client';

import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Gauge, X } from 'lucide-react';
import { useAppSelector } from '@/store/store';
import { useReachedLimits } from '@/features/budget/hooks/useReachedLimits';
import { limitText } from '@/features/budget/utils/limitAlerts';
import { forgetSpending, noSpending, onSpending, recentSpending } from '@/features/budget/recentSpending';
import { toLocalMonthKey } from '@/shared/utils/dateKey';
import { useT } from '@/shared/hooks/useT';
import { cn } from '@/shared/utils/cn';

const MAX_LINES = 3;

/** Right after a purchase: what is left of its category's limit, once most of it is gone. */
export function LimitNotice({ className }: { className?: string }) {
  const t = useT();
  const currency = useAppSelector((s) => s.ui.currency);
  const expenses = useAppSelector((s) => s.expenses.list);
  const recent = useSyncExternalStore(onSpending, recentSpending, noSpending);
  const reached = useReachedLimits();
  if (recent.length === 0 || !reached?.length) return null;

  // Read from the list, so an entry taken back takes its warning with it
  // And only what the limit counts: this month, in the account's currency
  const month = toLocalMonthKey(new Date());
  const counted = new Set(expenses.filter((e) => e.currency === currency && toLocalMonthKey(e.date) === month).map((e) => e.id));
  const touched = new Set(recent.filter(({ id }) => counted.has(id)).flatMap(({ categoryIds }) => categoryIds));
  const limits = reached.filter(({ catId }) => touched.has(catId)).slice(0, MAX_LINES);
  if (limits.length === 0) return null;
  const over = limits.some(({ level }) => level === 100);

  return (
    <div role="status" data-testid="limit-notice"
      className={cn('flex shrink-0 items-start pl-4 text-[13px] font-medium', over ? 'bg-destructive/10 text-destructive' : 'bg-primary/10 text-primary', className)}>
      <Link href="/budget" onClick={forgetSpending} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2">
        <Gauge size={16} className="shrink-0" />
        <span className="min-w-0 flex-1">
          {limits.map((limit) => <span key={limit.catId} className="block">{limitText(t, limit, currency)}</span>)}
        </span>
      </Link>
      <button type="button" onClick={forgetSpending} aria-label={t('common.close')} className="flex h-11 w-11 shrink-0 items-center justify-center"><X size={16} /></button>
    </div>
  );
}
