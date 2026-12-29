'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { format, parseISO, isToday, isYesterday } from 'date-fns';
import type { Locale } from 'date-fns';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { useAppSelector, useAppDispatch, useAppStore } from '@/store/store';
import { markExpensesSecret, removeExpense, prependExpense, syncMonthExpenses } from '@/features/expenses/store/expensesSlice';
import { fetchLastExpenseMonth, fetchMonthExpenses, backfillPrivateCategoryExpenses } from '@/features/expenses/services/expensesService';
import { removeExpenseEntry, restoreExpenseEntry, type EntryDeletion } from '@/features/outbox/entries';
import { knownIdsOf } from '@/shared/utils/syncMonth';
import { entryErrorKey } from '@/features/outbox/entryError';
import { updateRecurringItem } from '@/features/recurring/store/recurringSlice';
import { ExpenseCard } from '@/features/expenses/components/ExpenseCard';
import { UpcomingBills } from '@/features/recurring/components/UpcomingBills';
import { formatAmount } from '@/shared/utils/currency';
import { toLocalDateKey, toLocalMonthKey } from '@/shared/utils/dateKey';
import { cn } from '@/shared/utils/cn';
import type { SerializableExpense } from '@/shared/types';
import { fetchGoals } from '@/features/savings/services/savingsService';
import { setGoals } from '@/features/savings/store/savingsSlice';
import { setEntrySearch } from '@/features/ui/store/uiSlice';
import { SearchField } from '@/features/search/SearchField';
import { SearchSummary } from '@/features/search/SearchSummary';
import { ShowMore } from '@/features/search/ShowMore';
import { findEntries, indexFamily } from '@/features/search/entrySearch';
import { useEntrySearch } from '@/features/search/useEntrySearch';
import { useResultLimit } from '@/features/search/useResultLimit';
import { formatDayMonth } from '@/shared/utils/yearlessDate';
import { useT } from '@/shared/hooks/useT';
import { MonthBar } from '@/shared/components/MonthBar';
import type { ReadSource } from '@/shared/services/readSource';
import { useMonthLoad } from '@/shared/hooks/useMonthLoad';
import { MonthLoadFailed } from '@/shared/components/MonthLoadFailed';
import { useLastEntryMonth } from '@/shared/hooks/useLastEntryMonth';
import { getEffectiveBudget } from '@/features/budget/utils/effectiveBudget';
import { buildMemberColorMap } from '@/features/family/utils/memberColors';
import { fetchFamilyMonthExpenses, setExpenseReaction, type FamilyExpense, type FamilyMonthData } from '@/features/family/services/familyBudgetService';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { FamilyLimitView } from '@/features/family/components/FamilyLimitView';
import { useFreshFamily } from '@/features/family/hooks/useFreshFamily';
import { useReturnCount } from '@/shared/hooks/useReturnCount';
import { FamilyLoadNotice } from '@/features/family/components/FamilyLoadNotice';
import { groupByCurrency, formatCurrencyTotals, splitOwnCurrency } from '@/shared/utils/currencyTotals';
import { StickerIcon } from '@/features/categories/components/CategoryIcon';
import {
  getExpenseListMeta,
  matchesExpenseListFilter,
} from '@/features/expenses/utils/expensePresentation';

function groupByDate<T extends { date: string }>(items: T[]): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const day = toLocalDateKey(item.date);
    if (!map.has(day)) map.set(day, []);
    map.get(day)!.push(item);
  }
  return Array.from(map.entries());
}

function dateLabel(dateStr: string, t: (key: string) => string, locale: Locale, anyYear = false): string {
  const d = parseISO(dateStr);
  if (isToday(d)) return t('common.today');
  if (isYesterday(d)) return t('common.yesterday');
  return anyYear ? formatDayMonth(d, locale) : format(d, 'EEEE, d MMMM', { locale });
}

function withReaction(reactions: Record<string, string> | undefined, uid: string, emoji: string | null) {
  const { [uid]: _mine, ...others } = reactions ?? {};
  return emoji ? { ...others, [uid]: emoji } : others;
}

/** The month's total: a way to the budget, or a plain block when it holds links of its own. */
function TotalBlock({ href, ...rest }: { href?: string; className: string; style: React.CSSProperties; children: React.ReactNode }) {
  return href ? <Link href={href} data-testid="month-total" {...rest} /> : <div {...rest} />;
}

