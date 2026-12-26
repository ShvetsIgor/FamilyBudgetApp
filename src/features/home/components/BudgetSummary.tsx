'use client';

import Link from 'next/link';
import { format } from 'date-fns';
import { useT } from '@/shared/hooks/useT';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { formatAmount } from '@/shared/utils/currency';
import { cn } from '@/shared/utils/cn';
import type { Currency } from '@/shared/types';
import type { BudgetMode } from '@/features/ui/store/uiSlice';

interface BudgetSummaryProps {
  mode: BudgetMode;
  /** Today's in daily mode, the month's otherwise */
  spent: number;
  total: number;
  /** Per day until the end of the month; nothing in daily mode */
  perDay?: number;
  currency: Currency;
  now: Date;
  /** One line, while a question needs the room */
  compact: boolean;
  /** The numbers are not in yet: a confident wrong one is worse than none */
  loading: boolean;
}

export function BudgetSummary({ mode, spent, total, perDay, currency, now, compact, loading }: BudgetSummaryProps) {
  const t = useT();
  const locale = useDateFnsLocale();
  const hasBudget = total > 0;
  const over = hasBudget && spent > total;
  // «в декабре» needs the month's locative, which date-fns has no form for
  const month = t(`home.months.${now.getMonth()}`);
  const label = !hasBudget ? t('home.spentIn', { month })
    : mode === 'daily' ? t(over ? 'home.overToday' : 'home.leftToday')
    : t(over ? 'home.overIn' : 'home.leftIn', { month });
  const value = loading ? '…' : formatAmount(hasBudget ? Math.abs(total - spent) : spent, currency);
  const hint = !hasBudget ? t('home.setBudget')
    : over ? `${t('chat.today.spent')} ${formatAmount(spent, currency)} ${t('chat.today.of')} ${formatAmount(total, currency)}`
    : perDay && perDay > 0 ? `≈ ${formatAmount(perDay, currency)} ${t('chat.today.perDay')}`
    : `${t('chat.today.of')} ${formatAmount(total, currency)}`;

  return (
    <Link
      href="/budget"
      aria-label={`${label}: ${value}`}
      title={format(now, 'LLLL yyyy', { locale })}
      data-testid="home-budget"
      className={cn('mx-3 mb-1.5 mt-2 block shrink-0 rounded-2xl border border-border bg-card px-4 active:opacity-80', compact ? 'py-2' : 'py-3.5')}
    >
      <span className={cn('flex', compact ? 'items-center justify-between gap-3' : 'flex-col')}>
        <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
        <span className={cn('font-extrabold leading-tight tracking-tight tabular-nums', compact ? 'text-lg' : 'text-[34px]', over && 'text-destructive')}>
          {value}
        </span>
      </span>
      {hasBudget && !loading && (
        <span className={cn('block h-1 overflow-hidden rounded-full bg-muted', compact ? 'mt-1' : 'my-2')}>
          <span
            className={cn('block h-full rounded-full transition-[width] duration-500', over ? 'bg-destructive' : 'bg-primary')}
            style={{ width: `${Math.min(100, Math.round((spent / total) * 100))}%` }}
          />
        </span>
      )}
      {!compact && !loading && <span className="block text-[13px] text-muted-foreground">{hint}</span>}
    </Link>
  );
}
