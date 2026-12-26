import { describe, it, expect } from 'vitest';
import type { SerializableExpense, SerializableIncome } from '@/shared/types';
import { needsPreviousMonth, recentDays } from '@/features/home/recentDays';
import { syncMonth } from '@/shared/utils/syncMonth';

const NOW = new Date(2026, 11, 2, 10);
const on = (month: number, day: number, hour = 12) => new Date(2026, month - 1, day, hour).toISOString();
const expense = (id: string, date: string, over: Partial<SerializableExpense> = {}) =>
  ({ id, date, amount: 10, currency: 'ILS', createdAt: date, updatedAt: date, splits: [], ...over }) as SerializableExpense;

describe('recentDays', () => {
  it('shows income among the entries but never counts it as spending', () => {
    const [today] = recentDays([expense('e', on(12, 2))], [expense('i', on(12, 2), { amount: 9000 }) as unknown as SerializableIncome], NOW);
    expect(today.entries.map((e) => e.kind).sort()).toEqual(['expense', 'income']);
    expect(today.spent).toEqual([{ currency: 'ILS', total: 10 }]);
  });
  it('puts the entry just recorded on top and leaves tomorrow out', () => {
    const days = recentDays([
      expense('noon', on(12, 2, 12), { createdAt: on(12, 2, 9) }),
      expense('early', on(12, 2, 8), { createdAt: on(12, 2, 8) }),
      expense('tomorrow', on(12, 3)),
    ], [], NOW);
    expect(days.map((d) => d.entries.map((e) => e.entry.id))).toEqual([['noon', 'early']]);
  });
  it('keeps currencies apart and reaches back over the 1st, in whole days', () => {
    const past = Array.from({ length: 9 }, (_, i) => expense(`p${i}`, on(11, 30 - Math.floor(i / 5))));
    const days = recentDays([expense('a', on(12, 1)), expense('b', on(12, 1), { currency: 'USD', amount: 3 }), ...past, expense('older', on(11, 20))], [], NOW);
    expect(days.map((d) => d.day)).toEqual(['2026-12-01', '2026-11-30', '2026-11-29']);
    expect(days[0].spent).toHaveLength(2);
  });
  it('asks for the previous month on the 1st and early in a quiet month', () => {
    expect(needsPreviousMonth(50, new Date(2026, 11, 1))).toBe(true);
    expect(needsPreviousMonth(3, NOW)).toBe(true);
    expect(needsPreviousMonth(8, NOW)).toBe(false);
  });
});

describe('syncMonth', () => {
  const run = (current: SerializableExpense[], list: SerializableExpense[], knownIds: string[]) =>
    syncMonth(current, { month: '2026-12', list, knownIds }).map((e) => `${e.id}:${e.amount}`).sort();
  const a = expense('a', on(12, 1));
  it('adds what another device recorded and removes what it deleted', () => {
    expect(run([a, expense('gone', on(12, 1))], [a, expense('siri', on(12, 2))], ['a', 'gone'])).toEqual(['a:10', 'siri:10']);
  });
  it('respects what happened here while it was reading', () => {
    // «new» was saved and «deleted» removed after the read began; «a» was edited
    const edited = expense('a', on(12, 1), { amount: 99, updatedAt: on(12, 2) });
    expect(run([edited, expense('new', on(12, 2))], [a, expense('deleted', on(12, 1))], ['a', 'deleted'])).toEqual(['a:99', 'new:10']);
  });
  it('leaves other months alone, unless the list means «this month»', () => {
    const nov = [expense('nov', on(11, 5))];
    expect(run(nov, [], ['nov'])).toEqual(['nov:10']);
    expect(syncMonth(nov, { month: '2026-12', list: [a], knownIds: ['nov'], onlyThisMonth: true })).toEqual([a]);
  });
});
