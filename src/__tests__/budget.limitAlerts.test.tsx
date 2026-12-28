/** A category limit that runs out is told about right after the purchase, and once in the bell. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import type { Category, SerializableExpense, UserProfile } from '@/shared/types';

vi.mock('next/link', () => ({ default: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a> }));

import { store } from '@/store/store';
import { setUser } from '@/features/auth/store/authSlice';
import { setCategories } from '@/features/categories/store/categoriesSlice';
import { prependExpense, removeExpense, setExpenses, setMonthLoaded, updateExpense } from '@/features/expenses/store/expensesSlice';
import { setBudgetLimit, setBudgets } from '@/features/budget/store/budgetSlice';
import { clearNotifications, hydrateNotifications, markAllRead } from '@/features/notifications/store/notificationsSlice';
import { buildEnvelopes } from '@/features/budget/utils/envelopes';
import { limitText, compareLimits, raisedCategoryIds, reachedLimits } from '@/features/budget/utils/limitAlerts';
import { forgetSpending, noteSpending } from '@/features/budget/recentSpending';
import { LimitNotice } from '@/features/budget/components/LimitNotice';
import { useLimitAlerts } from '@/features/budget/hooks/useLimitAlerts';
import { makeT } from '@/shared/utils/makeT';

const cat = (id: string, name: string): Category => ({
  id, name, userId: 'u1', icon: 'box', color: '#111111', isPrivate: false, order: 0, type: 'expense',
});
const CATS = [cat('cafe', 'Cafe corner'), cat('food', 'Food shop')];
const spend = (id: string, amount: number, extra: Partial<SerializableExpense> = {}): SerializableExpense => ({
  id, userId: 'u1', amount, currency: 'ILS', categoryId: 'cafe', date: '2026-12-15T12:00:00', paymentMethod: 'card',
  tags: [], privacy: 'regular', splits: [], isRecurring: false, createdAt: '', updatedAt: '', ...extra,
});
const reach = (list: SerializableExpense[], limits: Record<string, number>) =>
  reachedLimits(buildEnvelopes(list, limits, CATS, '2026-12', 'ILS'));

describe('which limits are worth a word', () => {
  it('starts at 85% and tells used up from exceeded', () => {
    expect(reach([spend('a', 509)], { cafe: 600 })).toEqual([]);
    expect(reach([spend('a', 510)], { cafe: 600 })).toMatchObject([{ left: 90, level: 85 }]);
    expect(reach([spend('a', 600)], { cafe: 600 })).toMatchObject([{ left: 0, level: 100 }]);
    expect(reach([spend('a', 0.1), spend('b', 0.2)], { cafe: 0.3 })).toMatchObject([{ left: 0, level: 100 }]);
  });

  it('counts this month and the account currency only', () => {
    const list = [spend('a', 500), spend('usd', 300, { currency: 'USD' }), spend('nov', 300, { date: '2026-11-30T12:00:00' })];
    expect(reach(list, { cafe: 600 })).toEqual([]);
  });

  it('says it in plain words', () => {
    const t = makeT('ru');
    const say = (spent: number) => limitText(t, reach([spend('a', spent)], { cafe: 600 })[0], 'ILS').replace(/\u202F/g, ' ');
    expect(say(560)).toBe('Cafe corner: осталось ₪ 40 из ₪ 600');
    expect(say(600)).toBe('Cafe corner: лимит ₪ 600 исчерпан');
    expect(say(625.5)).toBe('Cafe corner: лимит ₪ 600 превышен на ₪ 25.5');
  });
});

describe('the bell', () => {
  it('tells once at 85% and once at 100%, again next month and after the limit was changed', () => {
    const at = (spent: number, limit = 600) => reach([spend('a', spent)], { cafe: limit });
    const first = compareLimits(null, '2026-12', at(550));
    expect(first.fresh).toBe(true);
    expect(compareLimits(first.marks, '2026-12', at(560)).fresh).toBe(false);
    const second = compareLimits(first.marks, '2026-12', at(700));
    expect(second.fresh).toBe(true);
    const corrected = compareLimits(second.marks, '2026-12', at(550));
    expect(corrected.fresh).toBe(false);
    expect(compareLimits(corrected.marks, '2026-12', at(700)).fresh).toBe(true); // this time for real
    expect(compareLimits(second.marks, '2026-12', at(700, 800)).fresh).toBe(true);
    expect(compareLimits(second.marks, '2027-01', at(700)).fresh).toBe(true);
  });
});

describe('what a save adds to', () => {
  const split = { splits: [{ categoryId: 'food', amount: 30 }] };
  it('names the parts of a receipt and its remainder', () => {
    expect(raisedCategoryIds(spend('a', 50, split)).sort()).toEqual(['cafe', 'food']);
    expect(raisedCategoryIds(spend('a', 30, split))).toEqual(['food']);
  });
  it('is nothing for an edited note or a smaller amount, and all of it for another month', () => {
    expect(raisedCategoryIds(spend('a', 50, { comment: 'x' }), spend('a', 50))).toEqual([]);
    expect(raisedCategoryIds(spend('a', 40), spend('a', 50))).toEqual([]);
    expect(raisedCategoryIds(spend('a', 60), spend('a', 50))).toEqual(['cafe']);
    expect(raisedCategoryIds(spend('a', 50), spend('a', 50, { date: '2026-11-02T12:00:00' }))).toEqual(['cafe']);
  });
});

describe('on the screen', () => {
  function Shell() { useLimitAlerts(); return <LimitNotice />; }
  const bell = () => store.getState().notifications.items.filter((n) => n.kind === 'limit');
  const record = (entry: SerializableExpense) => act(() => { noteSpending(entry); store.dispatch(prependExpense(entry)); });

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(2026, 11, 20, 12) });
    localStorage.clear();
    store.dispatch(setUser(null));
    store.dispatch(setUser({ id: 'u1', name: 'A', email: 'a@x.com', currency: 'ILS', language: 'en', theme: 'mist', accountType: 'personal' } as UserProfile));
    store.dispatch(hydrateNotifications('u1'));
    store.dispatch(setCategories({ type: 'expense', categories: CATS }));
    store.dispatch(setExpenses([spend('old', 500)]));
    store.dispatch(setBudgets({ cafe: 600, food: 1000 }));
    store.dispatch(setMonthLoaded({ month: '2026-12', complete: true }));
  });
  afterEach(() => { act(() => { forgetSpending(); }); vi.useRealTimers(); });
  const show = () => render(<Provider store={store}><Shell /></Provider>);

  it('speaks after the purchase that brings the limit near, then leaves; the bell keeps it', () => {
    show();
    expect(screen.queryByTestId('limit-notice')).toBeNull();
    record(spend('new', 60));
    expect(screen.getByTestId('limit-notice')).toHaveTextContent(/Cafe corner: ₪\s40 left of ₪\s600/);
    act(() => { vi.advanceTimersByTime(12_000); });
    expect(screen.queryByTestId('limit-notice')).toBeNull();
    expect(bell()).toHaveLength(1);
    record(spend('more', 5));
    expect(screen.getByTestId('limit-notice')).toHaveTextContent('35');
    expect(bell()).toHaveLength(1);
  });

  it('follows an undone or corrected entry', () => {
    show();
    record(spend('new', 60));
    act(() => { store.dispatch(updateExpense(spend('new', 130))); });
    expect(screen.getByTestId('limit-notice')).toHaveTextContent(/over the ₪\s600 limit by ₪\s30/);
    act(() => { store.dispatch(removeExpense('new')); });
    expect(screen.queryByTestId('limit-notice')).toBeNull();
  });

  it('the bell forgets a mistyped amount that was taken back, and still tells about a real one', () => {
    show();
    record(spend('typo', 2500));
    expect(bell()[0].text).toMatch(/over the ₪\s600 limit/);
    act(() => { store.dispatch(removeExpense('typo')); });
    expect(bell()).toHaveLength(0);
    act(() => { store.dispatch(prependExpense(spend('siri', 150))); });
    expect(bell()).toHaveLength(1);
    expect(bell()[0]).toMatchObject({ read: false, text: expect.stringMatching(/by ₪\s50/) });
    // Read, it keeps up with the spending without calling again
    act(() => { store.dispatch(markAllRead()); store.dispatch(prependExpense(spend('siri2', 10))); });
    expect(bell()[0]).toMatchObject({ read: true, text: expect.stringMatching(/by ₪\s60/) });
    // A re-read of the same month writes nothing: another tab may have stored more meanwhile
    localStorage.setItem('app_notifications_u1', 'from another tab');
    act(() => { store.dispatch(setExpenses([...store.getState().expenses.list])); });
    expect(localStorage.getItem('app_notifications_u1')).toBe('from another tab');
    // Cleared away, it does not return by itself
    act(() => { store.dispatch(clearNotifications()); store.dispatch(prependExpense(spend('siri3', 10))); });
    expect(bell()).toHaveLength(0);
  });

  it('does not answer a purchase the limit does not count', () => {
    show();
    act(() => { store.dispatch(prependExpense(spend('siri', 60))); });
    record(spend('usd', 30, { currency: 'USD' }));
    record(spend('nov', 30, { date: '2026-11-30T12:00:00' }));
    expect(screen.queryByTestId('limit-notice')).toBeNull();
  });

  it('says nothing about a purchase in another category, and closes by a tap', () => {
    show();
    act(() => { store.dispatch(prependExpense(spend('siri', 90))); }); // came from elsewhere: the bell only
    expect(bell()).toHaveLength(1);
    record(spend('food', 20, { categoryId: 'food' }));
    expect(screen.queryByTestId('limit-notice')).toBeNull();
    record(spend('new', 1));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('limit-notice')).toBeNull();
  });

  it('waits for the whole month, and tells about several limits in one notification', () => {
    store.dispatch(setUser(null));
    store.dispatch(setUser({ id: 'u1', name: 'A', email: 'a@x.com', currency: 'ILS', language: 'en' } as UserProfile));
    store.dispatch(setCategories({ type: 'expense', categories: CATS }));
    store.dispatch(setBudgets({ cafe: 100, food: 100 }));
    show();
    record(spend('one', 95));
    record(spend('two', 120, { categoryId: 'food' }));
    expect(screen.queryByTestId('limit-notice')).toBeNull();
    act(() => { store.dispatch(setMonthLoaded({ month: '2026-12', complete: false })); }); // offline: only what the device has seen
    expect(screen.queryByTestId('limit-notice')).toBeNull();
    expect(bell()).toHaveLength(0);
    act(() => { store.dispatch(setMonthLoaded({ month: '2026-12', complete: true })); });
    expect(screen.getByTestId('limit-notice').textContent).toMatch(/Food shop.*Cafe corner/);
    expect(bell()).toHaveLength(1);
    expect(bell()[0].text.split('\n')).toHaveLength(2);
    act(() => { store.dispatch(setBudgetLimit({ categoryId: 'food', limit: 500 })); });
    expect(screen.getByTestId('limit-notice')).not.toHaveTextContent('Food shop');
  });
});
