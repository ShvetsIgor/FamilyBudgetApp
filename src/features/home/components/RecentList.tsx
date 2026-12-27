'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { StickerIcon } from '@/features/categories/components/CategoryIcon';
import { getExpenseListMeta } from '@/features/expenses/utils/expensePresentation';
import { useAppSelector } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { formatAmount } from '@/shared/utils/currency';
import { formatCurrencyTotals } from '@/shared/utils/currencyTotals';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import { PendingMark } from '@/features/outbox/PendingMark';
import type { RecentDay, RecentEntry } from '../recentDays';

export function RecentList({ days, now }: { days: RecentDay[]; now: Date }) {
  const t = useT();
  const locale = useDateFnsLocale();
  const { expense: expenseCats, income: incomeCats, folders } = useAppSelector((s) => s.categories);
  const language = useAppSelector((s) => s.ui.language);
  const currency = useAppSelector((s) => s.ui.currency);
  const incomeById = useMemo(() => new Map(incomeCats.map((category) => [category.id, category])), [incomeCats]);

  const today = toLocalDateKey(now);
  const yesterday = toLocalDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12));
  const dayLabel = (day: string) => day === today ? t('common.today')
    : day === yesterday ? t('common.yesterday')
    : format(parseISO(day), 'd MMMM', { locale });

  function describe(item: RecentEntry) {
    if (item.kind === 'income') {
      const category = incomeById.get(item.entry.categoryId);
      const name = category ? t.cat(category.name) : t('quickadd.tabIncome');
      return { title: item.entry.comment || name, sub: item.entry.comment ? `${t('quickadd.tabIncome')} · ${name}` : t('quickadd.tabIncome'), icon: category?.icon ?? 'cash', color: category?.color ?? '#10b981' };
    }
    const meta = getExpenseListMeta(item.entry, expenseCats, folders.expense, language);
    const name = meta ? t.cat(meta.labelSource) : t('quickadd.tabExpense');
    const title = item.entry.store || item.entry.comment;
    return { title: title || name, sub: title ? name : '', icon: meta?.icon ?? 'box', color: meta?.color ?? '#94A3B8' };
  }

  return (
    <div data-testid="home-recent">
      {days.map(({ day, entries, spent }) => (
        <section key={day} aria-label={dayLabel(day)}>
          <div className="flex justify-between px-4 pb-1.5 pt-3 text-[13px] font-medium text-muted-foreground">
            <h2>{dayLabel(day)}</h2>
            {spent.length > 0 && <span className="tabular-nums">{formatCurrencyTotals(spent, { fallback: currency })}</span>}
          </div>
          <ul className="divide-y divide-border border-y border-border bg-card">
            {entries.map((item) => {
              const { title, sub, icon, color } = describe(item);
              const income = item.kind === 'income';
              return (
                <li key={item.entry.id}>
                  <Link href={`/${income ? 'income' : 'expenses'}/${item.entry.id}`}
                    className="flex min-h-14 items-center gap-3 px-4 py-2 active:bg-muted/60">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: `${color}1F` }}>
                      <StickerIcon icon={icon} color={color} className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{title}</span>
                      {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
                      <PendingMark state={item.entry.pending} />
                    </span>
                    <span className={`shrink-0 text-[15px] font-bold tabular-nums ${income ? 'text-emerald-700 dark:text-emerald-400' : ''}`}>
                      {income ? '+' : ''}{formatAmount(item.entry.amount, item.entry.currency)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <Link href="/expenses" className="flex min-h-12 items-center gap-0.5 px-4 text-sm font-semibold text-primary active:opacity-60">
        {t('home.allTransactions')}<ChevronRight size={16} />
      </Link>
    </div>
  );
}
