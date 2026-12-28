import { findStandardCategory } from '@/features/categories/utils/libraryLookup';
import { doc, getDoc, updateDoc, deleteField } from 'firebase/firestore';
import { getDb } from '@/shared/lib/firebase';
import { fetchSharedMonthExpenses, fetchSharedExpensesInRange } from '@/features/expenses/services/expensesService';
import { fetchSharedMonthIncome, fetchSharedIncomeInRange } from '@/features/income/services/incomeService';
import { fetchSharedGoals } from '@/features/savings/services/savingsService';
import type { Category, Currency, SavingsGoal, SerializableExpense, SerializableIncome, UserProfile } from '@/shared/types';
import { isConnectionError } from '@/shared/utils/connection';
import { toLocalMonthKey } from '@/shared/utils/dateKey';
import { groupByCurrency, type CurrencyTotal } from '@/features/family/utils/familyCurrency';

export interface FamilyExpense extends SerializableExpense {
  memberId: string;
  memberName: string;
}

export interface FamilyCategoryMeta {
  name: string;
  icon: string;
  color: string;
}

export interface FamilyMonthData {
  expenses: FamilyExpense[];
  categoryMeta: Record<string, FamilyCategoryMeta>;
  /** Members whose entries could not be read: the totals above leave them out. */
  failedMemberIds: string[];
}

/** Member order, not completion order: the notice lists names the same way every load. */
function inMemberOrder(members: UserProfile[], failed: Set<string>): string[] {
  return members.map((m) => m.id).filter((id) => failed.has(id));
}

/** Category ids are only unique per owner, so family metadata is keyed by both. */
export function familyCategoryKey(ownerId: string, categoryId: string) { return `${ownerId}|${categoryId}`; }

/**
 * A family member's category names, resolved one document at a time.
 *
 * The per-document read is not an oversight: `firestore.rules` allows `list`
 * on `categories/{uid}` to the owner ONLY, so a member can `get` a sibling's
 * non-private category but can never enumerate the collection. Each distinct
 * (member, category) pair is read once per load, and nothing is cached across
 * loads: a privacy change or an account switch must not reuse metadata that
 * was authorized for an earlier session.
 */
async function resolveForeignCategories(
  entries: Iterable<[string, string]>,
  type: 'expense' | 'income',
  into: Record<string, FamilyCategoryMeta>,
): Promise<void> {
  await Promise.all([...entries].map(async ([catId, memberId]) => {
    try {
      const snap = await getDoc(doc(getDb(), 'categories', memberId, type, catId));
      if (snap.exists()) {
        const d = snap.data();
        const meta: FamilyCategoryMeta = { name: d.name, icon: d.icon, color: d.color };
        into[familyCategoryKey(memberId, catId)] = meta;
      }
    } catch {
      // A private or inaccessible category keeps its generic UI label.
    }
  }));
}

export interface FamilySpending { expenses: FamilyExpense[]; failedMemberIds: string[] }

/**
 * The month's shared expenses of every member, without looking up category
 * names. Asks the server: offline a plain read answers with whatever this
 * device has seen, even nothing, and that would pass for «nothing spent». Then
 * the known entries are still returned, but their member counts as failed.
 */
export async function fetchFamilySpending(members: UserProfile[], month: string): Promise<FamilySpending> {
  const failed = new Set<string>();
  const perMember = await Promise.all(
    members.map(async (m) => {
      try {
        const list = await fetchSharedMonthExpenses(m.id, month, 'server');
        return list.map((e) => ({ ...e, memberId: m.id, memberName: m.name }));
      } catch (error) {
        // The view still renders the others, but must say the total is partial
        failed.add(m.id);
        if (!isConnectionError(error)) return [] as FamilyExpense[];
        const seen = await fetchSharedMonthExpenses(m.id, month, 'cache').catch(() => []);
        return seen.map((e) => ({ ...e, memberId: m.id, memberName: m.name }));
      }
    }),
  );
  return { expenses: perMember.flat(), failedMemberIds: inMemberOrder(members, failed) };
}

/**
 * Aggregates the month's shared (non-secret) expenses of every family
 * member. Own categories come from Redux; other members' category names
 * are resolved with per-doc reads — security rules deny private ones,
 * which then simply fall back to a generic label in the UI.
 */
export async function fetchFamilyMonthExpenses(
  members: UserProfile[],
  month: string,
  selfId: string,
  selfCategories: Category[],
): Promise<FamilyMonthData> {
  const { expenses: unsorted, failedMemberIds } = await fetchFamilySpending(members, month);
  const expenses = unsorted.sort((a, b) => b.date.localeCompare(a.date));

  const categoryMeta: Record<string, FamilyCategoryMeta> = {};
  for (const c of selfCategories) {
    categoryMeta[familyCategoryKey(selfId, c.id)] = { name: c.name, icon: c.icon, color: c.color };
  }

  // One read per distinct (member, category), not one per row
  const foreign = new Map<string, [string, string]>();
  for (const e of expenses) {
    const key = familyCategoryKey(e.memberId, e.categoryId);
    if (e.memberId !== selfId && !categoryMeta[key]) foreign.set(key, [e.categoryId, e.memberId]);
  }
  await resolveForeignCategories(foreign.values(), 'expense', categoryMeta);

  return { expenses, categoryMeta, failedMemberIds };
}

