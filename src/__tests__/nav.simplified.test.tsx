/** Step 1 of the simplification: one way to each place, and a wipe that cannot be tapped by mistake. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import type { SavingsGoal, SerializableExpense, SerializableRecurringPayment, UserProfile } from '@/shared/types';

const nav = vi.hoisted(() => ({ pathname: '/home', push: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname, useRouter: () => ({ push: nav.push }) }));
const wipe = vi.hoisted(() => vi.fn());
vi.mock('@/features/debug/services/resetUserDataService', () => ({ resetUserDataExceptCategories: wipe }));
const reachServer = vi.hoisted(() => vi.fn());
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...await importOriginal<typeof import('firebase/firestore')>(), doc: () => ({}), getDocFromServer: reachServer,
}));
vi.mock('@/shared/lib/firebase', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/lib/firebase')>(), getDb: () => ({}),
}));
const clearAll = vi.hoisted(() => vi.fn());
vi.mock('@/features/chat/services/messagesService', () => ({ clearAllMessages: clearAll }));

vi.mock('@/features/savings/services/loadOwnGoals', () => ({ loadOwnGoals: async () => [{ id: 'g1' } as SavingsGoal] }));

import { store } from '@/store/store';
import { setUser } from '@/features/auth/store/authSlice';
import { setRecurring } from '@/features/recurring/store/recurringSlice';
import { setExpenses } from '@/features/expenses/store/expensesSlice';
import { SectionTabs } from '@/shared/components/SectionTabs';
import { MobileBottomNav } from '@/shared/components/MobileBottomNav';
import { AddFab } from '@/shared/components/AddFab';
import { setMessages } from '@/features/chat/store/chatSlice';
import { ChatHeader } from '@/features/chat/components/ChatHeader';
import { DataCard } from '@/features/account/DataCard';

const at = (pathname: string, ui: React.ReactElement) => {
  nav.pathname = pathname;
  return render(<Provider store={store}>{ui}</Provider>);
};

beforeEach(() => {
  vi.clearAllMocks();
  store.dispatch(setUser({ id: 'u1', name: 'A', email: 'a@x.com', currency: 'ILS', language: 'en', theme: 'mist', accountType: 'personal' } as UserProfile));
});

describe('SectionTabs', () => {
  it.each(['/expenses', '/income'])('offers both lists on %s', (path) => {
    at(path, <SectionTabs />);
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Expenses', 'Income']);
    expect(screen.getByRole('link', { current: 'page' })).toHaveAttribute('href', path);
  });
  it.each(['/home', '/expenses/new', '/income/new', '/income/i1', '/expenses/e1/edit', '/budgeting'])('stays away from %s', (path) => {
    at(path, <SectionTabs />);
    expect(screen.queryByRole('navigation')).toBeNull();
  });
  it('keeps the plan group, including a detail screen', () => {
    at('/recurring/r1', <SectionTabs />);
    expect(screen.getByRole('link', { current: 'page' })).toHaveAttribute('href', '/recurring');
  });
  it('says what each plan screen is for, then what it holds', async () => {
    const link = (name: RegExp) => screen.getByRole('link', { name });
    const user = store.getState().auth.user;
    store.dispatch(setUser(null)); // a fresh session: nothing loaded yet
    store.dispatch(setUser(user));
    at('/budget', <SectionTabs />);
    expect(link(/Savings/)).toHaveTextContent('save for a goal');
    expect(link(/Recurring/)).toHaveTextContent('bills, subscriptions');
    await waitFor(() => expect(link(/Savings/)).toHaveTextContent('goals: 1')); // loaded without opening Savings
    const bill = (id: string, nextDueDate: string, isActive = true) => ({ id, nextDueDate, isActive }) as SerializableRecurringPayment;
    act(() => { store.dispatch(setRecurring([bill('later', '2999-01-01'), bill('paused', '2000-01-01', false)])); });
    expect(link(/Recurring/)).toHaveTextContent('active: 1');
    act(() => { store.dispatch(setRecurring([bill('later', '2999-01-01'), bill('late', '2000-01-01')])); });
    expect(link(/Recurring/)).toHaveTextContent('to pay: 1');
  });
});

describe('MobileBottomNav', () => {
  it('says on other screens that a question waits, and is quiet on Home', () => {
    const at0 = new Date().toISOString();
    store.dispatch(setMessages([
      { id: 'm1', userId: 'u1', senderId: 'u1', kind: 'user', text: 'x 5', status: 'clarifying', createdAt: at0 },
      { id: 'b1', userId: 'u1', senderId: 'bot', kind: 'bot', text: '', status: 'clarifying', createdAt: at0, card: { kind: 'clarify', data: { userMsgId: 'm1', amount: 5, chips: [] } } },
    ]));
    at('/budget', <MobileBottomNav />);
    expect(screen.getByRole('img', { name: 'A question is waiting' })).toBeInTheDocument();
    cleanup();
    at('/home', <MobileBottomNav />);
    expect(screen.queryByRole('img', { name: 'A question is waiting' })).toBeNull();
    store.dispatch(setMessages([]));
  });
  it('highlights Transactions for income too', () => {
    at('/income/i1', <MobileBottomNav />);
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Transactions');
  });
  it('ends with Reports, not a menu', () => {
    at('/analytics', <MobileBottomNav />);
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Home', 'Transactions', 'Plan', 'Reports']);
    expect(screen.getByRole('link', { current: 'page' })).toHaveTextContent('Reports');
  });
});

describe('AddFab', () => {
  it.each([['/expenses', 'New Expense', '/expenses/new'], ['/income', 'Add income', '/income/new']])('on %s adds what the list holds', (path, name, target) => {
    at(path, <AddFab />);
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', target);
  });
  it.each(['/home', '/budget', '/income/i1', '/expenses/new'])('stays away from %s', (path) => {
    at(path, <AddFab />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('ChatHeader', () => {
  it('opens Settings from every screen, and Categories lead back to them', () => {
    at('/home', <ChatHeader />);
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/account');
    expect(screen.queryByRole('link', { name: 'Back to settings' })).toBeNull();
    cleanup();
    at('/categories', <ChatHeader />);
    expect(screen.getByRole('link', { name: 'Back to settings' })).toHaveAttribute('href', '/account');
  });
});

describe('DataCard', () => {
  const openAndType = (word: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Delete all entries' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: word } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete forever' }));
  };
  beforeEach(() => { store.dispatch(setExpenses([{ id: 'e1' } as SerializableExpense])); });

  it('deletes nothing without the word', () => {
    at('/account', <DataCard />);
    openAndType('yes');
    expect(wipe).not.toHaveBeenCalled();
  });
  it('wipes and empties the store after the word', async () => {
    wipe.mockResolvedValue(undefined);
    at('/account', <DataCard />);
    openAndType('delete');
    await screen.findByText('All entries deleted.');
    expect(wipe).toHaveBeenCalledWith('u1');
    expect(store.getState().expenses.list).toEqual([]);
  });
  it('touches nothing, waiting entries included, when the server cannot be reached', async () => {
    reachServer.mockRejectedValueOnce(Object.assign(new Error('offline'), { code: 'unavailable' }));
    localStorage.setItem('outbox_u1_op', '{}');
    at('/account', <DataCard />);
    openAndType('delete');
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(wipe).not.toHaveBeenCalled();
    expect(localStorage.getItem('outbox_u1_op')).toBe('{}');
    localStorage.removeItem('outbox_u1_op');
  });
  it('says so when the wipe failed, and allows a retry', async () => {
    wipe.mockRejectedValue(new Error('offline'));
    at('/account', <DataCard />);
    openAndType('DELETE');
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again');
    expect(store.getState().expenses.list).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Delete forever' })).toBeEnabled();
  });
  it('does not report a cleared chat when the deletion failed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    clearAll.mockRejectedValue(new Error('offline'));
    at('/account', <DataCard />);
    fireEvent.click(screen.getByRole('button', { name: 'Clear chat' }));
    await waitFor(() => expect(alert).toHaveBeenCalled());
    expect(screen.queryByText('Chat cleared.')).toBeNull();
  });
});
