/** The report shows the largest categories; the rest wait under one line that names their sum. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import type { Category, UserProfile } from '@/shared/types';
vi.mock('@/features/budget/services/budgetService', () => ({ saveBudget: async () => {} }));

import { store } from '@/store/store';
import { setBudgets } from '@/features/budget/store/budgetSlice';
import { setUser } from '@/features/auth/store/authSlice';
import { setCategories } from '@/features/categories/store/categoriesSlice';
import { ReportCategoryList } from '@/features/analytics/components/ReportCategoryList';

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ catId: `c${i + 1}`, name: `Cat ${i + 1}`, amount: (n - i) * 10, color: '#888888', icon: 'box' }));
const list = (n: number, showLimits = true) => render(
  <Provider store={store}><ReportCategoryList rows={rows(n)} total={1000} currency="ILS" showLimits={showLimits} /></Provider>,
);
const names = () => screen.getAllByText(/^Cat \d+$/).map((el) => el.textContent);

beforeEach(() => { act(() => { store.dispatch(setBudgets({})); }); });

describe('ReportCategoryList', () => {
  it('shows eight as they are: folding one would save nothing', () => {
    list(8);
    expect(names()).toHaveLength(8);
    expect(screen.queryByRole('button', { name: /More categories/ })).toBeNull();
  });
  it('folds the small ones, says how many and how much, and opens and closes', () => {
    list(12);
    expect(names()).toHaveLength(7);
    const more = screen.getByRole('button', { name: /More categories: 5/ });
    expect(more).toHaveTextContent(/₪\s?150/); // 50 + 40 + 30 + 20 + 10
    fireEvent.click(more);
    expect(names()).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(names()).toHaveLength(7);
  });
  it('never hides a category over its limit', () => {
    act(() => { store.dispatch(setBudgets({ c10: 5, c11: 500 })); });
    const { unmount } = list(12);
    expect(names()).toContain('Cat 10');
    expect(names()).not.toContain('Cat 11');
    expect(screen.getByRole('button', { name: /More categories: 4/ })).toHaveTextContent(/₪\s?120/);
    unmount();
    list(12, false); // several months: limits do not apply
    expect(names()).toHaveLength(7);
  });
  it('keeps the row whose limit was just raised, until the list is folded again', () => {
    act(() => {
      store.dispatch(setUser({ id: 'u1', name: 'A', email: 'a@x.com', currency: 'ILS', language: 'en', theme: 'mist', accountType: 'personal' } as UserProfile));
      store.dispatch(setCategories({ type: 'expense', categories: [{ id: 'c10', name: 'Cat 10' } as Category] }));
      store.dispatch(setBudgets({ c10: 5 }));
    });
    list(12);
    fireEvent.click(screen.getByRole('button', { name: /Cat 10/ }));
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '900' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('button', { name: /Cat 10/ })).toHaveTextContent(/900/);
    fireEvent.click(screen.getByRole('button', { name: /More categories/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(names()).toHaveLength(7);
  });
});
