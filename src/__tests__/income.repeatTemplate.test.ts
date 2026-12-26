import { beforeEach, describe, expect, it, vi } from 'vitest';

const updateDoc = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/shared/lib/firebase', () => ({ getDb: () => ({}) }));
vi.mock('firebase/firestore', async (original) => ({
  ...await original<typeof import('firebase/firestore')>(),
  collection: () => ({}), doc: () => ({}), updateDoc,
}));
import { findIncomeTemplate, setRecurringIncomeActive, setRecurringIncomeAmount, type RecurringIncomeItem } from '@/features/income/services/recurringIncomeService';
import type { SerializableIncome } from '@/shared/types';

const template = (over: Partial<RecurringIncomeItem> = {}): RecurringIncomeItem => ({
  id: 't1', userId: 'u', name: 'Salary', amount: 5000, currency: 'ILS', categoryId: 'pay', dayOfMonth: 10,
  isActive: true, nextDueDate: '2027-01-10', createdAt: '', ...over,
});
const income = (over: Partial<SerializableIncome> = {}): SerializableIncome => ({
  id: 'i1', userId: 'u', amount: 7000, currency: 'ILS', categoryId: 'pay', date: new Date(2026, 11, 10).toISOString(),
  method: 'bank', tags: ['recurring'], privacy: 'regular', createdAt: '', updatedAt: '', ...over,
});
beforeEach(() => updateDoc.mockClear());

describe('findIncomeTemplate', () => {
  it('follows the stored link, and does not guess when that template is gone', () => {
    const other = template({ id: 't2' });
    expect(findIncomeTemplate(income({ recurringIncomeId: 't2' }), [template(), other])).toBe(other);
    expect(findIncomeTemplate(income({ recurringIncomeId: 'gone' }), [template()])).toBeNull();
  });
  it('reads the template from the id of a generated entry', () => {
    expect(findIncomeTemplate(income({ id: 'recurring-t1-2026-11-10', categoryId: 'moved' }), [template()])?.id).toBe('t1');
    expect(findIncomeTemplate(income({ id: 'recurring-gone-2026-12-10' }), [template()])).toBeNull();
  });
  it('finds the template of an older first entry although its amount was corrected', () => {
    expect(findIncomeTemplate(income(), [template(), template({ id: 't2', categoryId: 'rent' })])?.id).toBe('t1');
  });
  it('matches the 31st in a shorter month', () => {
    expect(findIncomeTemplate(income({ date: new Date(2026, 10, 30).toISOString() }), [template({ dayOfMonth: 31 })])?.id).toBe('t1');
  });
  it('offers nothing when two templates fit or the entry never repeated', () => {
    expect(findIncomeTemplate(income(), [template(), template({ id: 't2' })])).toBeNull();
    expect(findIncomeTemplate(income({ tags: [] }), [template()])).toBeNull();
  });
  it('prefers the active template over one that was switched off', () => {
    expect(findIncomeTemplate(income(), [template({ isActive: false }), template({ id: 't2' })])?.id).toBe('t2');
  });
});

describe('switching the repeat', () => {
  it('stops without moving the schedule', async () => {
    const stopped = await setRecurringIncomeActive('u', template(), false, '2026-12-26');
    expect(stopped).toMatchObject({ isActive: false, nextDueDate: '2027-01-10' });
  });
  it('resumes after today, so the months it was off for are not booked at once', async () => {
    const resumed = await setRecurringIncomeActive('u', template({ isActive: false, nextDueDate: '2026-08-31', dayOfMonth: 31 }), true, '2026-12-26');
    expect(resumed.nextDueDate).toBe('2026-12-31');
    expect(updateDoc).toHaveBeenCalledWith(expect.anything(), { isActive: true, nextDueDate: '2026-12-31' });
  });
  it('refuses an amount that is not money', async () => {
    await expect(setRecurringIncomeAmount('u', 't1', 0)).rejects.toThrow('invalid-income');
    expect(updateDoc).not.toHaveBeenCalled();
  });
});
