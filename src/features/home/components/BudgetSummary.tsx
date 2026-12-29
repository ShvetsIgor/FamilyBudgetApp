'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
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
  const over = hasBudget && spent - total >= 0.005; // a sum of fractions may miss an exact match by a hair
  // «в декабре» needs the month's locative, which date-fns has no form for
  const month = t(`home.months.${now.getMonth()}`);
  const label = !hasBudget ? t('home.spentIn', { month })
    : mode === 'daily' ? t(over ? 'home.overToday' : 'home.leftToday')
    : t(over ? 'home.overIn' : 'home.leftIn', { month });
  const value = loading ? '…' : formatAmount(hasBudget ? Math.abs(total - spent) : spent, currency);
  const hint = !hasBudget ? null
    : over ? `${t('chat.today.spent')} ${formatAmount(spent, currency)} ${t('chat.today.of')} ${formatAmount(total, currency)}`
    : perDay && perDay > 0 ? `≈ ${formatAmount(perDay, currency)} ${t('chat.today.perDay')}`
    : `${t('chat.today.of')} ${formatAmount(total, currency)}`;

  const action = loading || hasBudget ? t('nav.budget') : t('home.setBudget');
  const amount = (
    <span className={cn('block shrink-0 font-extrabold leading-tight tracking-tight tabular-nums', compact ? 'text-lg' : 'text-[34px]', over && 'text-destructive')}>
      {value}
    </span>
  );

  return (
    <Link
      href="/budget"
      aria-label={`${label}: ${value}. ${action}`}
      title={format(now, 'LLLL yyyy', { locale })}
      data-testid="home-budget"
      className={cn('mx-3 mb-1.5 mt-2 block shrink-0 rounded-2xl border border-border bg-card px-4 active:opacity-80', compact ? 'py-2' : 'py-3.5')}
    >
      <span className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-[13px] font-medium text-muted-foreground">{label}</span>
        {compact ? amount : (
          // Says that the card opens something, and what
          <span className="flex shrink-0 items-center text-[13px] font-bold text-primary">
            {action}
            <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
          </span>
        )}
      </span>
      {!compact && amount}
      {hasBudget && !loading && (
        <span className={cn('block h-1 overflow-hidden rounded-full bg-muted', compact ? 'mt-1' : 'my-2')}>
          <span
            className={cn('block h-full rounded-full transition-[width] duration-500', over ? 'bg-destructive' : 'bg-primary')}
            style={{ width: `${Math.min(100, Math.round((spent / total) * 100))}%` }}
          />
        </span>
      )}
      {!compact && !loading && hint && <span className="block text-[13px] text-muted-foreground">{hint}</span>}
    </Link>
  );
}
