/** The reports and budget screens as people read them. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import type { Category, SerializableExpense, SerializableIncome, UserProfile } from '@/shared/types';

const load = vi.hoisted(() => vi.fn());
vi.mock('@/features/analytics/services/reportService', () => ({ loadReport: load }));
const nav = vi.hoisted(() => ({ range: null as string | null, replace: vi.fn() }));
const router = vi.hoisted(() => ({ replace: (path: string) => { nav.range = null; nav.replace(path); } }));
vi.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => new URLSearchParams(nav.range ? { range: nav.range } : {}) }));
vi.mock('next/dynamic', () => ({ default: () => () => null }));
const saveBudget = vi.hoisted(() => vi.fn());
vi.mock('@/features/budget/services/budgetService', () => ({ saveBudget, remapBudgetLimits: vi.fn() }));
vi.mock('@/features/expenses/services/expensesService', () => ({ readMonthExpenses: async () => ({ list: [], complete: true }) }));
const updateDoc = vi.hoisted(() => vi.fn());
vi.mock('firebase/firestore', async (o) => ({ ...(await o<object>()), doc: vi.fn(), updateDoc }));
vi.mock('@/shared/lib/firebase', () => ({ getDb: vi.fn() }));

import { store } from '@/store/store';
import { setUser } from '@/features/auth/store/authSlice';
import { setCategories } from '@/features/categories/store/categoriesSlice';
import { setExpenses } from '@/features/expenses/store/expensesSlice';
import { setIncome } from '@/features/income/store/incomeSlice';
import { setBudgetMode, setBudgetMonthlyLimit } from '@/features/ui/store/uiSlice';
import ReportsPage from '@/app/(app)/analytics/page';
import BudgetPage from '@/app/(app)/budget/page';

const month = (key: string, spent: number, income = 0) => ({ month: key, totalExpenses: spent, totalIncome: income, byCategory: spent ? { food: spent } : {} });
const report = (extra = {}) => ({ months: [month('2026-12', 260, 1000)], previous: month('2026-11', 600), foreign: [], week: [], ...extra });
const show = (ui: React.ReactElement) => render(<Provider store={store}>{ui}</Provider>);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, 12) });
  store.dispatch(setUser({ id: 'u1', name: 'A', email: 'a@x.com', currency: 'ILS', language: 'en', theme: 'mist', accountType: 'personal' } as UserProfile));
  store.dispatch(setCategories({ type: 'expense', categories: [{ id: 'food', name: 'Food', color: '#111111', icon: 'box', isArchived: false } as unknown as Category] }));
});
afterEach(() => { vi.useRealTimers(); });

describe('reports', () => {
  it('compares daily averages, not a part of a month with a whole one', async () => {
    load.mockResolvedValue(report());
    show(<ReportsPage />);
    expect(await screen.findByText(/10 a day on average/)).toHaveTextContent('50% less than the month before'); // 10 a day against 20
  });
  it('opens last month from the summary in the bell, and leaves the choice to the chips', async () => {
    nav.range = 'last';
    load.mockResolvedValue(report());
    show(<ReportsPage />);
    await screen.findByTestId('report-spent');
    expect(screen.getByRole('button', { name: 'Last Month' })).toHaveAttribute('aria-pressed', 'true');
    expect(nav.replace).toHaveBeenCalledWith('/analytics');
    fireEvent.click(screen.getByRole('button', { name: 'This Month' }));
    await screen.findByTestId('report-spent');
    expect(screen.getByRole('button', { name: 'Last Month' })).toHaveAttribute('aria-pressed', 'false');
  });
  it('never shows a slow answer under another period', async () => {
    let first!: (v: unknown) => void;
    load.mockReturnValueOnce(new Promise((r) => { first = r; })).mockResolvedValueOnce(report({ months: [month('2026-11', 600)], previous: null }));
    show(<ReportsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Last Month' }));
    expect(await screen.findByTestId('report-spent')).toHaveTextContent('600');
    await act(async () => { first(report()); });
    expect(screen.getByTestId('report-spent')).toHaveTextContent('600');
  });
  it('left open over midnight, this month becomes the new one', async () => {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59));
    load.mockResolvedValue(report());
    show(<ReportsPage />);
    await screen.findByTestId('report-spent');
    vi.setSystemTime(new Date(2027, 0, 1, 9));
    load.mockResolvedValue(report({ months: [month('2027-01', 15)], previous: null }));
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(screen.getByTestId('report-spent')).toHaveTextContent('15'));
    expect(load.mock.lastCall![0].now.getFullYear()).toBe(2027);
  });
  it('says a load failed and recovers on retry', async () => {
    load.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(report());
    show(<ReportsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('report-spent')).toHaveTextContent('260');
  });
  it('applies a limit at once, and takes it back when the write is refused', async () => {
    load.mockResolvedValue(report());
    show(<ReportsPage />);
    const set = async (value: string) => {
      fireEvent.click(await screen.findByRole('button', { name: /Food/ }));
      fireEvent.change(screen.getByRole('spinbutton'), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    };
    saveBudget.mockReturnValueOnce(new Promise(() => {})); // offline: queued, never answers
    await set('200');
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(screen.getByText(/Over the .*200.* limit by .*60/)).toBeInTheDocument();
    saveBudget.mockRejectedValueOnce(new Error('denied'));
    await set('900');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Over the .*200.* limit by .*60/)).toBeInTheDocument();
  });
  it('offers no limits over several months', async () => {
    load.mockResolvedValue(report({ months: [month('2026-11', 100), month('2026-12', 260)], previous: null }));
    show(<ReportsPage />);
    await screen.findByText('Food');
    expect(screen.queryByRole('button', { name: /Food/ })).toBeNull();
  });
});

describe('budget', () => {
  beforeEach(() => {
    const date = new Date(2026, 11, 10, 12).toISOString();
    store.dispatch(setExpenses([{ id: 'e', amount: 400, currency: 'ILS', categoryId: 'food', date } as unknown as SerializableExpense]));
    store.dispatch(setIncome([{ id: 'i', amount: 1000, currency: 'ILS', categoryId: 's', date } as unknown as SerializableIncome]));
    store.dispatch(setBudgetMode('auto'));
  });
  const figures = () => [...document.querySelectorAll('dl dd')].map((d) => d.textContent?.replace(/\s/g, ''));

  it('leads with what is left and what a day allows', () => {
    show(<BudgetPage />);
    expect(figures()).toEqual(['₪600', '₪100']); // six days left, today included
    expect(screen.queryByRole('radio')).toBeNull();
  });
  it('previews nothing: the figures change only once a mode is saved', async () => {
    updateDoc.mockResolvedValue(undefined);
    show(<BudgetPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(screen.getByRole('radio', { name: /Monthly limit/ }));
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '300' } });
    expect(figures()).toEqual(['₪600', '₪100']);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('radio')).toBeNull());
    expect(screen.getByText('Over budget')).toBeInTheDocument();
    expect(figures()).toEqual(['₪100', '₪0']);
  });
  it('closes at once offline, and restores the saved budget when the write is refused', async () => {
    store.dispatch(setBudgetMode('monthly'));
    store.dispatch(setBudgetMonthlyLimit(1000));
    show(<BudgetPage />);
    const set = (value: string) => {
      fireEvent.click(screen.getByRole('button', { name: 'Change' }));
      fireEvent.change(screen.getByRole('spinbutton'), { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    };
    updateDoc.mockReturnValueOnce(new Promise(() => {}));
    set('700');
    expect(screen.queryByRole('radio')).toBeNull();
    expect(figures()[0]).toBe('₪300');
    updateDoc.mockRejectedValueOnce(new Error('denied'));
    set('5000');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(figures()[0]).toBe('₪300');
  });
});
