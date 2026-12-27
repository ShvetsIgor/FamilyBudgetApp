/** The family limit: one for everybody or one per member, set by the family's owner. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';

const m = vi.hoisted(() => ({
  save: vi.fn(async (_id: string, _budget: unknown) => {}),
  fetchMembers: vi.fn(async (_ids: string[]): Promise<unknown[]> => []),
  fetchFamily: vi.fn(async (_id: string): Promise<unknown> => null),
  spending: { expenses: [] as unknown[], failedMemberIds: [] as string[] },
}));
vi.mock('@/shared/lib/firebase', () => ({ getDb: () => ({}) }));
vi.mock('@/features/family/services/familyService', () => ({ saveFamilyBudget: m.save, fetchFamily: m.fetchFamily, fetchFamilyMembers: m.fetchMembers }));
vi.mock('@/features/family/services/familyBudgetService', () => ({ fetchFamilySpending: async () => m.spending }));

import { store } from '@/store/store';
import { setUser } from '@/features/auth/store/authSlice';
import { setCurrency, setLanguage } from '@/features/ui/store/uiSlice';
import { setFamily, setMembers } from '@/features/family/store/familySlice';
import { FamilyLimitSection } from '@/features/family/components/FamilyLimitSection';
import { familyLimitRows, readFamilyBudget } from '@/features/family/utils/familyLimit';
import type { FamilyBudget, UserProfile } from '@/shared/types';

const spent = (memberId: string, amount: number, currency = 'ILS') => ({ memberId, amount, currency }) as { memberId: string; amount: number; currency: 'ILS' };
const shared: FamilyBudget = { mode: 'shared', currency: 'ILS', amount: 1000, members: {} };
const each: FamilyBudget = { mode: 'perMember', currency: 'ILS', amount: 0, members: { ann: 100 } };

describe('familyLimitRows', () => {
  const expenses = [spent('ann', 120), spent('ben', 300), spent('ben', 50, 'USD')];
  it('a shared limit takes everybody\'s spending, other currencies stay apart', () => {
    expect(familyLimitRows(shared, ['ann', 'ben'], expenses)).toEqual({ rows: [{ spent: 420, limit: 1000 }], others: [{ currency: 'USD', total: 50 }] });
  });
  it('separate limits keep members apart, and one of them may have none', () => {
    expect(familyLimitRows(each, ['ann', 'ben'], expenses).rows)
      .toEqual([{ memberId: 'ann', spent: 120, limit: 100 }, { memberId: 'ben', spent: 300, limit: 0 }]);
  });
  it('a damaged or empty limit reads as none', () => {
    for (const raw of [undefined, null, 'x', { mode: 'shared', currency: 'ILS', amount: '5' }, { ...shared, currency: 'EUR' }, { ...each, members: { ann: 0 } }]) {
      expect(readFamilyBudget(raw)).toBeNull();
    }
    expect(readFamilyBudget({ ...each, members: { ann: 100, ben: 'x' } })).toEqual(each);
  });
});

describe('FamilyLimitSection', () => {
  const show = (uid: string, budget: FamilyBudget | null) => {
    m.fetchFamily.mockImplementation(async () => ({ id: 'f', name: 'Fam', ownerId: 'ann', memberIds: ['ann', 'ben'], createdAt: '', budget }));
    act(() => {
      store.dispatch(setUser({ id: uid, name: uid, email: `${uid}@x.test` } as UserProfile));
      store.dispatch(setLanguage('en'));
      store.dispatch(setCurrency('ILS'));
      store.dispatch(setFamily({ id: 'f', name: 'Fam', ownerId: 'ann', memberIds: ['ann', 'ben'], createdAt: '', budget }));
      store.dispatch(setMembers([{ id: 'ann', name: 'Ann' }, { id: 'ben', name: 'Ben' }] as UserProfile[]));
    });
    return render(<Provider store={store}><FamilyLimitSection /></Provider>);
  };
  beforeEach(() => {
    m.save.mockReset().mockResolvedValue(undefined);
    m.spending = { expenses: [spent('ann', 120), spent('ben', 300)], failedMemberIds: [] };
  });

  it('the owner sets one limit for everybody', async () => {
    show('ann', null);
    fireEvent.click(screen.getByRole('button', { name: 'Set a family limit' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Monthly limit/), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(m.save).toHaveBeenCalledWith('f', shared);
    await waitFor(() => expect(screen.getByTestId('family-limit').textContent).toMatch(/420 of .*1,000.*Left.*580/));
  });

  it('…or a separate one for each, where an empty field means no limit', async () => {
    show('ann', shared);
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.click(screen.getByRole('radio', { name: 'One for each member' }));
    fireEvent.change(screen.getByLabelText(/Ann/), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(m.save).toHaveBeenCalledWith('f', { ...each, amount: 1000 });
    await waitFor(() => expect(screen.getByTestId('family-limit').textContent).toMatch(/Ann.*120 of .*100.*Over budget.*20.*Ben.*300.*No limit/));
  });

  it('a refused save puts the old limit back and says so', async () => {
    m.save.mockRejectedValue(new Error('denied'));
    show('ann', shared);
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove the limit' }));
    await screen.findByRole('alert');
    expect(store.getState().family.family?.budget).toEqual(shared);
  });

  it('another member sees the limit and who sets it, without a way to change it', async () => {
    show('ben', shared);
    await screen.findByText(/Ann sets the limit/);
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
  });

  it('someone who joined after the app was opened is counted, and keeps a limit set elsewhere', async () => {
    show('ann', each);
    await screen.findByTestId('family-limit');
    const budget = { ...each, members: { ann: 100, cat: 50 } };
    m.fetchFamily.mockImplementation(async () => ({ id: 'f', name: 'Fam', ownerId: 'ann', memberIds: ['ann', 'ben', 'cat'], createdAt: '', budget }));
    m.fetchMembers.mockResolvedValue([{ id: 'ann', name: 'Ann' }, { id: 'ben', name: 'Ben' }, { id: 'cat', name: 'Cat' }]);
    fireEvent(window, new Event('online'));
    await waitFor(() => expect(screen.getByTestId('family-limit').textContent).toContain('Cat'));
    // Known to the family, but the profile is not loaded here
    act(() => { store.dispatch(setMembers([{ id: 'ann', name: 'Ann' }, { id: 'ben', name: 'Ben' }] as UserProfile[])); });
    fireEvent.click(await screen.findByRole('button', { name: 'Change' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(m.save).toHaveBeenCalledWith('f', budget);
  });

  it('reads the spending again when the connection returns', async () => {
    show('ben', shared);
    await waitFor(() => expect(screen.getByTestId('family-limit').textContent).toContain('420'));
    m.spending = { expenses: [spent('ben', 999)], failedMemberIds: [] };
    fireEvent(window, new Event('online'));
    await waitFor(() => expect(screen.getByTestId('family-limit').textContent).toContain('999'));
  });

  it('a shared limit does not say how much is left when somebody\'s expenses are unknown', async () => {
    m.spending = { expenses: [spent('ben', 200)], failedMemberIds: ['ann'] };
    show('ben', shared);
    await waitFor(() => expect(screen.getByTestId('family-limit').textContent).toMatch(/— of/));
    expect(screen.getByTestId('family-limit').textContent).not.toContain('Left');
  });

  it('a member whose expenses could not be read is not shown as having spent nothing', async () => {
    m.spending = { expenses: [spent('ben', 300)], failedMemberIds: ['ann'] };
    show('ben', each);
    await waitFor(() => expect(screen.getByTestId('family-limit').textContent).toMatch(/Ann—/));
    expect(screen.getByRole('alert').textContent).toContain('Ann');
  });
});
