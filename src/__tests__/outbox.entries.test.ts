/**
 * Saving without a connection: nothing is lost, nothing is booked twice, and
 * what the user changed or deleted meanwhile is what the server ends up with.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  addExpense: vi.fn(), updateExpense: vi.fn(), deleteExpense: vi.fn(), restoreExpense: vi.fn(),
  addIncome: vi.fn(), updateIncome: vi.fn(), deleteIncome: vi.fn(),
  deleteLinked: vi.fn(), editCards: vi.fn(), relink: vi.fn(), sync: vi.fn(),
}));
vi.mock('@/shared/lib/firebase', () => ({ getDb: () => ({}) }));
vi.mock('firebase/firestore', () => ({ waitForPendingWrites: m.sync }));
vi.mock('@/features/expenses/services/expensesService', () => ({
  addExpense: m.addExpense, updateExpense: m.updateExpense, deleteExpense: m.deleteExpense, restoreExpense: m.restoreExpense,
  validateExpenseInput: (input: { amount: number }) => { if (!(input.amount > 0)) throw new Error('invalid-amount'); },
}));
vi.mock('@/features/income/services/incomeService', () => ({ addIncome: m.addIncome, updateIncome: m.updateIncome, deleteIncome: m.deleteIncome }));
vi.mock('@/features/outbox/linkedMessages', () => ({ deleteLinkedMessages: m.deleteLinked, editLinkedCards: m.editCards, relinkMessages: m.relink }));

import {
  changeExpense, changeIncome, removeExpenseEntry, removeIncomeEntry, restoreExpenseEntry, retryPending, saveExpense, saveIncome, SAVE_LIMIT_MS,
} from '@/features/outbox/entries';
import { flushOutbox } from '@/features/outbox/flushOutbox';
import { getItem, listItems, putItem } from '@/features/outbox/outboxStorage';
import { NeedsConnectionError } from '@/shared/utils/connection';
import { isFirestoreDown, onFirestoreDown } from '@/shared/utils/firestoreHealth';

const online = (value: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
const expense = (over = {}) => ({
  userId: 'u', amount: 20, currency: 'ILS' as const, categoryId: 'coffee', date: new Date('2026-12-27T10:00:00Z'),
  paymentMethod: 'card' as const, privacy: 'regular' as const, tags: [], operationId: 'op', ...over,
}) as unknown as Parameters<typeof saveExpense>[0];
const income = (over = {}) => ({
  userId: 'u', amount: 500, currency: 'ILS' as const, categoryId: 'salary', date: new Date('2026-12-27T10:00:00Z'),
  method: 'bank' as const, privacy: 'regular' as const, operationId: 'inc', ...over,
}) as unknown as Parameters<typeof saveIncome>[0];
const unavailable = () => Object.assign(new Error('offline'), { code: 'unavailable' });
const view = { active: () => true, show: vi.fn(), hide: vi.fn() };
/** What the server does: the same operation returns the entry it booked first. */
function server() {
  const booked = new Map<string, Record<string, unknown>>();
  const add = async (input: Record<string, unknown>) => {
    const id = input.operationId as string;
    if (!booked.has(id)) booked.set(id, { ...input, id, date: (input.date as Date).toISOString() });
    return booked.get(id);
  };
  m.addExpense.mockImplementation(add);
  m.addIncome.mockImplementation(add);
  const update = async (input: Record<string, unknown>) => {
    booked.set(input.id as string, { ...booked.get(input.id as string), ...input, date: (input.date as Date).toISOString() });
    return booked.get(input.id as string);
  };
  m.updateExpense.mockImplementation(update);
  m.updateIncome.mockImplementation(update);
  m.deleteExpense.mockImplementation(async (_u: string, e: { id: string }) => { booked.delete(e.id); });
  return booked;
}

