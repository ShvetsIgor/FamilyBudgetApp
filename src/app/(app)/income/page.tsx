'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { format, parseISO, isToday, isYesterday } from 'date-fns';
import type { Locale } from 'date-fns';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { useAppSelector, useAppDispatch, useAppStore } from '@/store/store';
import { prependIncome, removeIncome, setIncomeStatus, syncMonthIncome } from '@/features/income/store/incomeSlice';
import { fetchLastIncomeMonth, fetchMonthIncome } from '@/features/income/services/incomeService';
import { IncomeCard } from '@/features/income/components/IncomeCard';
import { RecurringIncomeSection } from '@/features/income/components/RecurringIncomeRepeat';
import { useRecurringScope } from '@/features/income/components/RecurringScopeDialog';
import { IncomeForm } from '@/features/income/components/IncomeForm';
import { formatAmount } from '@/shared/utils/currency';
import { cn } from '@/shared/utils/cn';
import { toLocalMonthKey } from '@/shared/utils/dateKey';
import type { SerializableIncome } from '@/shared/types';
import { changeIncome, removeIncomeEntry, saveIncome } from '@/features/outbox/entries';
import { knownIdsOf } from '@/shared/utils/syncMonth';
import { entryErrorKey } from '@/features/outbox/entryError';
import type { AddIncomeInput } from '@/features/income/services/incomeService';
import { useT } from '@/shared/hooks/useT';
import { MonthBar } from '@/shared/components/MonthBar';
import type { ReadSource } from '@/shared/services/readSource';
import { useMonthLoad } from '@/shared/hooks/useMonthLoad';
import { MonthLoadFailed } from '@/shared/components/MonthLoadFailed';
import { useLastEntryMonth } from '@/shared/hooks/useLastEntryMonth';
import { buildMemberColorMap } from '@/features/family/utils/memberColors';
import { FamilyLoadNotice } from '@/features/family/components/FamilyLoadNotice';
import { fetchFamilyMonthIncomes, type FamilyIncome, type FamilyIncomeData } from '@/features/family/services/familyBudgetService';
import { groupByCurrency, formatCurrencyTotals } from '@/features/family/utils/familyCurrency';
import { SearchField } from '@/features/search/SearchField';
import { SearchSummary } from '@/features/search/SearchSummary';
import { ShowMore } from '@/features/search/ShowMore';
import { findEntries, indexFamily } from '@/features/search/entrySearch';
import { useEntrySearch } from '@/features/search/useEntrySearch';
import { useResultLimit } from '@/features/search/useResultLimit';
import { formatDayMonth } from '@/shared/utils/yearlessDate';
import { setEntrySearch } from '@/features/ui/store/uiSlice';
import { StickerIcon } from '@/features/categories/components/CategoryIcon';

function groupByDate(items: SerializableIncome[]): [string, SerializableIncome[]][] {
  const map = new Map<string, SerializableIncome[]>();
  for (const item of items) {
    const day = format(parseISO(item.date), 'yyyy-MM-dd');
    if (!map.has(day)) map.set(day, []);
    map.get(day)!.push(item);
  }
  return Array.from(map.entries());
}

function dayLabel(dateStr: string, t: ReturnType<typeof useT>, locale: Locale, anyYear = false): string {
  const d = parseISO(dateStr);
  if (isToday(d)) return t('common.today');
  if (isYesterday(d)) return t('common.yesterday');
  return anyYear ? formatDayMonth(d, locale) : format(d, 'EEEE, d MMMM', { locale });
}

