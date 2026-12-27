import { groupByCurrency, type CurrencyTotal } from '@/shared/utils/currencyTotals';
import type { Currency, FamilyBudget } from '@/shared/types';

const CURRENCIES: readonly Currency[] = ['ILS', 'USD', 'CAD', 'RUB'];
const isAmount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** What the family document holds, or null when no usable limit is set. */
export function readFamilyBudget(raw: unknown): FamilyBudget | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { mode, currency, amount, members } = raw as Record<string, unknown>;
  if ((mode !== 'shared' && mode !== 'perMember') || !CURRENCIES.includes(currency as Currency)) return null;
  const budget: FamilyBudget = {
    mode, currency: currency as Currency, amount: isAmount(amount) ? amount : 0,
    members: Object.fromEntries(Object.entries(members ?? {}).filter(([, limit]) => isAmount(limit))) as Record<string, number>,
  };
  return isLimitSet(budget) ? budget : null;
}

export function isLimitSet({ mode, amount, members }: Pick<FamilyBudget, 'mode' | 'amount' | 'members'>): boolean {
  return mode === 'shared' ? amount > 0 : Object.values(members).some((limit) => limit > 0);
}

export interface FamilyLimitRow {
  /** Absent on the single row of a shared limit */
  memberId?: string;
  spent: number;
  /** 0 = this member has no limit */
  limit: number;
}

/**
 * Spending next to the limit it counts towards. Only the limit's own currency
 * is compared: there is no rate to turn the rest into it, so it is returned
 * separately. `expenses` hold shared entries only; hidden ones are not known here.
 */
export function familyLimitRows(
  budget: FamilyBudget,
  memberIds: string[],
  expenses: { memberId: string; amount: number; currency: Currency }[],
): { rows: FamilyLimitRow[]; others: CurrencyTotal[] } {
  const own = expenses.filter((e) => e.currency === budget.currency);
  const spentBy = (list: typeof own) => list.reduce((sum, e) => sum + e.amount, 0);
  return {
    rows: budget.mode === 'shared'
      ? [{ spent: spentBy(own), limit: budget.amount }]
      : memberIds.map((memberId) => ({
        memberId, spent: spentBy(own.filter((e) => e.memberId === memberId)), limit: budget.members[memberId] ?? 0,
      })),
    others: groupByCurrency(expenses.filter((e) => e.currency !== budget.currency)),
  };
}
