'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { format, parseISO, differenceInCalendarDays, endOfMonth } from 'date-fns';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { useAppSelector } from '@/store/store';
import { CategoryIcon } from '@/features/categories/components/CategoryIcon';
import { formatAmount } from '@/shared/utils/currency';
import { groupByCurrency } from '@/shared/utils/currencyTotals';
import { cn } from '@/shared/utils/cn';
import { useT } from '@/shared/hooks/useT';
import { StickerIcon } from '@/features/categories/components/CategoryIcon';
import { recurringTypeIcon } from '@/shared/config/domainIcons';
import { useRecurringActions } from '@/features/recurring/hooks/useRecurringActions';
import type { SerializableRecurringPayment } from '@/shared/types';

function DayPill({ days }: { days: number }) {
  const t = useT();
  if (days < 0) {
    return (
      <span className="rounded-full bg-destructive/15 text-destructive px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
        {t('recurring.overdue')}
      </span>
    );
  }
  if (days === 0) {
    return (
      <span className="rounded-full bg-destructive/15 text-destructive px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
        {t('recurring.todayBang')}
      </span>
    );
  }
  if (days <= 7) {
    return (
      <span className="rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 px-2 py-0.5 text-[10px] font-bold whitespace-nowrap">
        {t('recurring.daysShort', { days })}
      </span>
    );
  }
  return (
    <span className="rounded-full bg-muted text-muted-foreground px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap">
      {t('recurring.daysShort', { days })}
    </span>
  );
}

interface Props {
  maxItems?: number;
  compact?: boolean;
  embedded?: boolean;
  /** Several payments become one line that opens on tap, so a list below stays in reach. */
  collapsible?: boolean;
}

export function UpcomingBills({ maxItems, compact = false, embedded = false, collapsible = false }: Props) {
  const currency = useAppSelector((s) => s.ui.currency);
  const categories = useAppSelector((s) => s.categories.expense);
  const { list } = useAppSelector((s) => s.recurring);
  const t = useT();
  const dfLocale = useDateFnsLocale();
  const [payingId, setPayingId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const { markPaid } = useRecurringActions();

  const monthEnd = endOfMonth(new Date());
  const dueThisMonth = list
    .filter((r) => {
      if (!r.isActive) return false;
      const due = parseISO(r.nextDueDate);
      const days = differenceInCalendarDays(due, new Date());
      // The folded line counts everything owed, like the badge on the Recurring tab; the open list drops bills a week late
      return (collapsible || days >= -7) && due <= monthEnd;
    })
    .sort((a, b) => parseISO(a.nextDueDate).getTime() - parseISO(b.nextDueDate).getTime());
  const upcoming = dueThisMonth.slice(0, maxItems);

  if (upcoming.length === 0) return null;

  // Booking a payment goes through the shared write path, the same one the
  // list and the detail screen use — a third copy is a third thing to forget.
  async function handlePay(item: SerializableRecurringPayment, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (payingId) return;
    setPayingId(item.id);
    try {
      await markPaid(item);
    } finally {
      setPayingId(null);
    }
  }

  const rows = upcoming.map((item) => {
    const cat = categories.find((c) => c.id === item.categoryId);
    const days = differenceInCalendarDays(parseISO(item.nextDueDate), new Date());
    const isDue = days <= 0;
    return (
      <div key={item.id} className="flex items-center gap-3 px-4 py-3">
        <Link
          href={`/recurring/${item.id}`}
          className="flex min-w-0 flex-1 items-center gap-3 transition-opacity active:opacity-60"
        >
          {cat ? (
            <CategoryIcon icon={cat.icon} color={cat.color} size="sm" />
          ) : (
            <StickerIcon icon={recurringTypeIcon(item.type)} color="hsl(var(--muted-foreground))" className="h-5 w-5 shrink-0" />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold truncate">{item.name}</p>
            <p className="text-xs text-muted-foreground">
              {format(parseISO(item.nextDueDate), 'd MMMM', { locale: dfLocale })}
            </p>
          </div>
        </Link>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <span className="text-sm font-bold tabular-nums">
            {item.amount > 0 ? '-' : ''}{formatAmount(item.amount, item.currency)}
          </span>
          {isDue ? (
            <button
              onClick={(e) => handlePay(item, e)}
              disabled={payingId === item.id}
              className="rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 text-[10px] font-bold hover:bg-emerald-500/25 transition-colors disabled:opacity-50"
            >
              {payingId === item.id ? '…' : t('recurring.markPaid')}
            </button>
          ) : (
            <DayPill days={days} />
          )}
        </div>
      </div>
    );
  });

  // embedded — renders bare rows inside an existing card (no wrapper, no header)
  if (embedded) {
    return <div className="divide-y divide-border">{rows}</div>;
  }

  if (collapsible && upcoming.length > 1) {
    const toPay = upcoming.filter((item) => differenceInCalendarDays(parseISO(item.nextDueDate), new Date()) <= 0).length;
    const next = upcoming[0];
    return (
      <section className="mx-4 mb-2 overflow-hidden rounded-2xl border border-border bg-card">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left active:opacity-70"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold leading-snug">{t('recurring.upcomingBills')} · {upcoming.length}</span>
            <span className={cn('block truncate text-xs font-semibold', toPay > 0 ? 'text-destructive' : 'text-muted-foreground')}>
              {toPay > 0
                ? t('recurring.toPay', { n: toPay })
                : `${next.name} · ${format(parseISO(next.nextDueDate), 'd MMMM', { locale: dfLocale })}`}
            </span>
          </span>
          {/* One line per currency: a cut-off amount is a wrong amount */}
          <span className="shrink-0 text-right text-sm font-bold tabular-nums">
            {groupByCurrency(upcoming).map((total) => (
              <span key={total.currency} className="block whitespace-nowrap">{total.total > 0 ? '-' : ''}{formatAmount(total.total, total.currency)}</span>
            ))}
          </span>
          <ChevronDown className={cn('h-5 w-5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
        {open && <div className="divide-y divide-border border-t border-border">{rows}</div>}
      </section>
    );
  }

  // compact — standalone card with header
  if (compact) {
    return (
      <div className="w-full">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-muted-foreground">{t('recurring.upcomingBills')}</h2>
          <Link href="/recurring" className="text-xs text-primary hover:underline">{t('recurring.seeAll')}</Link>
        </div>
        <div className="rounded-2xl border border-border bg-card divide-y divide-border overflow-hidden">
          {rows}
        </div>
      </div>
    );
  }

  // non-compact — mobile expenses page style
  return (
    <div className="flex flex-col gap-1 mx-4 mb-2">
      <div className="flex items-center justify-between px-1 mb-1">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
          {t('recurring.upcomingBills')}
        </p>
        {dueThisMonth.length > upcoming.length && (
          <Link href="/recurring" className="text-xs text-primary hover:underline">{t('recurring.seeAll')}</Link>
        )}
      </div>
      <div className="rounded-2xl border border-dashed border-border bg-muted/30 divide-y divide-border overflow-hidden">
        {rows}
      </div>
    </div>
  );
}
