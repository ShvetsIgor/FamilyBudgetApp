'use client';

import Link from 'next/link';
import { Search } from 'lucide-react';
import { useAppSelector } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import { formatCurrencyTotals, groupByCurrency } from '@/shared/utils/currencyTotals';
import type { Currency } from '@/shared/types';

type Money = { amount: number; currency: Currency };

/** Stands in for the month's header: how much was found over all months, and whether that is everything. */
export function SearchSummary({ kind, found, other, loading, failed, onRetry }: {
  kind: 'expense' | 'income';
  found: Money[];
  /** How many the same words find in the other list */
  other: number;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  const t = useT();
  const currency = useAppSelector((s) => s.ui.currency);
  const income = kind === 'income';
  const totals = groupByCurrency(found);

  return (
    <div data-testid="search-summary">
      <div className="bg-card px-4 pt-4 pb-4 lg:px-0 lg:pt-0" style={{ borderBottom: '2px solid hsl(var(--foreground))' }}>
        <p role="status" className="text-[13px] font-semibold text-muted-foreground">
          {t('search.found', { n: found.length })}
          {loading && <> · {t('search.loading')}</>}
        </p>
        {found.length > 0 && (
          <p className="mt-1 text-[26px] leading-tight font-black tracking-tight" style={income ? { color: '#18A957' } : undefined}>
            {formatCurrencyTotals(totals, { sign: income ? '+' : '-', fallback: currency })}
          </p>
        )}
        {other > 0 && (
          <Link href={income ? '/expenses' : '/income'} className="mt-1 inline-flex min-h-11 items-center text-sm font-bold text-primary">
            {t(income ? 'search.inExpenses' : 'search.inIncome', { n: other })} →
          </Link>
        )}
        {failed && (
          <div role="alert" className="mt-2 flex items-center justify-between gap-3 text-sm">
            <p>{t('search.partial')}</p>
            <button onClick={onRetry} className="min-h-11 shrink-0 rounded-full bg-primary px-4 font-bold text-primary-foreground">
              {t('common.retry')}
            </button>
          </div>
        )}
      </div>
      {found.length === 0 && (loading ? (
        <div className="flex justify-center py-16">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
        </div>
      ) : (
        <div className="flex flex-col items-center px-8 py-12 text-center">
          <Search className="mb-3 h-9 w-9 text-muted-foreground" strokeWidth={1.6} />
          <p className="font-medium">{t(income ? 'search.noIncome' : 'search.noExpenses')}</p>
          {other === 0 && <p className="mt-1 text-sm text-muted-foreground">{t('search.hint')}</p>}
        </div>
      ))}
    </div>
  );
}