export default function IncomePage() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const t = useT();
  const dfLocale = useDateFnsLocale();
  const user = useAppSelector((s) => s.auth.user);
  const currency = useAppSelector((s) => s.ui.currency);
  const language = useAppSelector((s) => s.ui.language);
  const { list: reduxIncomes, status: incomeStatus } = useAppSelector((s) => s.income);

  const currentMonth = format(new Date(), 'yyyy-MM');

  const [editingIncome, setEditingIncome] = useState<SerializableIncome | null>(null);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const incomeCategories = useAppSelector((st) => st.categories.income);
  const family = useAppSelector((st) => st.family.family);
  const members = useAppSelector((st) => st.family.members);
  const [viewMode, setViewMode] = useState<'mine' | 'family'>('mine');
  const [familyData, setFamilyData] = useState<FamilyIncomeData | null>(null);
  const [familyLoading, setFamilyLoading] = useState(false);
  const [familyFailed, setFamilyFailed] = useState(false);
  const [familyReload, setFamilyReload] = useState(0);
  const memberColorMap = buildMemberColorMap(members);
  const familyAvailable = !!family && members.length > 1;
  const isFamilyView = viewMode === 'family' && familyAvailable;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the fetch starts here; this app has no server loader, everything comes from Firestore on the client
    if (!isFamilyView || !user) { setFamilyData(null); return; }
    let cancelled = false; // a slower reply for the month before must not land here
    setFamilyLoading(true);
    setFamilyFailed(false);
    fetchFamilyMonthIncomes(members, selectedMonth, user.id, incomeCategories)
      .then((data) => { if (!cancelled) setFamilyData(data); })
      .catch(() => {
        if (cancelled) return;
        setFamilyData({ incomes: [], categoryMeta: {}, failedMemberIds: [] });
        setFamilyFailed(true);
      })
      .finally(() => { if (!cancelled) setFamilyLoading(false); });
    return () => { cancelled = true; };
  }, [isFamilyView, user, members, selectedMonth, incomeCategories, familyReload]);
  const { askScope, scopeDialog } = useRecurringScope();
  const [templatesVersion, setTemplatesVersion] = useState(0);

  const isCurrentMonth = selectedMonth === currentMonth;
  const incomes = reduxIncomes.filter((item) => toLocalMonthKey(item.date) === selectedMonth);
  const search = useAppSelector((s) => s.ui.entrySearch);
  // Own entries of every month; the family is read a month at a time
  const found = useEntrySearch(search, !isFamilyView);
  const { shown, hidden, showMore } = useResultLimit('income', search, found.incomes);
  const appStore = useAppStore();
  const loadMonth = useCallback(async (uid: string, month: string, source: ReadSource) => {
    const knownIds = knownIdsOf(appStore.getState().income.list);
    const list = await fetchMonthIncome(uid, month, source);
    if (appStore.getState().auth.user?.id === uid) dispatch(syncMonthIncome({
      month, list, knownIds, otherMonth: true, partial: source === 'cache',
    }));
  }, [appStore, dispatch]);
  const other = useMonthLoad(user?.id, isCurrentMonth ? null : selectedMonth, loadMonth);
  // The app shell loads the current month; «idle» asks it to try again
  const loading = isCurrentMonth ? incomeStatus === 'idle' : other.loading;
  const failed = isCurrentMonth ? incomeStatus === 'error' : other.failed;
  const retry = () => { if (isCurrentMonth) dispatch(setIncomeStatus('idle')); else other.retry(); };
  const lastMonth = useLastEntryMonth(user?.id, currentMonth, reduxIncomes, fetchLastIncomeMonth);
  // Adding moved to the /income/new route; this panel is edit-only now.
  const formOpen = !!editingIncome;

  // Current-month incomes (incl. due recurring generation) are loaded once on
  // app start by the (app) layout via loadCurrentMonthIncomes — no local fetch
  // here, a second concurrent run would duplicate recurring occurrences.

  async function handleAdd(data: Omit<AddIncomeInput, 'userId'>) {
    if (!user) return;
    dispatch(prependIncome(await saveIncome({ ...data, userId: user.id })));
  }

  async function handleEdit(data: Omit<AddIncomeInput, 'userId'>) {
    if (!user || !editingIncome) return;
    const scope = await askScope(editingIncome, data.amount);
    if (!scope) return;
    const updated = await changeIncome({
      ...data,
      tags: editingIncome.tags,
      userId: user.id,
      id: editingIncome.id,
      previous: editingIncome,
      cardDisplay: { language, category: incomeCategories.find((c) => c.id === data.categoryId) },
      futureTemplateId: scope.futureTemplateId,
    }).catch((error) => { window.alert(t(entryErrorKey(error))); return null; });
    if (!updated) return;
    // Not only «update»: moved from another month, it may be new to the store
    dispatch(prependIncome(updated));
    if (scope.futureTemplateId) setTemplatesVersion((n) => n + 1);
    setEditingIncome(null);
  }

  async function handleDelete(income: SerializableIncome) {
    if (!user || !confirm(t(income.tags.includes('recurring') ? 'income.confirmDeleteRecurring' : 'income.confirmDelete'))) return;
    try {
      await removeIncomeEntry(user.id, income);
      dispatch(removeIncome(income.id));
    } catch (error) { window.alert(t(entryErrorKey(error))); }
  }

  const allFamilyIncomes = familyData?.incomes ?? [];
  const familyIncomes = search.trim()
    ? findEntries(indexFamily(allFamilyIncomes, familyData?.categoryMeta ?? {}, t), search)
    : allFamilyIncomes;
  const familyTotals = groupByCurrency(allFamilyIncomes);
  const personalTotals = groupByCurrency(incomes);
  const visibleTotals = isFamilyView ? familyTotals : personalTotals;
  const groups = groupByDate(found.active ? shown : incomes).sort(([a], [b]) => b.localeCompare(a));

  const formPanel = (
    <IncomeForm
      // Another row opened while the form is: it must not keep the first one's values
      key={editingIncome?.id ?? 'new'}
      initialIncome={editingIncome ?? undefined}
      onSave={editingIncome ? handleEdit : handleAdd}
      onCancel={() => setEditingIncome(null)}
    />
  );

  return (
    <div className="lg:grid lg:grid-cols-3 lg:gap-6 lg:items-start">

      {/* ── List column ── */}
      <div className={cn('lg:col-span-2 flex flex-col', formOpen && 'hidden lg:flex')}>

        {/* First on the page, so it stays in place when results replace the month */}
        <SearchField className="mx-4 my-2 lg:hidden" />
        {found.active ? (
          <SearchSummary kind="income" found={found.incomes} other={found.expenses.length}
            loading={found.loading} failed={found.failed} onRetry={found.retry} />
        ) : (
        /* Header — architectural */
        <div className="px-4 pt-6 pb-4 lg:px-0 lg:pt-0" style={{ borderBottom: '2px solid hsl(var(--foreground))', background: 'hsl(var(--card))' }}>
          <p style={{ fontSize: 10, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'hsl(var(--muted-foreground))', marginBottom: 8 }}>
            {format(parseISO(selectedMonth + '-01'), 'LLLL yyyy', { locale: dfLocale })}
          </p>
          <div style={{ fontSize: visibleTotals.length > 1 ? 26 : 44, fontWeight: 900, letterSpacing: '-0.04em', lineHeight: 1.05, color: '#18A957' }}>
            {visibleTotals.length > 0
              ? formatCurrencyTotals(visibleTotals, { sign: '+', fallback: currency })
              : formatAmount(0, currency)}
          </div>
        </div>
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

        {!found.active && (
          <MonthBar currentMonth={currentMonth} lastMonth={lastMonth} selected={selectedMonth}
            onSelect={(m) => { setSelectedMonth(m); dispatch(setEntrySearch('')); }} />
        )}
        {isFamilyView && search.trim() && (
          <p className="px-4 pt-2 text-sm text-muted-foreground lg:px-0">{t('search.familyMonth')}</p>
        )}

        {!isFamilyView && !found.active && failed && <MonthLoadFailed partial={incomes.length > 0} onRetry={retry} />}

        {/* Loading */}
        {(isFamilyView ? familyLoading : loading && !found.active) && (
          <div className="flex justify-center py-16">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
          </div>
        )}

        {/* Empty state */}
        {!isFamilyView && !found.active && !loading && !failed && incomes.length === 0 && (
          <div className="flex flex-col items-center py-16 px-8 text-center">
            <p className="text-4xl mb-3">💰</p>
            <p className="font-medium">{t('income.noIncome')}</p>
          </div>
        )}

        {/* Income groups */}
        {!isFamilyView && (found.active || !loading) && groups.length > 0 && (
          <div className="flex flex-col pb-4">
            {groups.map(([day, items]) => {
              const dayTotals = groupByCurrency(items);
              return (
                <div key={day} className="border-b border-border/30">
                  <div className="flex items-center justify-between px-4 py-2 lg:px-0" style={{ background: 'hsl(var(--muted)/0.4)' }}>
                    <span style={{ fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase', fontWeight: 800, color: 'hsl(var(--muted-foreground))' }}>
                      {dayLabel(day, t, dfLocale, found.active)}
                    </span>
                    <span style={{ fontSize: 10, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: '#18A957' }}>
                      {formatCurrencyTotals(dayTotals, { sign: '+', fallback: currency })}
                    </span>
                  </div>
                  <div className="divide-y divide-border/20">
                    {items.map((i) => (
                      <IncomeCard
                        key={i.id}
                        income={i}
                        onEdit={() => {
                          if (window.innerWidth < 1024) router.push(`/income/${i.id}`);
                          else setEditingIncome(i);
                        }}
                        onDelete={() => handleDelete(i)}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
            {found.active && <ShowMore hidden={hidden} onClick={showMore} />}
          </div>
        )}

        {!isFamilyView && !found.active && isCurrentMonth && <RecurringIncomeSection key={templatesVersion} />}

        {/* Family income groups */}
        {isFamilyView && !familyLoading && (
          <FamilyLoadNotice
            failedMemberIds={familyData?.failedMemberIds ?? []}
            members={members}
            failedEntirely={familyFailed}
            onRetry={() => setFamilyReload((n) => n + 1)}
          />
        )}
        {isFamilyView && !familyLoading && !familyFailed && familyIncomes.length === 0 && (
          <div className="flex flex-col items-center py-16 px-8 text-center">
            <p className="text-4xl mb-3">👨‍👩‍👧</p>
            <p className="font-medium">{t(search.trim() && allFamilyIncomes.length > 0 ? 'search.noIncome' : 'income.familyEmpty')}</p>
          </div>
        )}
        {isFamilyView && !familyLoading && familyIncomes.length > 0 && (
          <div className="flex flex-col pb-4">
            {groupByDate(familyIncomes).map(([day, items]) => {
              const rows = items as FamilyIncome[];
              // Per-currency day total — members may earn in different currencies
              const dayTotals = groupByCurrency(rows);
              return (
                <div key={day} className="border-b border-border/30">
                  <div className="flex items-center justify-between px-4 py-2 lg:px-0" style={{ background: 'hsl(var(--muted)/0.4)' }}>
                    <span style={{ fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase', fontWeight: 800, color: 'hsl(var(--muted-foreground))' }}>
                      {dayLabel(day, t, dfLocale)}
                    </span>
                    <span style={{ fontSize: 10, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: '#18A957' }}>
                      {formatCurrencyTotals(dayTotals, { sign: '+', fallback: currency })}
                    </span>
                  </div>
                  <div className="divide-y divide-border/20">
                    {rows.map((i) => {
                      const meta = familyData?.categoryMeta[`${i.memberId}|${i.categoryId}`];
                      const isMine = i.memberId === user?.id;
                      return (
                        <div key={`${i.memberId}-${i.id}`} className="flex items-center gap-3 px-4 py-3 lg:px-0">
                          <StickerIcon icon={meta?.icon ?? 'cash'} color={meta?.color ?? '#18A957'} className="h-9 w-9 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-foreground truncate">
                              {i.comment || (meta ? t.cat(meta.name) : t('nav.income'))}
                            </p>
                            <p className="text-xs text-muted-foreground truncate">
                              {meta ? t.cat(meta.name) : '—'} · <span style={{ color: memberColorMap[i.memberId] }}>●</span> <span style={{ color: memberColorMap[i.memberId], fontWeight: 700 }}>{isMine ? t('expenses.you') : i.memberName}</span>
                            </p>
                          </div>
                          <span className="text-sm font-extrabold tabular-nums" style={{ color: '#18A957' }}>+{formatAmount(i.amount, i.currency)}</span>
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

      {/* ── Right column / Form ── */}
      <div>
        {/* Desktop sidebar */}
        <div className="hidden lg:block sticky top-6">
          {formOpen ? (
            <div className="rounded-2xl border border-border bg-card overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 border-b border-border">
                <h2 className="font-semibold text-sm">
                  {editingIncome ? t('income.editTitle') : t('income.title')}
                </h2>
                <button
                  onClick={() => setEditingIncome(null)}
                  className="text-muted-foreground text-xs hover:text-foreground"
                >
                  ✕
                </button>
              </div>
              {formPanel}
            </div>
          ) : null}
        </div>
      </div>
      {scopeDialog}

    </div>
  );
}
