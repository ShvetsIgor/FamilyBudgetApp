/**
 * Another member's category names cost one document read each (rules forbid
 * listing them). That must be one read per distinct (member, category) — not
 * one per row — and two members' identical category ids stay separate.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  reads: [] as string[],
  names: {} as Record<string, string>,
  expenses: {} as Record<string, { id: string; categoryId: string; date: string }[]>,
  incomes: {} as Record<string, { id: string; categoryId: string; date: string }[]>,
}));

vi.mock('@/shared/lib/firebase', () => ({ getDb: () => ({}) }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...parts: string[]) => parts.join('/'),
  getDoc: async (path: string) => {
    m.reads.push(path);
    const [, owner, , id] = path.split('/');
    return { exists: () => true, data: () => ({ name: m.names[`${owner}:${id}`] ?? `${owner}:${id}`, icon: 'cart', color: '#fff' }) };
  },
  updateDoc: vi.fn(), deleteField: vi.fn(),
}));
vi.mock('@/features/expenses/services/expensesService', () => ({
  fetchSharedMonthExpenses: async (uid: string) => m.expenses[uid] ?? [],
  fetchSharedExpensesInRange: async (uid: string) => (m.expenses[uid] ?? []).map((e) => ({ ...e, amount: 10, currency: 'ILS' })),
}));
vi.mock('@/features/income/services/incomeService', () => ({
  fetchSharedMonthIncome: async (uid: string) => m.incomes[uid] ?? [],
  fetchSharedIncomeInRange: async () => [],
}));
vi.mock('@/features/savings/services/savingsService', () => ({ fetchSharedGoals: vi.fn() }));

import { fetchFamilyAnalytics, fetchFamilyMonthExpenses, fetchFamilyMonthIncomes } from '@/features/family/services/familyBudgetService';
import type { UserProfile } from '@/shared/types';

const members = [
  { id: 'me', name: 'Me' }, { id: 'alice', name: 'Alice' }, { id: 'bob', name: 'Bob' },
] as UserProfile[];

function rows(categoryIds: string[]) {
  return categoryIds.map((categoryId, i) => ({ id: `${categoryId}-${i}`, categoryId, date: `2026-09-${String(10 + i).padStart(2, '0')}` }));
}

beforeEach(() => {
  m.reads = [];
  m.names = {};
  m.expenses = { me: rows(['food']), alice: rows(['food', 'food', 'food', 'fuel', 'food']), bob: rows(['food', 'food']) };
  m.incomes = { alice: rows(['salary', 'salary', 'salary']), bob: rows(['salary']) };
});

describe('family category metadata', () => {
  it('reads each foreign (member, category) once for expenses', async () => {
    const data = await fetchFamilyMonthExpenses(members, '2026-09', 'me', [
      { id: 'food', name: 'My food', icon: 'cart', color: '#000' },
    ] as never);

    expect(m.reads.sort()).toEqual([
      'categories/alice/expense/food', 'categories/alice/expense/fuel', 'categories/bob/expense/food',
    ]);
    expect(data.categoryMeta['me|food']?.name).toBe('My food');
    expect(data.categoryMeta['alice|food']?.name).toBe('alice:food');
    expect(data.categoryMeta['bob|food']?.name).toBe('bob:food');
  });

  it('reads each foreign (member, category) once for incomes', async () => {
    const data = await fetchFamilyMonthIncomes(members, '2026-09', 'me', []);

    expect(m.reads.sort()).toEqual(['categories/alice/income/salary', 'categories/bob/income/salary']);
    expect(data.categoryMeta['alice|salary']?.name).toBe('alice:salary');
    expect(data.categoryMeta['bob|salary']?.name).toBe('bob:salary');
  });

  it('names each member’s categories as that member does in the family report', async () => {
    const report = await fetchFamilyAnalytics(members, ['2026-09'], 'me', [
      { id: 'food', name: 'My food', icon: 'cart', color: '#000' },
    ] as never, 'ILS');
    // One standard id, three names: neither merged nor shown under the viewer's
    expect(Object.fromEntries(report.topCategories.map((c) => [c.name, c.total])))
      .toEqual({ 'alice:food': 40, 'bob:food': 20, 'My food': 10, 'alice:fuel': 10 });
  });

  it('keeps one bar for a standard category stored in two languages', async () => {
    m.names = { 'alice:food': 'Продукты', 'bob:food': 'Groceries' };
    const report = await fetchFamilyAnalytics(members, ['2026-09'], 'me', [
      { id: 'food', name: 'My food', icon: 'cart', color: '#000' },
    ] as never, 'ILS');
    expect(report.topCategories[0]).toMatchObject({ presetId: 'groceries', name: 'Groceries', total: 60 });
    expect(report.topCategories.map((c) => c.name)).toEqual(['Groceries', 'My food', 'alice:fuel']);
  });
});