export interface FamilyIncome extends SerializableIncome {
  memberId: string;
  memberName: string;
}

export interface FamilyIncomeData {
  incomes: FamilyIncome[];
  categoryMeta: Record<string, FamilyCategoryMeta>;
  failedMemberIds: string[];
}

/** Same aggregation as expenses, for the family's non-secret incomes. */
export async function fetchFamilyMonthIncomes(
  members: UserProfile[],
  month: string,
  selfId: string,
  selfIncomeCategories: Category[],
): Promise<FamilyIncomeData> {
  const failed = new Set<string>();
  const perMember = await Promise.all(
    members.map(async (m) => {
      try {
        const list = await fetchSharedMonthIncome(m.id, month);
        return list.map((i) => ({ ...i, memberId: m.id, memberName: m.name }));
      } catch {
        failed.add(m.id);
        return [] as FamilyIncome[];
      }
    }),
  );
  const incomes = perMember.flat().sort((a, b) => b.date.localeCompare(a.date));

  const categoryMeta: Record<string, FamilyCategoryMeta> = {};
  for (const c of selfIncomeCategories) {
    categoryMeta[familyCategoryKey(selfId, c.id)] = { name: c.name, icon: c.icon, color: c.color };
  }
  // One read per distinct (member, category), not one per row
  const foreign = new Map<string, [string, string]>();
  for (const i of incomes) {
    const key = familyCategoryKey(i.memberId, i.categoryId);
    if (i.memberId !== selfId && !categoryMeta[key]) foreign.set(key, [i.categoryId, i.memberId]);
  }
  await resolveForeignCategories(foreign.values(), 'income', categoryMeta);

  return { incomes, categoryMeta, failedMemberIds: inMemberOrder(members, failed) };
}

export interface FamilyGoal extends SavingsGoal {
  memberId: string;
  memberName: string;
}

export interface FamilyGoalsData {
  goals: FamilyGoal[];
  failedMemberIds: string[];
}

/** Savings goals of every family member, with progress. */
export async function fetchFamilyGoals(members: UserProfile[]): Promise<FamilyGoalsData> {
  const failed = new Set<string>();
  const perMember = await Promise.all(
    members.map(async (m) => {
      try {
        const goals = await fetchSharedGoals(m.id);
        return goals.map((g) => ({ ...g, memberId: m.id, memberName: m.name }));
      } catch {
        failed.add(m.id);
        return [] as FamilyGoal[];
      }
    }),
  );
  return { goals: perMember.flat(), failedMemberIds: inMemberOrder(members, failed) };
}

export interface FamilyAnalyticsData {
  byMonth: { name: string; expenses: number; income: number }[];
  byMember: { memberId: string; memberName: string; total: number }[];
  topCategories: { key: string; presetId?: string; name: string; icon: string; color: string; total: number }[];
  totalSpent: number;
  totalIncome: number;
  /** Per-currency spent/income — never summed across currencies. */
  spentByCurrency: CurrencyTotal[];
  incomeByCurrency: CurrencyTotal[];
  /** Currency the breakdowns (byMonth/byMember/topCategories) are computed in. */
  primaryCurrency: Currency;
  /** Other currencies present, shown separately in the stat cards. */
  otherCurrencies: Currency[];
  /** Members with an unreadable expense or income range: every figure leaves them out. */
  failedMemberIds: string[];
}

/**
 * Family analytics over a month range, computed from the same shared
 * (privacy == 'regular') queries as the list views — never from
 * monthlyStats, which include secret entries and would leak their totals.
 * Two range queries per member; category totals merge by category NAME so
 * "Groceries" of different members lands in one bar.
 */