beforeEach(() => { vi.resetAllMocks(); localStorage.clear(); m.sync.mockResolvedValue(undefined); online(true); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('saving', () => {
  it('goes straight to the server when it answers', async () => {
    server();
    const saved = await saveExpense(expense());
    expect(saved.pending).toBeUndefined();
    expect(listItems('u')).toEqual([]);
  });

  it('keeps the entry on the device without a connection, and sends it once', async () => {
    online(false);
    const kept = await saveExpense(expense());
    expect(kept).toMatchObject({ id: 'op', pending: 'waiting', amount: 20 });
    expect(m.addExpense).not.toHaveBeenCalled();
    online(true);
    const booked = server();
    await flushOutbox('u', view);
    await flushOutbox('u', view);
    expect(booked.size).toBe(1);
    expect(m.addExpense).toHaveBeenCalledOnce();
    expect(m.addExpense.mock.calls[0][0]).toMatchObject({ operationId: 'op', date: new Date('2026-12-27T10:00:00Z') });
    expect(view.show).toHaveBeenLastCalledWith('expense', expect.objectContaining({ id: 'op' }));
    expect(listItems('u')).toEqual([]);
  });

  it('keeps it when the server is silent for too long, and still books it once', async () => {
    vi.useFakeTimers();
    m.addExpense.mockReturnValueOnce(new Promise(() => {}));
    const saving = saveExpense(expense());
    await vi.advanceTimersByTimeAsync(SAVE_LIMIT_MS);
    await expect(saving).resolves.toMatchObject({ pending: 'waiting' });
    expect(getItem('u', 'op')?.tried).toBe(true);
  });

  it('lies on the device before the server is asked, and only one of them sends it', async () => {
    let answer!: () => void;
    const booked = server();
    const add = m.addExpense.getMockImplementation()!;
    m.addExpense.mockImplementation(async (input) => { await new Promise<void>((resolve) => { answer = resolve; }); return add(input); });
    const saving = saveExpense(expense());
    // The phone may close the app right here
    expect(getItem('u', 'op')).toMatchObject({ tried: true, input: { amount: 20 } });
    await flushOutbox('u', view);
    expect(m.addExpense).toHaveBeenCalledOnce();
    expect(view.show).not.toHaveBeenCalled();
    answer();
    expect((await saving).pending).toBeUndefined();
    expect(booked.size).toBe(1);
    expect(listItems('u')).toEqual([]);
  });

  it('a deletion made in another tab during the save outlives it', async () => {
    let answer!: () => void;
    const booked = server();
    const add = m.addExpense.getMockImplementation()!;
    m.addExpense.mockImplementationOnce(async (input) => { await new Promise<void>((resolve) => { answer = resolve; }); return add(input); });
    const saving = saveExpense(expense());
    putItem({ ...getItem('u', 'op')!, deleted: true, rev: 1 });
    answer();
    await saving;
    expect(getItem('u', 'op')).toMatchObject({ deleted: true });
    await flushOutbox('u', view);
    expect(booked.size).toBe(0);
    expect(listItems('u')).toEqual([]);
  });

  it('still saves to the server on a device that stores nothing', async () => {
    server();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    expect((await saveExpense(expense())).pending).toBeUndefined();
  });

  it('keeps the entry when the phone has cut Firestore off, and asks for a restart', async () => {
    const told = vi.fn();
    const stop = onFirestoreDown(told);
    m.addExpense.mockRejectedValue(new Error('FIRESTORE (12.19.0) INTERNAL ASSERTION FAILED: Unexpected state (ID: b815)'));
    await expect(saveExpense(expense())).resolves.toMatchObject({ id: 'op', pending: 'waiting' });
    await flushOutbox('u', view);
    expect(getItem('u', 'op')).toMatchObject({ tried: true });
    expect(getItem('u', 'op')?.refused).toBeUndefined();
    expect(told).toHaveBeenCalledOnce();
    expect(isFirestoreDown()).toBe(true);
    stop();
  });

  it('does not hide a real refusal or a wrong amount behind the queue', async () => {
    m.addExpense.mockRejectedValueOnce(new Error('category-unavailable'));
    await expect(saveExpense(expense())).rejects.toThrow('category-unavailable');
    online(false);
    await expect(saveExpense(expense({ amount: 0 }))).rejects.toThrow('invalid-amount');
    expect(listItems('u')).toEqual([]);
  });

  it('is not called saved when the device cannot store it', async () => {
    online(false);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError'); });
    await expect(saveExpense(expense())).rejects.toThrow('QuotaExceededError');
  });

  it('returns the waiting entry when the same save is repeated', async () => {
    online(false);
    await saveExpense(expense());
    expect((await saveExpense(expense({ amount: 99 }))).amount).toBe(20);
    expect(listItems('u')).toHaveLength(1);
  });
});

describe('changing what still waits', () => {
  const edit = (over = {}) => ({ ...expense(), id: 'op', amount: 35, ...over }) as unknown as Parameters<typeof changeExpense>[0];

  it('sends only the corrected version when nothing was sent before', async () => {
    online(false);
    await saveExpense(expense());
    await changeExpense(edit());
    const booked = server();
    await flushOutbox('u', view);
    expect(booked.get('op')?.amount).toBe(35);
    expect(m.updateExpense).not.toHaveBeenCalled();
  });

  it('corrects the first version when it got through unnoticed', async () => {
    const booked = server();
    booked.set('op', { ...expense(), id: 'op', date: '2026-12-27T10:00:00.000Z' });
    m.addExpense.mockRejectedValueOnce(unavailable());
    await saveExpense(expense());
    await changeExpense(edit());
    await flushOutbox('u', view);
    expect(booked.get('op')?.amount).toBe(35);
  });

  it('notices an edit made while the entry was on its way', async () => {
    online(false);
    await saveExpense(expense());
    const booked = server();
    const add = m.addExpense.getMockImplementation()!;
    m.addExpense.mockImplementationOnce(async (input) => { const saved = await add(input); await changeExpense(edit()); return saved; });
    await flushOutbox('u', view);
    expect(booked.get('op')?.amount).toBe(35);
    expect(listItems('u')).toEqual([]);
  });

  it('corrects the monthly template of an income together with it', async () => {
    online(false);
    await saveIncome(income(), { userId: 'u', name: 'Зарплата', amount: 500, currency: 'ILS', categoryId: 'salary', dayOfMonth: 27, nextDueDate: '2027-01-27' });
    await changeIncome({ ...income({ amount: 700 }), id: 'inc' } as unknown as Parameters<typeof changeIncome>[0]);
    server();
    await flushOutbox('u', view);
    expect(m.addIncome.mock.calls[0][1]).toMatchObject({ amount: 700 });
  });

  it('moves the monthly template with a corrected date, and only then', async () => {
    online(false);
    const repeat = { userId: 'u', name: 'Зарплата', amount: 500, currency: 'ILS' as const, categoryId: 'salary', dayOfMonth: 31, nextDueDate: '2027-01-31' };
    await saveIncome(income(), repeat);
    const change = (over: object) => changeIncome({ ...income(over), id: 'inc' } as unknown as Parameters<typeof changeIncome>[0]);
    await change({ amount: 700 });
    expect(getItem('u', 'inc')).toMatchObject({ repeat: { amount: 700, dayOfMonth: 31, nextDueDate: '2027-01-31' } });
    await change({ date: new Date(2026, 11, 10, 12) });
    expect(getItem('u', 'inc')).toMatchObject({ repeat: { dayOfMonth: 10, nextDueDate: '2027-01-10' } });
  });

  it('an edit overtaken by a later one does not land on top of it', async () => {
    const booked = server();
    booked.set('op', { ...expense(), id: 'op', date: '2026-12-27T10:00:00.000Z' });
    m.addExpense.mockRejectedValueOnce(unavailable());
    await saveExpense(expense());
    await changeExpense(edit());
    const asked: boolean[] = [];
    const update = m.updateExpense.getMockImplementation()!;
    m.updateExpense.mockImplementationOnce(async (input, isCurrent: () => boolean) => {
      asked.push(isCurrent());
      await changeExpense(edit({ amount: 50 }));
      asked.push(isCurrent());
      return update(input);
    });
    await flushOutbox('u', view);
    expect(asked).toEqual([true, false]);
    expect(booked.get('op')?.amount).toBe(50);
  });

  it('refuses to change a saved entry without a connection instead of hanging', async () => {
    online(false);
    await expect(changeExpense(edit({ id: 'saved' }))).rejects.toBeInstanceOf(NeedsConnectionError);
    await expect(removeExpenseEntry('u', { id: 'saved' } as never)).rejects.toBeInstanceOf(NeedsConnectionError);
  });
});

describe('deleting what still waits', () => {
  it('forgets an entry that was never sent', async () => {
    online(false);
    const kept = await saveExpense(expense());
    await removeExpenseEntry('u', kept);
    server();
    await flushOutbox('u', view);
    expect(m.addExpense).not.toHaveBeenCalled();
    expect(m.deleteLinked).toHaveBeenCalledWith('u', 'expense', 'op');
  });

  it('takes back one that may have got through', async () => {
    const booked = server();
    m.addExpense.mockRejectedValueOnce(unavailable());
    const kept = await saveExpense(expense());
    await removeExpenseEntry('u', kept);
    await flushOutbox('u', view);
    expect(booked.size).toBe(0);
    expect(m.deleteExpense).toHaveBeenCalledOnce();
    expect(listItems('u')).toEqual([]);
  });

  it('keeps the repeat of a monthly income, as the question before deleting says', async () => {
    online(false);
    const kept = await saveIncome(income(), { userId: 'u', name: 'Зарплата', amount: 500, currency: 'ILS', categoryId: 'salary', dayOfMonth: 27, nextDueDate: '2027-01-27' });
    await removeIncomeEntry('u', kept);
    const booked = server();
    m.deleteIncome.mockImplementation(async (_u: string, e: { id: string }) => { booked.delete(e.id); });
    await flushOutbox('u', view);
    expect(m.addIncome.mock.calls[0][1]).toMatchObject({ nextDueDate: '2027-01-27' });
    expect(booked.size).toBe(0);
    expect(listItems('u')).toEqual([]);
  });

  it('tries again when the booked entry could not be taken back', async () => {
    const booked = server();
    m.addExpense.mockRejectedValueOnce(unavailable());
    await removeExpenseEntry('u', await saveExpense(expense()));
    m.deleteExpense.mockRejectedValueOnce(new Error('goal-unavailable'));
    await flushOutbox('u', view);
    expect(booked.size).toBe(1);
    expect(getItem('u', 'op')?.deleted).toBe(true);
    await flushOutbox('u', view);
    expect(booked.size).toBe(0);
    expect(listItems('u')).toEqual([]);
  });

  it('shows nothing for an entry wiped while it was on its way', async () => {
    online(false);
    await saveExpense(expense());
    const booked = server();
    const add = m.addExpense.getMockImplementation()!;
    m.addExpense.mockImplementationOnce(async (input) => { const saved = await add(input); localStorage.clear(); return saved; });
    await flushOutbox('u', view);
    expect(booked.size).toBe(1);
    expect(view.show).not.toHaveBeenCalled();
  });

  it('undo brings it back under a new operation, booked once', async () => {
    const booked = server();
    m.addExpense.mockRejectedValueOnce(unavailable());
    const kept = await saveExpense(expense());
    const { expense: restored } = await restoreExpenseEntry('u', await removeExpenseEntry('u', kept));
    expect(restored?.id).not.toBe('op');
    await flushOutbox('u', view);
    expect([...booked.keys()]).toEqual([restored?.id]);
  });
});

describe('sending', () => {
  it('stops without an answer and keeps everything', async () => {
    online(false);
    await saveExpense(expense());
    await saveExpense(expense({ operationId: 'op2' }));
    m.addExpense.mockRejectedValue(unavailable());
    await flushOutbox('u', view);
    expect(m.addExpense).toHaveBeenCalledOnce();
    expect(listItems('u')).toHaveLength(2);
  });

  it('a refused entry does not hold up the others and waits for the user', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    online(false);
    await saveExpense(expense());
    await saveExpense(expense({ operationId: 'op2' }));
    server();
    m.addExpense.mockRejectedValueOnce(new Error('category-unavailable'));
    await flushOutbox('u', view);
    expect(listItems('u').map((item) => [item.id, item.refused])).toEqual([['op', 'no-category']]);
    expect(view.show).toHaveBeenCalledWith('expense', expect.objectContaining({ id: 'op', pending: 'no-category' }));
    await flushOutbox('u', view);
    expect(m.addExpense).toHaveBeenCalledTimes(2); // not tried again by itself
    retryPending('u', 'op');
    await flushOutbox('u', view);
    expect(listItems('u')).toEqual([]);
  });

  it('does not blame the entry for a sign-out', async () => {
    online(false);
    await saveExpense(expense());
    let signedIn = true;
    m.addExpense.mockImplementationOnce(async () => { signedIn = false; throw new Error('permission-denied'); });
    await flushOutbox('u', { ...view, active: () => signedIn });
    expect(getItem('u', 'op')).toMatchObject({ tried: true });
    expect(getItem('u', 'op')?.refused).toBeUndefined();
  });

  it('waits for a category that is still on its way', async () => {
    online(false);
    await saveExpense(expense());
    m.sync.mockRejectedValue(new Error('not yet'));
    m.addExpense.mockRejectedValue(new Error('category-unavailable'));
    await flushOutbox('u', view);
    expect(getItem('u', 'op')?.refused).toBeUndefined();
  });

  it('follows an entry booked under another id by an earlier version', async () => {
    online(false);
    await saveExpense(expense());
    m.addExpense.mockResolvedValue({ id: 'old-id', amount: 20 });
    await flushOutbox('u', view);
    expect(m.relink).toHaveBeenCalledWith('u', 'expense', 'op', 'old-id');
    expect(view.hide).toHaveBeenCalledWith('expense', 'op');
    expect(view.show).toHaveBeenLastCalledWith('expense', expect.objectContaining({ id: 'old-id' }));
  });

  it('never mixes two accounts', async () => {
    online(false);
    await saveExpense(expense());
    server();
    await flushOutbox('someone-else', view);
    expect(m.addExpense).not.toHaveBeenCalled();
    expect(listItems('u')).toHaveLength(1);
  });
});
