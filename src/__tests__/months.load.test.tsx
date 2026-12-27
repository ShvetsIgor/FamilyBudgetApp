import { expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useMonthLoad } from '@/shared/hooks/useMonthLoad';
import { recentDays } from '@/features/home/recentDays';
import expensesReducer, { syncMonthExpenses } from '@/features/expenses/store/expensesSlice';
import incomeReducer, { syncMonthIncome } from '@/features/income/store/incomeSlice';
import type { SerializableExpense, SerializableIncome } from '@/shared/types';

function deferred() {
  const calls = new Map<string, { resolve: () => void; reject: (e: Error) => void }>();
  const load = vi.fn((_uid: string, month: string, source: string) => source === 'cache' ? Promise.resolve()
    : new Promise<void>((resolve, reject) => { calls.set(month, { resolve, reject }); }));
  return { load, settle: (month: string, ok: boolean) => act(async () => { if (ok) calls.get(month)!.resolve(); else calls.get(month)!.reject(new Error('x')); }) };
}

it('never hangs or mixes months when replies cross and some fail', async () => {
  const { load, settle } = deferred();
  const { result, rerender } = renderHook(({ month }: { month: string | null }) => useMonthLoad('u', month, load), { initialProps: { month: '2026-11' as string | null } });
  expect(result.current.loading).toBe(true);
  rerender({ month: '2026-10' });
  await settle('2026-10', false);
  expect(result.current).toMatchObject({ loading: false, failed: true });
  await settle('2026-11', true);
  expect(result.current).toMatchObject({ loading: false, failed: true });
  act(() => result.current.retry());
  expect(result.current.loading).toBe(true);
  await settle('2026-10', true);
  expect(result.current).toMatchObject({ loading: false, failed: false });
  rerender({ month: '2026-11' });
  expect(result.current).toMatchObject({ loading: false, failed: false });
  expect(load.mock.calls.filter(([, , source]) => source === 'server')).toHaveLength(3); // a month already read is not read again
  rerender({ month: null });
  expect(result.current).toMatchObject({ loading: false, failed: false });
});

it('reads the open month again when the connection returns, without a spinner', async () => {
  const load = vi.fn(async () => {});
  const { result } = renderHook(() => useMonthLoad('u', '2026-10', load));
  await waitFor(() => expect(result.current.loading).toBe(false));
  await act(async () => { window.dispatchEvent(new Event('online')); });
  expect(load).toHaveBeenCalledTimes(2);
  expect(result.current.loading).toBe(false);
});

it('another month put in the store does not pass for the current one being loaded', () => {
  const payload = { month: '2026-03', list: [], knownIds: [], otherMonth: true };
  expect(expensesReducer(undefined, syncMonthExpenses(payload)).status).toBe('idle');
  expect(incomeReducer(undefined, syncMonthIncome(payload)).status).toBe('idle');
  expect(incomeReducer(undefined, syncMonthIncome({ ...payload, otherMonth: false })).status).toBe('ready');
});

it('Home does not jump back to a month opened on another screen', () => {
  const on = (id: string, date: Date) => ({ id, amount: 1, currency: 'ILS', date: date.toISOString(), createdAt: date.toISOString() }) as SerializableExpense;
  const days = recentDays([on('dec', new Date(2026, 11, 30, 12)), on('mar', new Date(2026, 2, 15, 12))], [], new Date(2027, 0, 2, 12));
  expect(days.map((d) => d.day)).toEqual(['2026-12-30']);
});

it('the first load of this month keeps another month that is already open', () => {
  const income = (id: string, date: Date) => ({ id, date: date.toISOString(), updatedAt: date.toISOString() }) as SerializableIncome;
  const november = income('nov', new Date(2026, 10, 5, 12));
  const opened = incomeReducer(undefined, syncMonthIncome({ month: '2026-11', list: [november], knownIds: [], otherMonth: true }));
  const loaded = incomeReducer(opened, syncMonthIncome({ month: '2026-12', list: [income('dec', new Date(2026, 11, 5, 12))], knownIds: [] }));
  expect(loaded.list.map((i) => i.id).sort()).toEqual(['dec', 'nov']);
  expect(loaded.status).toBe('ready');
});

it('what only this device holds is added, but proves nothing about the rest of the month', () => {
  const entry = (id: string) => ({ id, date: new Date(2026, 11, 30, 12).toISOString(), updatedAt: '' }) as SerializableExpense;
  const store = expensesReducer(undefined, { type: 'expenses/prependExpense', payload: entry('justSaved') });
  const after = expensesReducer(store, syncMonthExpenses({ month: '2026-12', list: [entry('cached')], knownIds: ['justSaved'], partial: true }));
  expect(after.list.map((e) => e.id).sort()).toEqual(['cached', 'justSaved']);
  expect(after).toMatchObject({ status: 'idle', loadedMonths: [] });
});
