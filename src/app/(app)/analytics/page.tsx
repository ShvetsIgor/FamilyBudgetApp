'use client';

import { useEffect, useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { BarChart2 } from 'lucide-react';
import { useAppSelector } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import { useClock } from '@/shared/hooks/useClock';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { formatAmount } from '@/shared/utils/currency';
import { formatCurrencyTotals } from '@/shared/utils/currencyTotals';
import { aggregateTopCategories, pieSlices } from '@/features/categories/utils/statsAggregation';
import { StickerIcon } from '@/features/categories/components/CategoryIcon';
import { MAX_SHOWN, ReportCategoryList } from '@/features/analytics/components/ReportCategoryList';
import { loadReport, type ReportData } from '@/features/analytics/services/reportService';
import { daysCountedInMonth } from '@/features/analytics/utils/daysCountedInMonth';
import { REPORT_RANGES, reportMonthKeys, type ReportRange } from '@/features/analytics/utils/reportRange';

// recharts is a fifth of this route's JavaScript and the charts have nothing to
// draw until Firestore answers, so it is fetched alongside the data instead of
// ahead of first paint. One module → one lazy chunk for all the charts.
const chartSkeleton = (height: number) => function ChartSkeleton() {
  return <div className="animate-pulse rounded-xl bg-muted/40" style={{ height }} />;
};
const CategoryPie = dynamic(() => import('./AnalyticsCharts').then((m) => m.CategoryPie), {
  ssr: false, loading: chartSkeleton(210),
});
const MonthBars = dynamic(() => import('./AnalyticsCharts').then((m) => m.MonthBars), {
  ssr: false, loading: chartSkeleton(180),
});
const AvgDailyChart = dynamic(() => import('./AnalyticsCharts').then((m) => m.AvgDailyChart), {
  ssr: false, loading: chartSkeleton(160),
});
const DowChart = dynamic(() => import('./AnalyticsCharts').then((m) => m.DowChart), {
  ssr: false, loading: chartSkeleton(160),
});

// Only rendered in family mode, and it carries its own recharts import — a
// static import would put the whole chart library back on the critical path of
// every solo user's reports.
const FamilyAnalyticsView = dynamic(
  () => import('@/features/family/components/FamilyAnalyticsView').then((m) => m.FamilyAnalyticsView),
  { ssr: false, loading: chartSkeleton(320) },
);

const RANGE_LABELS: Record<ReportRange, string> = {
  month: 'stats.currentMonth',
  last: 'stats.lastMonth',
  '3m': 'stats.threeMonths',
  '6m': 'stats.sixMonths',
  '12m': 'stats.twelveMonths',
};

const card = 'rounded-[22px] border border-border bg-card p-4';
const chip = (active: boolean) =>
  `min-h-11 shrink-0 rounded-full px-4 text-sm font-bold transition-colors ${active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'}`;

/** Reports: what was spent, on what, and how it changes. Statistics and analytics used to be two screens. */
export default function ReportsPage() {
  const t = useT();
  const dfLocale = useDateFnsLocale();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const currency = useAppSelector((s) => s.ui.currency);
  const weekStart = useAppSelector((s) => s.ui.weekStart);
  const categories = useAppSelector((s) => s.categories.expense);
  const familyAvailable = useAppSelector((s) => !!s.family.family && s.family.members.length > 1);

  const [range, setRange] = useState<ReportRange>('month');
  // The month summary in the bell opens «last month»; the mark leaves the address, so the chips stay in charge
  const router = useRouter();
  const param = useSearchParams()?.get('range');
  const asked = REPORT_RANGES.find((value) => value === param);
  useEffect(() => {
    if (!asked) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address asks once
    setRange(asked);
    router.replace('/analytics');
  }, [asked, router]);
  const [viewMode, setViewMode] = useState<'mine' | 'family'>('mine');
  const [recurringOnly, setRecurringOnly] = useState(false);
  const [reload, setReload] = useState(0);
  // The answer is kept with the question it belongs to, so a slow reply to the
  // previous chip can never be shown under the current one.
  const [result, setResult] = useState<{ key: string; data: ReportData | null } | null>(null);

  const isFamilyView = viewMode === 'family' && familyAvailable;
  // Left open over midnight, «this month» has to become the new one
  const today = toLocalDateKey(new Date(useClock()));
  const requestKey = [today, userId, range, currency, weekStart, recurringOnly, reload].join('|');

  useEffect(() => {
    if (!userId || isFamilyView) return;
    let cancelled = false;
    loadReport({ userId, range, currency, weekStart, recurringOnly, now: new Date() })
      .then((data) => { if (!cancelled) setResult({ key: requestKey, data }); })
      .catch(() => { if (!cancelled) setResult({ key: requestKey, data: null }); });
    return () => { cancelled = true; };
  }, [userId, range, currency, weekStart, recurringOnly, isFamilyView, requestKey]);

  const familyMonthKeys = useMemo(() => reportMonthKeys(range, parseISO(today)), [range, today]);

  const controls = (
    <>
      <h1 className="sr-only">{t('nav.reports')}</h1>
      <div role="group" aria-label={t('analytics.period')} className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none [&::-webkit-scrollbar]:hidden lg:mx-0 lg:px-0">
        {REPORT_RANGES.map((value) => (
          <button key={value} type="button" onClick={() => setRange(value)} aria-pressed={range === value} className={chip(range === value)}>
            {t(RANGE_LABELS[value])}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {familyAvailable && (
          <div className="inline-flex rounded-full bg-muted p-0.5">
            {(['mine', 'family'] as const).map((m) => (
              <button key={m} type="button" onClick={() => setViewMode(m)} aria-pressed={viewMode === m} className={chip(viewMode === m)}>
                {m === 'mine' ? t('expenses.viewMine') : t('expenses.viewFamily')}
              </button>
            ))}
          </div>
        )}
        {!isFamilyView && (
          <button
            type="button"
            onClick={() => setRecurringOnly((v) => !v)}
            aria-pressed={recurringOnly}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-bold transition-colors ${recurringOnly ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:text-foreground'}`}
          >
            <StickerIcon icon="refund" color="currentColor" className="h-3.5 w-3.5" />
            {t('analytics.recurringOnly')}
          </button>
        )}
      </div>
    </>
  );

  const shell = (body: React.ReactNode) => (
    <div className="flex flex-col gap-4 px-4 pb-8 pt-4 lg:px-0 lg:pt-0">
      {controls}
      {body}
    </div>
  );

  if (isFamilyView) return shell(<FamilyAnalyticsView monthKeys={familyMonthKeys} />);

  if (result?.key !== requestKey) {
    return shell(
      <div className="flex justify-center py-16">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
      </div>,
    );
  }

  if (!result.data) {
    return shell(
      <div role="alert" className="flex flex-col items-center gap-4 py-12 text-center">
        <p className="font-medium">{t('analytics.loadFailed')}</p>
        <button type="button" onClick={() => setReload((n) => n + 1)} className="min-h-11 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground">
          {t('common.retry')}
        </button>
      </div>,
    );
  }

  const { months, previous, foreign, week } = result.data;
  const now = new Date();
  const single = months.length === 1;
  const spent = months.reduce((sum, m) => sum + m.totalExpenses, 0);
  const income = months.reduce((sum, m) => sum + m.totalIncome, 0);
  const rawBalance = income - spent;
  const balance = Math.abs(rawBalance) < 0.005 ? 0 : rawBalance;

  if (spent <= 0 && income <= 0 && foreign.length === 0) {
    return shell(
      <div className="flex flex-col items-center py-12 text-center">
        <BarChart2 className="mx-auto mb-3 h-9 w-9 text-muted-foreground" strokeWidth={1.6} />
        <p className="font-medium">{t('stats.noData')}</p>
        {!recurringOnly && (
          <Link href="/expenses/new" className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground">
            {t('home.addExpense')}
          </Link>
        )}
      </div>,
    );
  }

  const perDay = (m: { month: string; totalExpenses: number }) => m.totalExpenses / daysCountedInMonth(m.month, now);
  // Daily averages, not totals: three days of this month against the whole of
  // the last one always read as a huge saving.
  const previousPerDay = previous ? perDay(previous) : 0;
  const change = single && previousPerDay > 0 ? Math.round((perDay(months[0]) / previousPerDay - 1) * 100) : null;
  const monthsWithSpend = months.filter((m) => m.totalExpenses > 0).length;

  const rows = aggregateTopCategories(months, categories)
    .map((c) => ({ catId: c.catId, name: t.cat(c.name), amount: c.total, color: c.color, icon: c.icon }));
  // The chart folds the smallest into one slice, the list under it folds the same ones
  const pieData = pieSlices(rows, MAX_SHOWN, (amount) => ({
    catId: '__rest', name: t('stats.restCategories'), amount, color: '#9CA3AF', icon: 'box',
  }));
  const weekPoints = week.map(({ isoDate, amount }) => ({
    isoDate,
    amount: Math.round(amount),
    name: format(parseISO(isoDate), 'EEEEEE', { locale: dfLocale }),
    shortDate: format(parseISO(isoDate), 'd MMM', { locale: dfLocale }),
  }));

  return shell(
    <>
      <section className={card} aria-label={t('stats.expenses')}>
        <p className="text-xs font-bold text-muted-foreground">{t('stats.expenses')}</p>
        <p data-testid="report-spent" className="mt-1 text-[34px] font-black leading-none tracking-tight tabular-nums">{formatAmount(spent, currency)}</p>
        {!recurringOnly && spent > 0 && (
          <p className="mt-2 text-[13px] font-semibold text-muted-foreground">
            {single
              ? t('analytics.perDay', { amount: formatAmount(Math.round(perDay(months[0])), currency) })
              : t('analytics.perMonth', { amount: formatAmount(Math.round(spent / Math.max(1, monthsWithSpend)), currency) })}
            {change !== null && change !== 0 && (
              <span className={change > 0 ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'}>
                {' · '}{t(change > 0 ? 'analytics.moreThanPrevious' : 'analytics.lessThanPrevious', { p: Math.abs(change) })}
              </span>
            )}
          </p>
        )}
        {!recurringOnly && (
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-3">
            <div>
              <dt className="text-xs font-bold text-muted-foreground">{t('stats.income')}</dt>
              <dd className="text-base font-black tabular-nums text-emerald-600 dark:text-emerald-400">{formatAmount(income, currency)}</dd>
            </div>
            <div>
              <dt className="text-xs font-bold text-muted-foreground">{t('stats.balance')}</dt>
              <dd className={`text-base font-black tabular-nums ${balance < 0 ? 'text-destructive' : ''}`}>
                {balance > 0 ? '+' : balance < 0 ? '-' : ''}{formatAmount(Math.abs(balance), currency)}
              </dd>
            </div>
          </dl>
        )}
        {foreign.length > 0 && (
          <p className="mt-3 text-xs font-bold text-muted-foreground">
            {t('analytics.otherCurrencies')} {formatCurrencyTotals(foreign, { sign: '-', fallback: currency })}
          </p>
        )}
      </section>

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">
        {rows.length > 0 && (
          <section className={card}>
            <h2 className="mb-3 text-sm font-bold">{t('stats.byCategory')}</h2>
            <CategoryPie data={pieData} currency={currency} height={210} outerRadius={88} innerRadius={62} />
            <div className="mt-3">
              {/* A monthly limit says nothing about several months, or about one kind of expense */}
              <ReportCategoryList rows={rows} total={spent} currency={currency} showLimits={single && !recurringOnly} />
            </div>
          </section>
        )}
        <div className="flex flex-col gap-4">
          {!single && (
            <section className={card}>
              <h2 className="mb-3 text-sm font-bold">{t('analytics.trend')}</h2>
              <MonthBars
                data={months.map((m) => ({ name: m.month.slice(5), expenses: m.totalExpenses, income: m.totalIncome }))}
                currency={currency}
                expensesLabel={t('stats.expenses')}
                incomeLabel={t('stats.income')}
              />
            </section>
          )}
          {!single && !recurringOnly && spent > 0 && (
            <section className={card}>
              <h2 className="mb-3 text-sm font-bold">{t('analytics.avgDayByMonth')}</h2>
              <AvgDailyChart
                data={months.map((m) => ({ name: m.month.slice(5), avgDay: Math.round(perDay(m)) }))}
                currency={currency}
                seriesLabel={t('analytics.avgDay')}
              />
            </section>
          )}
          {weekPoints.some((d) => d.amount > 0) && (
            <section className={card}>
              <h2 className="mb-3 text-sm font-bold">{t('analytics.byDow')}</h2>
              <DowChart data={weekPoints} currency={currency} />
            </section>
          )}
        </div>
      </div>
    </>,
  );
}