export async function fetchFamilyAnalytics(
  members: UserProfile[],
  monthKeys: string[],
  selfId: string,
  selfCategories: Category[],
  viewerCurrency: Currency,
): Promise<FamilyAnalyticsData> {
  const [fy, fm] = monthKeys[0].split('-').map(Number);
  const [ly, lm] = monthKeys[monthKeys.length - 1].split('-').map(Number);
  const from = new Date(fy, fm - 1, 1);
  const to = new Date(ly, lm, 1);

  const failed = new Set<string>();
  const perMember = await Promise.all(members.map(async (m) => {
    const [expenses, incomes] = await Promise.all([
      fetchSharedExpensesInRange(m.id, from, to).catch(() => { failed.add(m.id); return [] as SerializableExpense[]; }),
      fetchSharedIncomeInRange(m.id, from, to).catch(() => { failed.add(m.id); return [] as SerializableIncome[]; }),
    ]);
    return { member: m, expenses, incomes };
  }));

  const allExpenses = perMember.flatMap((p) => p.expenses);
  const allIncomes = perMember.flatMap((p) => p.incomes);

  // Per-currency totals — the honest headline numbers, never summed across
  // currencies. The comparative breakdowns below are computed in a single
  // primary currency (the largest spend) so bars stay comparable.
  const spentByCurrency = groupByCurrency(allExpenses);
  const incomeByCurrency = groupByCurrency(allIncomes);
  const primaryCurrency = spentByCurrency[0]?.currency ?? incomeByCurrency[0]?.currency ?? viewerCurrency;
  const otherCurrencies = [
    ...new Set([...spentByCurrency, ...incomeByCurrency].map((g) => g.currency)),
  ].filter((c) => c !== primaryCurrency);

  const monthAgg = new Map(monthKeys.map((k) => [k, { name: k.slice(5), expenses: 0, income: 0 }]));
  const byMember: FamilyAnalyticsData['byMember'] = [];
  // By owner AND category: a standard category has one id in every account, and its own name in each
  const catTotals = new Map<string, { total: number; memberId: string; categoryId: string }>();

  for (const { member, expenses, incomes } of perMember) {
    let memberTotal = 0;
    for (const e of expenses) {
      if (e.currency !== primaryCurrency) continue; // breakdowns stay single-currency
      // Bucket by the LOCAL calendar month — e.date is a UTC ISO string, and
      // slicing it shifts entries recorded near local midnight into the
      // wrong month (the range queries themselves are local-time based).
      monthAgg.get(toLocalMonthKey(e.date)) && (monthAgg.get(toLocalMonthKey(e.date))!.expenses += e.amount);
      memberTotal += e.amount;
      const key = familyCategoryKey(member.id, e.categoryId);
      const cur = catTotals.get(key);
      if (cur) cur.total += e.amount;
      else catTotals.set(key, { total: e.amount, memberId: member.id, categoryId: e.categoryId });
    }
    for (const i of incomes) {
      if (i.currency !== primaryCurrency) continue;
      monthAgg.get(toLocalMonthKey(i.date)) && (monthAgg.get(toLocalMonthKey(i.date))!.income += i.amount);
    }
    byMember.push({ memberId: member.id, memberName: member.name, total: memberTotal });
  }
  byMember.sort((a, b) => b.total - a.total);

  const totalSpent = spentByCurrency.find((g) => g.currency === primaryCurrency)?.total ?? 0;
  const totalIncome = incomeByCurrency.find((g) => g.currency === primaryCurrency)?.total ?? 0;

  const meta: Record<string, FamilyCategoryMeta> = {};
  for (const c of selfCategories) meta[familyCategoryKey(selfId, c.id)] = { name: c.name, icon: c.icon, color: c.color };
  await resolveForeignCategories(
    [...catTotals.values()].filter((v) => v.memberId !== selfId).map((v) => [v.categoryId, v.memberId] as [string, string]),
    'expense',
    meta,
  );

  // One bar per name; a standard name counts as the same one in every language
  const byName = new Map<string, { presetId?: string; name: string; icon: string; color: string; total: number }>();
  for (const [categoryKey, v] of catTotals) {
    const m = meta[categoryKey];
    const name = m?.name ?? '—';
    const standard = findStandardCategory('expense', { id: v.categoryId, name });
    const key = (standard?.name ?? name).toLowerCase();
    const cur = byName.get(key);
    if (cur) {
      cur.total += v.total;
      if (standard && cur.name !== name) cur.name = standard.name; // the screen translates it
    } else byName.set(key, { presetId: standard?.id, name, icon: m?.icon ?? 'box', color: m?.color ?? '#8AA9D6', total: v.total });
  }
  const topCategories = [...byName.entries()]
    .map(([key, v]) => ({ key, ...v }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 6);

  return {
    byMonth: [...monthAgg.values()], byMember, topCategories, totalSpent, totalIncome,
    spentByCurrency, incomeByCurrency, primaryCurrency, otherCurrencies,
    failedMemberIds: inMemberOrder(members, failed),
  };
}

/**
 * Sets or clears the caller's emoji reaction on a family member's expense.
 * Security rules restrict cross-user updates to the reactions field only.
 */
export async function setExpenseReaction(
  ownerId: string,
  expenseId: string,
  reactorId: string,
  emoji: string | null,
): Promise<void> {
  await updateDoc(doc(getDb(), 'expenses', ownerId, 'items', expenseId), {
    [`reactions.${reactorId}`]: emoji ?? deleteField(),
  });
}