export default function ExpensesPage() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const user = useAppSelector((s) => s.auth.user);
  const currency = useAppSelector((s) => s.ui.currency);
  const { list: reduxExpenses, status: expStatus } = useAppSelector((s) => s.expenses);
  const categories = useAppSelector((s) => s.categories.expense);
  const folders = useAppSelector((s) => s.categories.folders.expense);
  const language = useAppSelector((s) => s.ui.language);

  const currentMonth = format(new Date(), 'yyyy-MM');

  const search = useAppSelector((s) => s.ui.entrySearch);
  const [filterCatId, setFilterCatId] = useState('');
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const t = useT();
  const dfLocale = useDateFnsLocale();
  const family = useAppSelector((st) => st.family.family);
  const members = useAppSelector((st) => st.family.members);
  const [viewMode, setViewMode] = useState<'mine' | 'family'>('mine');
  const [familyData, setFamilyData] = useState<FamilyMonthData | null>(null);
  const [familyLoading, setFamilyLoading] = useState(false);
  // Total failure is not «no family expenses»: the notice offers a retry instead
  const [familyFailed, setFamilyFailed] = useState(false);
  const [familyReload, setFamilyReload] = useState(0);
  const [reactTarget, setReactTarget] = useState<string | null>(null);
  const memberColorMap = buildMemberColorMap(members);
  const familyAvailable = !!family && members.length > 1;
  const isFamilyView = viewMode === 'family' && familyAvailable;
  useFreshFamily();
  const returns = useReturnCount(isFamilyView);
  /** The month already on screen: reading it again must not blank the list */
  const familyMonth = useRef<string | null>(null);
  /** Reactions tapped while the list is being read again: that answer does not know them */
  const tapped = useRef(new Map<string, string | null>());

  // Undo-delete state. The delete is committed to Firestore *immediately* so
  // closing the tab can't strand a half-deleted item; the toast just offers a
  // 5-second window to restore it on the original id. `deletion` carries what
  // the delete transaction undid (goal contribution, recurring due date), so
  // Undo re-applies exactly that in the same transaction as the expense.
  const [undoItem, setUndoItem] = useState<{
    expense: SerializableExpense;
    timerId: ReturnType<typeof setTimeout>;
    deletion: EntryDeletion;
  } | null>(null);
  // The unmount cleanup needs the LATEST pending undo, so it reads a ref
  // rather than a captured value. The ref is written in an effect: assigning
  // during render breaks concurrent rendering.
  const undoRef = useRef<typeof undoItem>(null);
  useEffect(() => { undoRef.current = undoItem; }, [undoItem]);

  useEffect(() => {
    return () => {
      const u = undoRef.current;
      if (u) clearTimeout(u.timerId);
    };
  }, []);

  const isCurrentMonth = selectedMonth === currentMonth;
  const userId = user?.id;
  const appStore = useAppStore();
  // Other months live in the store too, so an entry added, corrected or
  // deleted meanwhile shows in the open list at once
  const loadMonth = useCallback(async (uid: string, month: string, source: ReadSource) => {
    const knownIds = knownIdsOf(appStore.getState().expenses.list);
    const list = await fetchMonthExpenses(uid, month, source);
    if (appStore.getState().auth.user?.id === uid) dispatch(syncMonthExpenses({
      month, list, knownIds, otherMonth: month !== currentMonth, partial: source === 'cache',
    }));
  }, [appStore, dispatch, currentMonth]);
  const { loading, failed, retry } = useMonthLoad(
    userId, isCurrentMonth && expStatus === 'ready' ? null : selectedMonth, loadMonth,
  );
  const lastMonth = useLastEntryMonth(userId, currentMonth, reduxExpenses, fetchLastExpenseMonth);
  // Words look through every month of the user's own entries; the family is
  // read a month at a time, so there they only narrow the open month
  const found = useEntrySearch(search, !isFamilyView);
  const { shown, hidden, showMore } = useResultLimit('expense', search, found.expenses);
  // The Redux list is a shared cache, not «this month»: other screens merge
  // several months into it (/recurring pulls four for subscription detection),
  // and `mergeExpenses` flips status to 'ready' so the guard below stops
  // refetching. Without this filter the header total, the day groups and the
  // budget bar would all silently span every month that happens to be loaded.
  const expenses = useMemo(
    () => reduxExpenses.filter((e) => toLocalMonthKey(e.date) === selectedMonth),
    [reduxExpenses, selectedMonth],
  );

  const backfillRunning = useRef(false);
  // №9 migration: flip any loaded expense whose category is private (but was
  // saved before the rule) to secret, so the family stops seeing its amount.
  // Owner-side, idempotent; covers the months the user actually views.
  useEffect(() => {
    if (!user) return;
    const privateIds = new Set(categories.filter((c) => c.isPrivate).map((c) => c.id));
    if (privateIds.size === 0) return;
    if (reduxExpenses.length === 0 || backfillRunning.current) return;
    backfillRunning.current = true;
    backfillPrivateCategoryExpenses(user.id, reduxExpenses.filter((e) => !e.pending), privateIds)
      .catch(() => [])
      .then((fixedIds) => {
        backfillRunning.current = false;
        // Runs again on the changed list, until nothing is left to fix
        if (fixedIds.length > 0) dispatch(markExpensesSecret(fixedIds));
      });
  }, [user, categories, reduxExpenses, dispatch]);

  // An own entry added or changed while the family is on screen (the desktop drawer)
  // belongs in its total. The current month only: a past one is still loading when opened.
  const ownKey = isFamilyView && selectedMonth === toLocalMonthKey(new Date())
    ? expenses.filter((e) => !e.pending && e.privacy === 'regular')
      .map((e) => [e.id, e.amount, e.currency, e.categoryId, e.date, e.store, e.comment].join(':')).sort().join() : '';

  // Family view: aggregate every member's shared expenses for the month
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the fetch starts here; this app has no server loader, everything comes from Firestore on the client
    if (!isFamilyView || !user) { setFamilyData(null); familyMonth.current = null; return; }
    let cancelled = false; // a slower reply for the month before must not land here
    setFamilyLoading(familyMonth.current !== selectedMonth);
    tapped.current.clear();
    setFamilyFailed(false);
    fetchFamilyMonthExpenses(members, selectedMonth, user.id, categories)
      .then((data) => {
        if (cancelled) return;
        setFamilyData({ ...data, expenses: data.expenses.map((e) => {
          const emoji = tapped.current.get(`${e.memberId}|${e.id}`);
          return emoji === undefined ? e : { ...e, reactions: withReaction(e.reactions, user.id, emoji) };
        }) });
        familyMonth.current = selectedMonth;
      })
      .catch(() => {
        if (cancelled) return;
        setFamilyData({ expenses: [], categoryMeta: {}, failedMemberIds: [] });
        setFamilyFailed(true);
        familyMonth.current = null;
      })
      .finally(() => { if (!cancelled) setFamilyLoading(false); });
    return () => { cancelled = true; };
  }, [isFamilyView, user, members, selectedMonth, categories, familyReload, returns, ownKey]);

  const REACTION_EMOJIS = ['👍', '❤️', '😮', '🤔'];

  async function handleReact(exp: FamilyExpense, emoji: string) {
    if (!user) return;
    const next = exp.reactions?.[user.id] === emoji ? null : emoji;
    tapped.current.set(`${exp.memberId}|${exp.id}`, next);
    // Optimistic local update; rules only allow touching the reactions field
    setFamilyData((prev) => prev ? {
      ...prev,
      expenses: prev.expenses.map((x) => {
        if (x.id !== exp.id || x.memberId !== exp.memberId) return x;
        return { ...x, reactions: withReaction(x.reactions, user.id, next) };
      }),
    } : prev);
    setReactTarget(null);
    try {
      await setExpenseReaction(exp.memberId, exp.id, user.id, next);
    } catch { /* stale view heals on next month switch */ }
  }

  // `getExpenseListMeta` scans the whole category AND folder list per expense.
  // It used to be called once per row inside the search filter and again inside
  // the filter-chip reduce — so a 150-row month with 40 categories re-ran ~6000
  // comparisons twice on every keystroke, and on every unrelated dispatch. It
  // is resolved once per (expenses, categories, folders, language) instead, and
  // the category name lookup becomes a Map instead of a linear find per row.
  const listMetaById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getExpenseListMeta>>();
    for (const e of expenses) map.set(e.id, getExpenseListMeta(e, categories, folders, language));
    return map;
  }, [expenses, categories, folders, language]);

  const filteredExpenses = useMemo(
    () => (found.active
      ? shown
      : expenses.filter((e) => !filterCatId || matchesExpenseListFilter(e, filterCatId))),
    [found.active, shown, expenses, filterCatId],
  );

  const filterOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{ key: string; icon: string; color: string; label: string }> = [];
    for (const expense of expenses) {
      const localizedMeta = listMetaById.get(expense.id);
      if (!localizedMeta || seen.has(localizedMeta.key)) continue;
      seen.add(localizedMeta.key);
      options.push({
        key: localizedMeta.key,
        icon: localizedMeta.icon,
        color: localizedMeta.color,
        label: t.cat(localizedMeta.labelSource),
      });
    }
    return options;
  }, [expenses, listMetaById, t]);

  const familyExpenses = useMemo(() => familyData?.expenses ?? [], [familyData]);
  const familyFiltered = useMemo(() => {
    if (!search.trim()) return familyExpenses;
    return findEntries(indexFamily(familyExpenses, familyData?.categoryMeta ?? {}, t), search);
  }, [familyExpenses, familyData, search, t]);
  // Currencies are never summed together — not across family members, and not
  // within one person either (a $12 subscription must not become ₪12). The own
  // currency is the headline; anything else rides alongside it.
  const familyTotals = useMemo(() => groupByCurrency(familyExpenses), [familyExpenses]);
  const own = useMemo(() => splitOwnCurrency(expenses, currency), [expenses, currency]);
  // Budget comparisons only make sense inside the budget's own currency
  const monthTotal = isFamilyView
    ? familyExpenses.reduce((s, e) => s + e.amount, 0)
    : own.ownTotal;
  const expenseGroups = useMemo(
    () => groupByDate(filteredExpenses).sort(([a], [b]) => b.localeCompare(a)),
    [filteredExpenses],
  );

  const monthBar = (
    <MonthBar
      currentMonth={currentMonth}
      lastMonth={lastMonth}
      selected={selectedMonth}
      onSelect={(m) => { setSelectedMonth(m); dispatch(setEntrySearch('')); setFilterCatId(''); }}
    />
  );

  const budgetMode = useAppSelector((s) => s.ui.budgetMode);
  const budgetDailyLimit = useAppSelector((s) => s.ui.budgetDailyLimit);
  const budgetMonthlyLimit = useAppSelector((s) => s.ui.budgetMonthlyLimit);
  const budgetByMonth = useAppSelector((s) => s.ui.budgetByMonth);
  // Budget effective for the month being viewed — past months keep the
  // settings that were active then, not the current ones
  const effBudget = getEffectiveBudget(budgetByMonth, selectedMonth, {
    mode: budgetMode, dailyLimit: budgetDailyLimit, monthlyLimit: budgetMonthlyLimit,
  });
  // Only show budget bar in monthly mode — auto/daily don't have a meaningful
  // monthly limit here. Never in family view: the personal budget must not be
  // compared against a family (possibly multi-currency) total.
  const monthBudget = !isFamilyView && effBudget.mode === 'monthly' ? effBudget.monthlyLimit : 0;
  const budgetPct = monthBudget > 0 ? Math.round((monthTotal / monthBudget) * 100) : 0;
  // To the cent: a sum of fractions may miss an exact match by a hair
  const budgetLeft = Math.round((monthBudget - monthTotal) * 100) / 100;

  return (
    <div className="lg:grid lg:grid-cols-3 lg:gap-6 lg:items-start">
      {/* ── List column ── */}
      <div className="lg:col-span-2 flex flex-col">
        {/* First on the page, so it stays in place when results replace the month */}
        <SearchField className="mx-4 my-2 lg:hidden" />
        {found.active ? (
          <SearchSummary kind="expense" found={found.expenses} other={found.incomes.length}
            loading={found.loading} failed={found.failed} onRetry={found.retry} />
        ) : (
        /* Header — architectural: large number + budget bar. Own totals open the
           budget they are measured against, like the card on Home. */
        <TotalBlock href={isFamilyView ? undefined : '/budget'} className="block px-4 pt-3 pb-4 lg:px-0 lg:pt-0" style={{ borderBottom: '2px solid hsl(var(--foreground))', background: 'hsl(var(--card))' }}>
          <div className="flex min-h-8 items-center justify-between gap-3">
            <p style={{ fontSize: 10, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'hsl(var(--muted-foreground))' }}>
              {format(parseISO(selectedMonth + '-01'), 'LLLL yyyy', { locale: dfLocale })}
            </p>
            {!isFamilyView && (
              <span className="flex shrink-0 items-center text-[13px] font-bold text-primary">
                {t('nav.budget')}<ChevronRight size={16} strokeWidth={2.4} aria-hidden />
              </span>
            )}
          </div>
          <div style={{ fontSize: isFamilyView && familyTotals.length > 1 ? 26 : 44, fontWeight: 900, letterSpacing: '-0.04em', lineHeight: 1.05 }}>
            {isFamilyView
              ? (familyTotals.length > 0 ? formatCurrencyTotals(familyTotals, { sign: '-', fallback: currency }) : formatAmount(0, currency))
              : `${monthTotal > 0 ? '-' : ''}${formatAmount(monthTotal, currency)}`}
          </div>
          {!isFamilyView && own.others.length > 0 && (
            <p style={{ marginTop: 4, fontSize: 13, fontWeight: 700, color: 'hsl(var(--muted-foreground))' }}>
              {formatCurrencyTotals(own.others, { sign: '-', fallback: currency })}
            </p>
          )}
          {monthBudget > 0 && (
            <div style={{ marginTop: 12 }}>
              <div style={{ height: 3, background: 'hsl(var(--muted))' }}>
                <div style={{
                  height: '100%',
                  width: `${Math.min(100, budgetPct)}%`,
                  background: budgetPct > 85 ? 'hsl(var(--destructive))' : 'hsl(var(--foreground))',
                  transition: 'width 0.4s ease',
                }} />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {t('budget.pctOf', { p: budgetPct, total: formatAmount(monthBudget, currency) })} · <span className={budgetLeft < 0 ? 'font-bold text-destructive' : undefined}>
                  {t(budgetLeft < 0 ? 'expenses.budgetOver' : 'expenses.budgetLeft')} {formatAmount(Math.abs(budgetLeft), currency)}
                </span>
              </p>
            </div>
          )}
          {/* The limit is what applies now; past months may have had another one */}
          {isFamilyView && familyData && !familyLoading && !familyFailed && selectedMonth === toLocalMonthKey(new Date()) && (family.budget || family.ownerId === user?.id) && (
            <div className="mt-3 flex flex-col items-start gap-1">
              {family.budget && (
                <div className="w-full">
                  <FamilyLimitView budget={family.budget} members={members} expenses={familyExpenses} failedMemberIds={familyData.failedMemberIds} />
                </div>
              )}
              <Link href="/budget#family" className="inline-flex min-h-11 items-center text-sm font-bold text-primary">
                {t(family.budget ? 'familyLimit.title' : 'familyLimit.set')} →
              </Link>
            </div>
          )}
        </TotalBlock>
        )}

        {/* Mine / Family toggle */}
        {familyAvailable && !found.active && (
          <div className="px-4 pt-3 lg:px-0" style={{ background: 'hsl(var(--card))' }}>
            <div className="inline-flex rounded-full bg-muted p-0.5">
              {(['mine', 'family'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setViewMode(m)}
                  className={`min-h-11 rounded-full px-4 text-sm font-bold transition-colors ${viewMode === m ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground'}`}
                  aria-pressed={viewMode === m}
                >
                  {m === 'mine' ? t('expenses.viewMine') : t('expenses.viewFamily')}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Month bar */}
        {!found.active && monthBar}
        {isFamilyView && search.trim() && (
          <p className="px-4 pt-2 text-sm text-muted-foreground lg:px-0">{t('search.familyMonth')}</p>
        )}

        {/* Category filter */}
        {!isFamilyView && !found.active && expenses.length > 0 && (
          <div className="mt-3 mb-2 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none lg:px-0">
            <button
              onClick={() => setFilterCatId('')}
              className={`min-h-11 shrink-0 rounded-full px-3 text-sm font-medium transition-colors ${!filterCatId ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}
            >
              {t('expenses.all')}
            </button>
            {filterOptions.map((option) => (
                <button
                  key={option.key}
                  onClick={() => setFilterCatId(filterCatId === option.key ? '' : option.key)}
                  className={`min-h-11 shrink-0 flex items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors ${filterCatId === option.key ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}
                >
                  <StickerIcon icon={option.icon} color={option.color} className="h-3.5 w-3.5" />
                  <span>{option.label}</span>
                </button>
              ))}
          </div>
        )}

        {/* Loading */}
        {!isFamilyView && !found.active && failed && <MonthLoadFailed partial={expenses.length > 0} onRetry={retry} />}
        {(isFamilyView ? familyLoading : loading && !found.active) && (
          <div className="flex justify-center py-16">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
          </div>
        )}

        {/* Empty states */}
        {!isFamilyView && !found.active && !loading && !failed && expenses.length === 0 && (
          <div className="flex flex-col items-center py-16 px-8 text-center">
            <p className="text-4xl mb-3">📭</p>
            <p className="font-medium">{t('expenses.noExpenses')}</p>
            <p className="text-sm text-muted-foreground mt-1">{t('expenses.tapToAdd')}</p>
          </div>
        )}

        {/* Upcoming recurring (mobile only) */}
        {isCurrentMonth && !found.active && <div className="lg:hidden"><UpcomingBills collapsible /></div>}

        {/* Expense groups */}
        {!isFamilyView && (found.active || !loading) && (
          <div className="flex flex-col pb-4">
            {expenseGroups.map(([day, items]) => {
              const dayTotals = groupByCurrency(items as SerializableExpense[]);
              return (
                <div key={day} className="border-b border-border/30">
                  {/* Day header */}
                  <div className="flex items-center justify-between px-4 py-2 lg:px-0" style={{ background: 'hsl(var(--muted)/0.4)' }}>
                    <span style={{ fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase', fontWeight: 800, color: 'hsl(var(--muted-foreground))' }}>
                      {dateLabel(day, t, dfLocale, found.active)}
                    </span>
                    <span style={{ fontSize: 10, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'hsl(var(--muted-foreground))' }}>
                      {formatCurrencyTotals(dayTotals, { sign: '-', fallback: currency })}
                    </span>
                  </div>
                  {/* Rows */}
                  <div className="divide-y divide-border/20">
                    {(items as SerializableExpense[]).map((e) => (
                      <ExpenseCard
                        key={e.id}
                        expense={e}
                        onClick={() => router.push(`/expenses/${e.id}`)}
                        onEdit={() => router.push(`/expenses/${e.id}/edit`)}
                        onDelete={() => {
                          if (!user) return;
                          // Dismiss any existing undo toast — its delete already
                          // hit Firestore the moment it was triggered.
                          if (undoItem) {
                            clearTimeout(undoItem.timerId);
                            setUndoItem(null);
                          }
                          // Commit the delete to Firestore now. If the tab is
                          // closed before Undo fires, the row stays gone.
                          dispatch(removeExpense(e.id));
                          removeExpenseEntry(user.id, e)
                            .then((deletion) => {
                              if (deletion.recurring) dispatch(updateRecurringItem(deletion.recurring));
                              if (e.goalId) void fetchGoals(user.id).then(goals => dispatch(setGoals(goals))).catch(() => {});
                              if (!deletion.expense) return;
                              const timerId = setTimeout(() => setUndoItem(null), 5000);
                              setUndoItem({ expense: deletion.expense, deletion, timerId });
                            })
                            .catch((error) => {
                              dispatch(prependExpense(e));
                              window.alert(t(entryErrorKey(error)));
                            });
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
            {found.active && <ShowMore hidden={hidden} onClick={showMore} />}
          </div>
        )}

        {/* Family expense groups */}
        {isFamilyView && !familyLoading && (
          <FamilyLoadNotice
            failedMemberIds={familyData?.failedMemberIds ?? []}
            members={members}
            failedEntirely={familyFailed}
            onRetry={() => setFamilyReload((n) => n + 1)}
          />
        )}
        {isFamilyView && !familyLoading && !familyFailed && familyFiltered.length === 0 && (
          <div className="flex flex-col items-center py-16 px-8 text-center">
            <p className="text-4xl mb-3">👨‍👩‍👧</p>
            <p className="font-medium">{t(search.trim() && familyExpenses.length > 0 ? 'search.noExpenses' : 'expenses.familyEmpty')}</p>
          </div>
        )}
        {isFamilyView && !familyLoading && familyFiltered.length > 0 && (
          <div className="flex flex-col pb-4">
            {groupByDate(familyFiltered).sort(([a], [b]) => b.localeCompare(a)).map(([day, items]) => {
              const rows = items as FamilyExpense[];
              // Per-currency day total — members may spend in different currencies
              const dayTotals = groupByCurrency(rows);
              return (
                <div key={day} className="border-b border-border/30">
                  <div className="flex items-center justify-between px-4 py-2 lg:px-0" style={{ background: 'hsl(var(--muted)/0.4)' }}>
                    <span style={{ fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase', fontWeight: 800, color: 'hsl(var(--muted-foreground))' }}>
                      {dateLabel(day, t, dfLocale)}
                    </span>
                    <span style={{ fontSize: 10, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'hsl(var(--muted-foreground))' }}>
                      {formatCurrencyTotals(dayTotals, { sign: '-', fallback: currency })}
                    </span>
                  </div>
                  <div className="divide-y divide-border/20">
                    {rows.map((e) => {
                      const meta = familyData?.categoryMeta[`${e.memberId}|${e.categoryId}`];
                      const isMine = e.memberId === user?.id;
                      const rowKey = `${e.memberId}-${e.id}`;
                      const reactionValues = Object.values(e.reactions ?? {});
                      return (
                        <div key={rowKey}>
                          <button
                            type="button"
                            onClick={() => setReactTarget((cur) => (cur === rowKey ? null : rowKey))}
                            className="w-full flex items-center gap-3 px-4 py-3 lg:px-0 text-left"
                          >
                            <StickerIcon icon={meta?.icon ?? 'box'} color={meta?.color ?? '#8AA9D6'} className="h-9 w-9 shrink-0" />
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-bold text-foreground truncate">
                                {e.store || e.comment || (meta ? t.cat(meta.name) : t('quickadd.tabExpense'))}
                              </p>
                              <p className="text-xs text-muted-foreground truncate">
                                {meta ? t.cat(meta.name) : '—'} · <span style={{ color: memberColorMap[e.memberId] }}>●</span> <span style={{ color: memberColorMap[e.memberId], fontWeight: 700 }}>{isMine ? t('expenses.you') : e.memberName}</span>
                                {reactionValues.length > 0 && <span className="ml-1.5">{reactionValues.join(' ')}</span>}
                              </p>
                            </div>
                            <span className="text-sm font-extrabold tabular-nums">-{formatAmount(e.amount, e.currency)}</span>
                          </button>
                          {reactTarget === rowKey && (
                            <div className="flex gap-1.5 px-4 pb-2.5 pl-[64px] lg:px-0 lg:pl-[48px]">
                              {REACTION_EMOJIS.map((em) => (
                                <button
                                  key={em}
                                  type="button"
                                  onClick={() => handleReact(e, em)}
                                  className="fb-touch-target h-11 w-11 rounded-full text-lg flex items-center justify-center transition-transform active:scale-90"
                                  style={{ background: e.reactions?.[user?.id ?? ''] === em ? 'hsl(var(--primary) / 0.2)' : 'hsl(var(--muted))' }}
                                >
                                  {em}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Right column (desktop) ── */}
      <div className="hidden lg:block sticky top-6">
        {isCurrentMonth && <UpcomingBills maxItems={5} />}
      </div>

      {/* ── Undo delete toast ── */}
      {undoItem && (
        <div className="fixed bottom-36 left-4 right-4 z-40 flex items-center gap-3 rounded-2xl bg-foreground px-4 py-3 shadow-xl lg:bottom-28 lg:left-auto lg:right-6 lg:max-w-sm">
          <span className="flex-1 text-sm font-semibold text-background truncate">
            {t('expenses.deletedLabel')}: {undoItem.expense.store || undoItem.expense.comment || t('quickadd.tabExpense')}
          </span>
          <button
            onClick={() => {
              if (!user) { setUndoItem(null); return; }
              clearTimeout(undoItem.timerId);
              const { expense, deletion } = undoItem;
              setUndoItem(null);
              restoreExpenseEntry(user.id, deletion).then(({ expense: restored, recurring }) => {
                // Written again just now; its old time would read as «untouched»
                dispatch(prependExpense({ ...(restored ?? expense), updatedAt: new Date().toISOString() }));
                if (recurring) dispatch(updateRecurringItem(recurring));
                if (expense.goalId) void fetchGoals(user.id).then(goals => dispatch(setGoals(goals))).catch(() => {});
              }).catch((error) => window.alert(t(entryErrorKey(error))));
            }}
            className="shrink-0 rounded-xl bg-background/20 px-3 py-1.5 text-sm font-bold text-background hover:bg-background/30 transition-colors"
          >
            {t('common.undo')}
          </button>
        </div>
      )}
    </div>
  );
}
