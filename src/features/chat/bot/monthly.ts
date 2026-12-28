import { format, parseISO, subMonths } from 'date-fns';
import { store } from '@/store/store';
import { addNotification } from '@/features/notifications/store/notificationsSlice';
import { isAppManagedSavingsCategory } from '@/features/categories/policy/categoryPolicy';
import { fetchMonthStats, foreignTotals, toOwnCurrency, type MonthStats } from '@/features/stats/services/statsService';
import type { Category, Currency } from '@/shared/types';
import { formatAmount } from '@/shared/utils/currency';
import { toLocalMonthKey } from '@/shared/utils/dateKey';
import { fetchRecurringIncome } from '@/features/income/services/recurringIncomeService';
import { getDateFnsLocale } from '@/shared/utils/dateLocale';
import { makeT } from '@/shared/utils/makeT';

/** Later than this the finished month is old news. */
const LAST_DAY = 10;
/** «Usual» is the average of this many months before it. */
const USUAL_MONTHS = 3;
/** A difference smaller than this is how months normally differ. */
const SAME = 0.05;
const MAX_CATEGORIES = 2;

const storageKey = (userId: string) => `month_summary_${userId}`;

/** The month to sum up now, or null when it is too late or was done. */
export function dueMonthSummary(userId: string, now: Date): string | null {
  if (now.getDate() > LAST_DAY) return null;
  const month = toLocalMonthKey(subMonths(now, 1));
  try {
    return localStorage.getItem(storageKey(userId)) === month ? null : month;
  } catch {
    return null;
  }
}

function markDone(userId: string, month: string): void {
  try { localStorage.setItem(storageKey(userId), month); } catch { /* told again on the next start */ }
}

/** The finished month and the ones it is compared with, plus one more that shows whether the oldest was a full month. */
export function summaryMonths(month: string): string[] {
  const first = parseISO(`${month}-01`);
  return Array.from({ length: USUAL_MONTHS + 2 }, (_, i) => toLocalMonthKey(subMonths(first, i)));
}

interface SummaryInput {
  /** As `summaryMonths` lists them: the finished month first */
  stats: MonthStats[];
  currency: Currency;
  language: string;
  categories: Category[];
  /** False when a salary of that month is missing: what was left would be wrong */
  incomeKnown?: boolean;
}

/** Null when nothing was recorded in the month. Pure, so the arithmetic can be pinned. */
export function buildMonthSummary({ stats, currency, language, categories, incomeKnown = true }: SummaryInput): { title: string; text: string } | null {
  const t = makeT(language);
  const money = (amount: number) => formatAmount(Math.round(amount), currency);
  const own = stats.map((month) => toOwnCurrency(month, currency));
  const [finished, ...before] = own;
  const foreign = foreignTotals([stats[0]], currency);
  if (finished.totalExpenses <= 0 && foreign.length === 0) return null;

  // Someone's first month usually starts in the middle, so it says nothing about what is usual
  const usualMonths = before.slice(0, USUAL_MONTHS).filter((month, i) => month.totalExpenses > 0 && before[i + 1]?.totalExpenses > 0);
  const usual = (pick: (month: MonthStats) => number) => usualMonths.reduce((sum, month) => sum + pick(month), 0) / usualMonths.length;

  const lines: string[] = [];
  const spent = money(finished.totalExpenses);
  if (usualMonths.length === 0) {
    lines.push(t('monthSummary.spent', { spent }));
  } else {
    const change = finished.totalExpenses / usual((month) => month.totalExpenses) - 1;
    const percent = Math.round(Math.abs(change) * 100);
    lines.push(Math.abs(change) < SAME ? t('monthSummary.spentAsUsual', { spent })
      : t(change > 0 ? 'monthSummary.spentMore' : 'monthSummary.spentLess', { spent, percent }));
  }

  // Money put aside is no reason for concern, and a deleted category has no name to show
  const known = categories.filter((category) => !isAppManagedSavingsCategory(category));
  const rows = known.map((category) => ({ name: t.cat(category.name), amount: finished.byCategory[category.id] ?? 0, id: category.id }));
  const raised = usualMonths.length === 0 ? [] : rows
    .map((row) => ({ ...row, usual: usual((month) => month.byCategory[row.id] ?? 0) }))
    .map((row) => ({ ...row, extra: row.amount - row.usual }))
    // Noticeable for the category itself and for the month as a whole
    .filter((row) => row.extra >= row.usual * 0.2 && row.extra >= finished.totalExpenses * 0.02 && row.extra >= 1)
    .sort((a, b) => b.extra - a.extra);
  if (raised.length > 0) {
    lines.push(t('monthSummary.raised', { list: raised.slice(0, MAX_CATEGORIES).map((row) => `${row.name} +${money(row.extra)}`).join(', ') }));
  } else {
    const top = rows.filter((row) => row.amount >= 1).sort((a, b) => b.amount - a.amount).slice(0, MAX_CATEGORIES);
    if (top.length > 0) lines.push(t('monthSummary.top', { list: top.map((row) => `${row.name} ${money(row.amount)}`).join(', ') }));
  }

  if (incomeKnown && finished.totalIncome > 0) {
    const left = finished.totalIncome - finished.totalExpenses;
    lines.push(t(left >= 0 ? 'monthSummary.left' : 'monthSummary.overspent', { amount: money(Math.abs(left)), income: money(finished.totalIncome) }));
  }
  if (foreign.length > 0) {
    lines.push(t('monthSummary.foreign', { list: foreign.map((item) => formatAmount(item.total, item.currency)).join(', ') }));
  }

  const name = format(parseISO(`${finished.month}-01`), 'LLLL', { locale: getDateFnsLocale(language) });
  return { title: t('monthSummary.title', { month: name }), text: lines.join('\n') };
}

/** Sums the finished month up in the bell. Marks nothing when a read fails: no total beats a wrong one. */
export async function sendMonthSummary(userId: string, month: string): Promise<void> {
  // A salary due while the app was closed is booked on the way back, maybe right now, into that very month
  const salaries = await fetchRecurringIncome(userId);
  const missing = salaries.filter((item) => item.isActive && toLocalMonthKey(item.nextDueDate) <= month);
  // In a removed category it cannot be booked at all, which the bell says separately: that is not worth waiting for
  const bookable = new Set(store.getState().categories.income.filter((category) => !category.archived).map((category) => category.id));
  if (missing.some((item) => bookable.has(item.categoryId))) throw new Error('income-not-booked');
  const stats = await Promise.all(summaryMonths(month).map((key) => fetchMonthStats(userId, key, 'server')));
  const state = store.getState();
  if (state.auth.user?.id !== userId || dueMonthSummary(userId, new Date()) !== month) return;
  const summary = buildMonthSummary({
    stats, currency: state.ui.currency, language: state.ui.language, categories: state.categories.expense, incomeKnown: missing.length === 0,
  });
  markDone(userId, month);
  if (!summary) return;
  store.dispatch(addNotification({ kind: 'monthly', ...summary, data: { month }, createdAt: new Date().toISOString() }));
}
