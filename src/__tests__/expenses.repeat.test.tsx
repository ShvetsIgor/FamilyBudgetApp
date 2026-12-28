/** «Repeat today»: the same purchase again, never a copy of a bill or a contribution. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import type { Category, SerializableExpense, UserProfile } from '@/shared/types';

const f = vi.hoisted(() => ({ saveExpense: vi.fn(), removeExpenseEntry: vi.fn(), recordSavedCard: vi.fn() }));
vi.mock('@/features/outbox/entries', async (original) => ({ ...(await original<object>()), saveExpense: f.saveExpense, removeExpenseEntry: f.removeExpenseEntry }));
vi.mock('@/features/chat/services/savedCardService', () => ({ recordSavedCard: f.recordSavedCard }));
vi.mock('next/link', () => ({ default: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a> }));

import { store } from '@/store/store';
import { setUser } from '@/features/auth/store/authSlice';
import { setCategories } from '@/features/categories/store/categoriesSlice';
import { removeExpense } from '@/features/expenses/store/expensesSlice';
import { canRepeatExpense, repeatedExpenseInput } from '@/features/expenses/utils/repeatExpense';
import { RepeatExpense } from '@/features/expenses/components/RepeatExpense';

const cat = (id: string, extra: Partial<Category> = {}): Category => ({
  id, name: id, userId: 'u1', icon: 'box', color: '#111111', isPrivate: false, order: 0, type: 'expense', ...extra,
});
const CATS = [cat('cafe'), cat('food'), cat('gone', { archived: true }), cat('mine', { isPrivate: true })];
const coffee = (extra: Partial<SerializableExpense> = {}): SerializableExpense => ({
  id: 'old', userId: 'u1', amount: 18, currency: 'ILS', categoryId: 'cafe', date: '2026-11-02T12:00:00', paymentMethod: 'cash',
  store: 'Aroma', comment: 'big', tags: ['work'], privacy: 'regular', splits: [], isRecurring: false, createdAt: '', updatedAt: '', ...extra,
});

describe('what may be repeated', () => {
  it('is an ordinary purchase in categories that still exist', () => {
    expect(canRepeatExpense(coffee(), CATS)).toBe(true);
    expect(canRepeatExpense(coffee({ pending: 'waiting' }), CATS)).toBe(true);
    for (const extra of [
      { recurringId: 'r' }, { isRecurring: true }, { goalId: 'g' }, { tags: ['savings'] }, { pending: 'refused' as const },
      { categoryId: 'gone' }, { categoryId: 'unknown' }, { splits: [{ categoryId: 'gone', amount: 3 }] },
    ]) expect(canRepeatExpense(coffee(extra), CATS), JSON.stringify(extra)).toBe(false);
  });

  it('keeps everything but the day, and hides what is private by now', () => {
    const now = new Date(2026, 11, 29, 9);
    const input = repeatedExpenseInput(coffee({ splits: [{ categoryId: 'food', amount: 5 }] }), CATS, 'u1', now);
    expect(input).toEqual({
      userId: 'u1', amount: 18, currency: 'ILS', categoryId: 'cafe', paymentMethod: 'cash', date: now, store: 'Aroma', comment: 'big',
      storeId: undefined, storeGroup: undefined, tags: ['work'], splits: [{ categoryId: 'food', amount: 5 }], privacy: 'regular',
    });
    expect(repeatedExpenseInput(coffee({ categoryId: 'mine' }), CATS, 'u1', now).privacy).toBe('secret');
    expect(repeatedExpenseInput(coffee({ privacy: 'secret' }), CATS, 'u1', now).privacy).toBe('secret');
  });
});

describe('the button', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    f.recordSavedCard.mockResolvedValue(undefined);
    f.removeExpenseEntry.mockResolvedValue({});
    f.saveExpense.mockImplementation(async ({ operationId, date, ...input }) => ({ ...coffee(), ...input, id: operationId, date: date.toISOString() }));
    store.dispatch(setUser(null));
    store.dispatch(setUser({ id: 'u1', name: 'A', email: 'a@x.com', currency: 'ILS', language: 'en' } as UserProfile));
    store.dispatch(setCategories({ type: 'expense', categories: CATS }));
  });
  const show = () => render(<Provider store={store}><RepeatExpense expense={coffee()} /></Provider>);
  const button = () => screen.getByRole('button', { name: 'Repeat today' });

  it('records once for a double tap, and Undo takes it back', async () => {
    show();
    fireEvent.click(button());
    fireEvent.click(button());
    expect(await screen.findByText(/Recorded for today/)).toHaveTextContent('18');
    expect(f.saveExpense).toHaveBeenCalledTimes(1);
    expect(f.recordSavedCard).toHaveBeenCalledTimes(1);
    const id = store.getState().expenses.list[0].id;
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', `/expenses/${id}`);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(button()).toBeEnabled());
    expect(f.removeExpenseEntry.mock.calls[0][1].id).toBe(id);
    expect(store.getState().expenses.list).toHaveLength(0);
  });

  it('tries again under the same operation after an error, and under a new one after a success', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    f.saveExpense.mockRejectedValueOnce(new Error('denied'));
    show();
    fireEvent.click(button());
    await waitFor(() => expect(alert).toHaveBeenCalled());
    await waitFor(() => expect(button()).toBeEnabled());
    fireEvent.click(button());
    await screen.findByText(/Recorded for today/);
    const [first, second] = f.saveExpense.mock.calls.map(([input]) => input.operationId);
    expect(second).toBe(first);
    act(() => { store.dispatch(removeExpense(second)); }); // deleted on its own page
    fireEvent.click(button());
    await screen.findByText(/Recorded for today/);
    expect(f.saveExpense.mock.lastCall![0].operationId).not.toBe(second);
    alert.mockRestore();
  });

  it('a chat card that fails does not call the purchase unsaved', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    f.recordSavedCard.mockRejectedValueOnce(new Error('offline'));
    show();
    fireEvent.click(button());
    expect(await screen.findByText(/Recorded for today/)).toBeInTheDocument();
    log.mockRestore();
  });
});
