import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Provider } from 'react-redux';
import { store as appStore } from '@/store/store';
import { findEntries, indexExpenses, indexFamily, indexIncomes, isSearchable, type SearchCatalog } from '@/features/search/entrySearch';
import { useResultLimit } from '@/features/search/useResultLimit';
import { HISTORY_FRESH_MS, loadHistory } from '@/features/search/loadHistory';
import searchReducer from '@/features/search/searchSlice';
import expensesReducer, { markExpensesSecret, prependExpense, removeExpense, setExpenses } from '@/features/expenses/store/expensesSlice';
import incomeReducer from '@/features/income/store/incomeSlice';
import { makeT } from '@/shared/utils/makeT';
import type { AppDispatch, RootState } from '@/store/store';
import type { Category, CategoryFolder, SerializableExpense, SerializableIncome } from '@/shared/types';

const pages = vi.hoisted(() => ({ expenses: vi.fn(), incomes: vi.fn() }));
vi.mock('@/features/expenses/services/expensesService', () => ({ fetchExpensePage: pages.expenses }));
vi.mock('@/features/income/services/incomeService', () => ({ fetchIncomePage: pages.incomes }));

const expense = (id: string, over: Partial<SerializableExpense> = {}) => ({
  id, userId: 'u', amount: 10, currency: 'ILS', categoryId: 'food', splits: [], tags: [], privacy: 'regular', isRecurring: false,
  paymentMethod: 'card', date: '2024-05-01T09:00:00.000Z', createdAt: '2024-05-01T09:00:00.000Z', updatedAt: '2024-05-01T09:00:00.000Z', ...over,
}) as SerializableExpense;
const cat = (id: string, name: string, folderId?: string) => ({ id, name, folderId, icon: 'box', color: '#000' }) as Category;

describe('what an entry is found by', () => {
  const catalog: SearchCatalog = {
    expense: [cat('food', 'Groceries', 'home'), cat('cleaning', 'Чистящие средства')], income: [cat('pay', 'Зарплата')],
    expenseFolders: [{ id: 'home', name: 'Для дома' } as CategoryFolder], incomeFolders: [], language: 'ru', t: makeT('ru'),
  };
  const find = (query: string, ...entries: SerializableExpense[]) => findEntries(indexExpenses(entries, catalog), query).map((e) => e.id);

  it('shop, note, category, folder and the parts of a receipt', () => {
    const entry = expense('a', { store: 'IKEA', comment: 'полка в детскую', splits: [{ categoryId: 'cleaning', amount: 4 }] as SerializableExpense['splits'] });
    for (const query of ['ikea', 'детск', 'groceries', 'для дома', 'чистящие', 'полка ikea']) expect(find(query, entry), query).toEqual(['a']);
    expect(find('ikea диван', entry)).toEqual([]);
  });

  it('another spelling: «ё», the phone’s apostrophe, a known shop in the other alphabet', () => {
    expect(find('елка', expense('a', { comment: 'Ёлка' }))).toEqual(['a']);
    expect(find('mcdonald’s', expense('a', { store: "McDonald's" }))).toEqual(['a']);
    expect(find('шуферсал', expense('a', { store: 'Shufersal' }))).toEqual(['a']);
  });

  it('amounts, however they are written', () => {
    const list = [expense('a', { amount: 45 }), expense('b', { amount: 45.9 }), expense('c', { amount: 145 }), expense('d', { amount: 1500 })];
    expect(find('45', ...list).sort()).toEqual(['a', 'b']);
    expect(find('45,90', ...list)).toEqual(['b']);
    for (const query of ['1500', '1 500', '1,500', '₪1500', '1,500.00', '1 500,00', '+1500', '-₪1,500', '1 500,']) expect(find(query, ...list), query).toEqual(['d']);
  });

  it('incomes, newest first', () => {
    const income = (id: string, date: string) => ({ ...expense(id, { date, categoryId: 'pay' }) }) as unknown as SerializableIncome;
    const index = indexIncomes([income('old', '2024-01-01T00:00:00.000Z'), income('new', '2026-01-01T00:00:00.000Z')], catalog);
    expect(findEntries(index, 'зарплата').map((i) => i.id)).toEqual(['new', 'old']);
  });

  it('numbers in a note are found as they are written', () => {
    const phone = expense('a', { comment: 'iPhone 15 256', amount: 3000 });
    for (const query of ['iphone 15', 'iphone 15 256', '15 256']) expect(find(query, phone), query).toEqual(['a']);
  });

  it('family entries by the same rules, under the name the row shows', () => {
    const entry = { ...expense('a', { amount: 45, store: 'Shufersal' }), memberId: 'm', memberName: 'Dana' };
    const index = indexFamily([entry], { 'm|food': { name: 'Groceries' } }, makeT('ru'));
    for (const query of ['45', makeT('ru').cat('Groceries'), 'groceries', 'dana', 'шуферсал']) expect(findEntries(index, query), query).toHaveLength(1);
    expect(findEntries(index, '46')).toEqual([]);
  });

  it('one letter is not a search yet, one digit is', () => {
    expect(['', ' ', 'к', '₪', '.'].filter(isSearchable)).toEqual([]);
    expect(['ко', '7', 'к 7'].every(isSearchable)).toBe(true);
  });
});

it('long results are cut at the end of a day, never inside one', () => {
  const list = Array.from({ length: 120 }, (_, i) => expense(`e${i}`, { date: new Date(2026, 5, i < 95 ? 20 : i < 105 ? 19 : 18, 12).toISOString() }));
  const wrapper = ({ children }: { children: ReactNode }) => <Provider store={appStore}>{children}</Provider>;
  const first = renderHook(() => useResultLimit('expense', 'q', list), { wrapper });
  expect(first.result.current.shown).toHaveLength(105);
  expect(first.result.current.hidden).toBe(15);
  act(() => first.result.current.showMore());
  first.unmount(); // an opened entry replaces the list; coming back shows as much as before
  expect(renderHook(() => useResultLimit('expense', 'q', list), { wrapper }).result.current.hidden).toBe(0);
  expect(renderHook(() => useResultLimit('expense', 'other', list), { wrapper }).result.current.hidden).toBe(15);
});

describe('reading every month', () => {
  const makeStore = () => configureStore({
    reducer: { expenses: expensesReducer, income: incomeReducer, search: searchReducer, auth: () => ({ user: { id: 'u' }, sessionVersion: 1 }) },
  });
  let store: ReturnType<typeof makeStore>;
  const run = () => loadHistory(store.dispatch as unknown as AppDispatch, store.getState as unknown as () => RootState);
  const ids = () => store.getState().expenses.list.map((e) => e.id).sort();

  beforeEach(() => {
    store = makeStore();
    pages.expenses.mockReset();
    pages.incomes.mockReset().mockResolvedValue({ list: [] });
  });

  it('goes through all pages, once an hour, without claiming the current month is loaded', async () => {
    pages.expenses.mockResolvedValueOnce({ list: [expense('a')], next: 'cursor' }).mockResolvedValueOnce({ list: [expense('b')] });
    await run();
    expect(ids()).toEqual(['a', 'b']);
    expect(pages.expenses).toHaveBeenLastCalledWith('u', 'server', 'cursor');
    expect(store.getState().search.history).toBe('ready');
    expect(store.getState().expenses.status).toBe('idle');
    await run();
    expect(pages.expenses).toHaveBeenCalledTimes(2);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + HISTORY_FRESH_MS + 1);
    pages.expenses.mockResolvedValue({ list: [expense('b')] });
    await run();
    vi.restoreAllMocks();
    expect(ids()).toEqual(['b']); // «a» was deleted on another device
  });

  it('keeps what happened on this device while it was reading', async () => {
    store.dispatch(prependExpense(expense('known')));
    pages.expenses
      .mockImplementationOnce(async () => ({ list: [expense('known'), expense('first')], next: 'cursor' }))
      .mockImplementationOnce(async () => {
        store.dispatch(removeExpense('first'));
        store.dispatch(removeExpense('known'));
        store.dispatch(prependExpense(expense('added', { updatedAt: new Date().toISOString() })));
        return { list: [expense('second')] };
      });
    await run();
    expect(ids()).toEqual(['added', 'second']);
  });

  it('an entry deleted here stays deleted while the server still returns it, also from the cache', async () => {
    store.dispatch(prependExpense(expense('old')));
    pages.expenses.mockImplementation(async (_uid: string, source: string, after?: string) => {
      if (source === 'cache') return { list: [expense('old'), expense('new')] };
      if (after) throw new Error('unavailable');
      store.dispatch(removeExpense('old'));
      return { list: [expense('new')], next: 'cursor' };
    });
    await run();
    expect(ids()).toEqual(['new']);
  });

  it('a cached copy of what was deleted before the search does not come back, an undone deletion does', async () => {
    for (const id of ['gone', 'undone']) { store.dispatch(prependExpense(expense(id))); store.dispatch(removeExpense(id)); }
    store.dispatch(prependExpense(expense('undone')));
    pages.expenses.mockImplementation(async (_uid: string, source: string) => {
      if (source === 'server') throw new Error('unavailable');
      return { list: [expense('gone'), expense('undone')] };
    });
    await run();
    expect(ids()).toEqual(['undone']);
  });

  it('making entries private does not bring back a deleted one', () => {
    store.dispatch(prependExpense(expense('a')));
    store.dispatch(markExpensesSecret(['a', 'gone']));
    expect(store.getState().expenses.list).toMatchObject([{ id: 'a', privacy: 'secret' }]);
    expect(store.getState().expenses.status).toBe('idle');
  });

  it('does not bring entries back after everything was deleted', async () => {
    pages.expenses.mockImplementationOnce(async () => { store.dispatch(setExpenses([])); return { list: [expense('a')], next: 'cursor' }; });
    await run();
    expect(ids()).toEqual([]);
    expect(store.getState().search.history).toBe('idle');
  });

  it('without a connection shows what the device holds, removes nothing and may be tried again', async () => {
    store.dispatch(prependExpense(expense('mine')));
    pages.expenses.mockImplementation(async (_uid: string, source: string) => {
      if (source === 'server') throw new Error('unavailable');
      return { list: [expense('cached')] };
    });
    await run();
    expect(ids()).toEqual(['cached', 'mine']);
    expect(store.getState().search.history).toBe('failed');
    pages.expenses.mockReset().mockResolvedValue({ list: [expense('mine'), expense('cached')] });
    await run();
    expect(store.getState().search.history).toBe('ready');
  });
});
