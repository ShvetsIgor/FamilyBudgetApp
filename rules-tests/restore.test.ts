import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, Timestamp, updateDoc, type Firestore } from 'firebase/firestore';

const current = vi.hoisted(() => ({ db: null as Firestore | null }));
vi.mock('@/shared/lib/firebase', () => ({ getDb: () => current.db }));
import { applyRestore, NotABackupError, prepareRestore } from '@/features/account/restoreBackup';
import { exportAllDataJson } from '@/features/debug/services/exportAllDataService';
import { addRecurringWithFirstOccurrence, payRecurringOccurrence } from '@/features/recurring/services/recurringService';
import { putItem } from '@/features/outbox/outboxStorage';
import { addExpense, deleteExpense } from '@/features/expenses/services/expensesService';
import { loadCurrentMonthIncomes } from '@/features/income/services/incomeStartupService';
import { addGoal, fetchGoalById } from '@/features/savings/services/savingsService';
import { addContributionWithExpense } from '@/features/savings/services/savingsExpenseService';
import { fetchMonthStats } from '@/features/stats/services/statsService';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import type { Category } from '@/shared/types';

// The rules suite runs in Node, where the browser's storage does not exist
const storage = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => { storage.set(key, value); },
  removeItem: (key: string) => { storage.delete(key); },
  clear: () => storage.clear(),
  key: (index: number) => [...storage.keys()][index] ?? null,
  get length() { return storage.size; },
});
vi.stubGlobal('window', { dispatchEvent: () => true });

let env: RulesTestEnvironment;
const as = (uid: string) => env.authenticatedContext(uid, { email: `${uid}@example.test`, email_verified: true }).firestore() as unknown as Firestore;
const category = (id: string, over = {}) => ({ id, userId: 'alice', type: 'expense', name: id, icon: 'cart', color: '#fff', order: 0, isPrivate: false, ...over }) as Category;
const at = new Date(2026, 8, 10, 12);
const base = { userId: 'alice', amount: 100, currency: 'ILS' as const, categoryId: 'food', date: at,
  paymentMethod: 'card' as const, tags: [], privacy: 'regular' as const, splits: [] };
const read = async (...path: [string, ...string[]]) => (await getDoc(doc(current.db!, ...path))).data();
const ids = async (...path: [string, ...string[]]) => (await getDocs(collection(current.db!, ...path))).docs.map((d) => d.id).sort();
const restore = async (text: string, uid = 'alice') => { const prepared = await prepareRestore(text, uid); await applyRestore(prepared); return prepared; };

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'family-budget-restore-test', firestore: {
    host: '127.0.0.1', port: 8090, rules: readFileSync('firestore.rules', 'utf8'),
  } });
});
afterAll(async () => env?.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  localStorage.clear();
  current.db = as('alice');
  await env.withSecurityRulesDisabled(async (c) => {
    for (const uid of ['alice', 'bob']) await setDoc(doc(c.firestore(), 'users', uid), { id: uid, name: `${uid} name`, currency: 'ILS', familyId: null });
    await setDoc(doc(c.firestore(), 'categories', 'alice', 'expense', 'food'), category('food'));
    await setDoc(doc(c.firestore(), 'budgets', 'alice'), { limits: { food: 500 } });
  });
});

it('brings back what was deleted, keeps later corrections, and a second run changes nothing', async () => {
  const kept = await addExpense(base);
  const deleted = await addExpense({ ...base, amount: 40 });
  const copy = await exportAllDataJson('alice');
  await deleteExpense('alice', deleted);
  await updateDoc(doc(current.db!, 'expenses', 'alice', 'items', kept.id), { comment: 'corrected' });
  await updateDoc(doc(current.db!, 'users', 'alice'), { name: 'New name' });
  await setDoc(doc(current.db!, 'budgets', 'alice'), { limits: { food: 900 } });
  const later = await addExpense({ ...base, amount: 7 });

  const { counts } = await restore(copy);
  expect(counts).toEqual({ expenses: 1, incomes: 0, goals: 0, payments: 0, categories: 0, messages: 0 });
  expect(await ids('expenses', 'alice', 'items')).toEqual([kept.id, deleted.id, later.id].sort());
  expect(await read('expenses', 'alice', 'items', kept.id)).toMatchObject({ comment: 'corrected' });
  expect((await read('expenses', 'alice', 'items', deleted.id))!.date).toBeInstanceOf(Timestamp);
  expect([(await read('users', 'alice'))!.name, (await read('budgets', 'alice'))!.limits]).toEqual(['New name', { food: 900 }]);
  // The month's total is counted anew, not left as it was without the entry
  expect((await fetchMonthStats('alice', '2026-09')).totalExpenses).toBe(147);
  expect((await prepareRestore(copy, 'alice')).steps).toEqual([]);
});

it('an expense taken back out of a goal returns together with its money, once', async () => {
  const goal = await addGoal({ userId: 'alice', name: 'Trip', icon: 'star', color: '#fff', targetAmount: 1000, currentAmount: 0, currency: 'ILS' } as never);
  const saved = await fetchGoalById('alice', goal.id);
  const { expense } = await addContributionWithExpense({ userId: 'alice', goal: saved!, amount: 50, date: at, label: 'Savings', expenseCategories: [category('food')], categoryId: 'food' });
  const copy = await exportAllDataJson('alice');
  await deleteExpense('alice', expense);
  expect((await read('savingsGoals', 'alice', 'goals', goal.id))!.currentAmount).toBe(0);
  await restore(copy);
  await restore(copy);
  const after = (await read('savingsGoals', 'alice', 'goals', goal.id))!;
  expect([after.currentAmount, Object.keys(after.contributions)]).toEqual([50, [expense.contributionId]]);
  // …and it can be taken out again
  await deleteExpense('alice', { ...expense });
  expect((await read('savingsGoals', 'alice', 'goals', goal.id))!.currentAmount).toBe(0);
});

it('an older savings expense, which does not name its contribution, returns its money by the amount', async () => {
  const goal = { userId: 'alice', name: 'Trip', targetAmount: 1000, currentAmount: 70, currency: 'ILS', createdAt: Timestamp.now(),
    contributions: { a: { amount: 50, date: at.toISOString() }, b: { amount: 20, date: at.toISOString() } } };
  await setDoc(doc(current.db!, 'savingsGoals', 'alice', 'goals', 'trip'), goal);
  const expense = await addExpense({ ...base, amount: 50, goalId: 'trip' });
  const copy = await exportAllDataJson('alice');
  await deleteExpense('alice', expense);
  expect((await read('savingsGoals', 'alice', 'goals', 'trip'))!.currentAmount).toBe(20);
  await restore(copy);
  const after = (await read('savingsGoals', 'alice', 'goals', 'trip'))!;
  expect([after.currentAmount, Object.keys(after.contributions).sort()]).toEqual([70, ['a', 'b']]);
  expect(await read('expenses', 'alice', 'items', expense.id)).toMatchObject({ contributionId: 'a' });
});

it('a paid bill does not become unpaid again, whether its expense or the payment itself was deleted', async () => {
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  const { recurring, expense } = await addRecurringWithFirstOccurrence({ userId: 'alice', name: 'Netflix', amount: 45, currency: 'ILS',
    categoryId: 'food', frequency: 'monthly', type: 'subscription', startDate: start, reminderDays: 1 },
    (recurringId, day) => ({ ...base, amount: 45, recurringId, date: day }));
  const template = doc(current.db!, 'recurringPayments', 'alice', 'items', recurring.id);
  const due = async () => toLocalDateKey(((await getDoc(template)).data()!.nextDueDate as Timestamp).toDate());
  const second = await due();
  const copy = await exportAllDataJson('alice');
  await deleteExpense('alice', expense!);
  expect(await due()).toBe(toLocalDateKey(start));
  await restore(copy);
  expect(await due()).toBe(second);

  // Paid once more after the copy, then the payment is deleted: its expenses stay and count
  const paid = await payRecurringOccurrence('alice', { ...recurring, nextDueDate: ((await getDoc(template)).data()!.nextDueDate as Timestamp).toDate().toISOString() });
  expect(paid.expense).not.toBeNull();
  const third = await due();
  await deleteDoc(template);
  await restore(copy);
  expect(await due()).toBe(third);
  expect(await ids('expenses', 'alice', 'items')).toHaveLength(2);
});

it('a bill with a skipped month returns to where the copy had it, not to the gap', async () => {
  const start = new Date(new Date().getFullYear(), new Date().getMonth() - 4, 10, 12);
  const { recurring, expense } = await addRecurringWithFirstOccurrence({ userId: 'alice', name: 'Gym', amount: 90, currency: 'ILS',
    categoryId: 'food', frequency: 'monthly', type: 'subscription', startDate: start, reminderDays: 1 },
    (recurringId, day) => ({ ...base, amount: 90, recurringId, date: day }));
  const copy = await exportAllDataJson('alice');
  await deleteExpense('alice', expense!);
  await restore(copy);
  const due = (await read('recurringPayments', 'alice', 'items', recurring.id))!.nextDueDate as Timestamp;
  expect(toLocalDateKey(due.toDate())).toBe(toLocalDateKey(recurring.nextDueDate));
});

it('an entry that never reached the server is in the copy, and is not added twice while it waits', async () => {
  const { date: _date, ...input } = base;
  putItem({ id: 'waiting-1', kind: 'expense', userId: 'alice', queuedAt: at.toISOString(), updatedAt: at.toISOString(), rev: 1, refused: 'refused', input: { ...input, date: at.toISOString() } });
  const copy = await exportAllDataJson('alice');
  expect(JSON.parse(copy).expenses).toMatchObject([{ id: 'waiting-1', amount: 100, date: { $timestamp: at.toISOString() } }]);
  expect((await prepareRestore(copy, 'alice')).counts.expenses).toBe(0);
  storage.clear();
  await restore(copy);
  expect(await read('expenses', 'alice', 'items', 'waiting-1')).toMatchObject({ amount: 100 });
});

it('a new account gets everything, with limits and budget, but not the family or the name', async () => {
  await updateDoc(doc(current.db!, 'users', 'alice'), { budgetMode: 'monthly', budgetMonthlyLimit: 4000 });
  await addExpense(base);
  // The device's memory is in the file only when a browser made it
  const copy = JSON.stringify({ ...JSON.parse(await exportAllDataJson('alice')),
    localSuggestionMemory: { merchants: { shop: [] }, recents: [{ categoryId: 'food' }], uid: 'alice' } });
  current.db = as('bob');
  const prepared = await restore(copy, 'bob');
  expect([prepared.otherOwner, prepared.counts.expenses, prepared.counts.categories]).toEqual(['alice name', 1, 1]);
  const [id] = await ids('expenses', 'bob', 'items');
  expect(await read('expenses', 'bob', 'items', id)).toMatchObject({ userId: 'bob', amount: 100 });
  expect(await read('users', 'bob')).toMatchObject({ name: 'bob name', familyId: null, budgetMode: 'monthly', budgetMonthlyLimit: 4000 });
  expect(await read('budgets', 'bob')).toEqual({ limits: { food: 500 } });
  expect(JSON.parse(localStorage.getItem('suggestionMemory_v2_bob')!)).toMatchObject({ uid: 'bob', recents: [{ categoryId: 'food' }] });
});

it('a monthly salary comes back without booking the months since the copy', async () => {
  await setDoc(doc(current.db!, 'recurringIncome', 'alice', 'items', 'pay'), { userId: 'alice', name: 'Pay', amount: 9000, currency: 'ILS',
    categoryId: 'food', dayOfMonth: 1, isActive: true, nextDueDate: '2026-02-01', createdAt: Timestamp.now() });
  const copy = await exportAllDataJson('alice');
  await deleteDoc(doc(current.db!, 'recurringIncome', 'alice', 'items', 'pay'));
  await restore(copy);
  expect(((await read('recurringIncome', 'alice', 'items', 'pay'))!.nextDueDate as string) > toLocalDateKey(new Date())).toBe(true);
  await loadCurrentMonthIncomes('alice');
  expect(await ids('incomes', 'alice', 'items')).toEqual([]);
});

it('what has been hidden from the family since the copy comes back hidden', async () => {
  const expense = await addExpense(base);
  const copy = await exportAllDataJson('alice');
  await deleteExpense('alice', expense);
  await updateDoc(doc(current.db!, 'categories', 'alice', 'expense', 'food'), { isPrivate: true });
  await restore(copy);
  expect(await read('expenses', 'alice', 'items', expense.id)).toMatchObject({ privacy: 'secret' });
});

it('refuses other files and skips records it could not show', async () => {
  for (const text of ['', '{"a":1}', '[]', 'null', '{"schemaVersion":3,"userId":"alice","expenses":']) {
    await expect(prepareRestore(text, 'alice')).rejects.toBeInstanceOf(NotABackupError);
  }
  const good = { amount: 5, currency: 'ILS', categoryId: 'food', date: { $timestamp: '2026-09-10T09:00:00.000Z' } };
  const text = JSON.stringify({ schemaVersion: 3, userId: 'alice', expenses: [
    { id: 'ok', ...good }, { id: 'no-date', ...good, date: { $timestamp: 'soon' } }, { id: 'text', ...good, amount: '5' },
  ] });
  expect(await restore(text)).toMatchObject({ damaged: 2, counts: { expenses: 1 } });
  expect(await ids('expenses', 'alice', 'items')).toEqual(['ok']);
});

it('years of entries go through in several parts', async () => {
  const day = (n: number) => ({ $timestamp: new Date(2025, 0, 1 + n, 12).toISOString() });
  const expenses = Array.from({ length: 450 }, (_, n) => ({ id: `e${n}`, amount: 1, currency: 'ILS', categoryId: 'food', date: day(n), privacy: 'regular' }));
  const prepared = await prepareRestore(JSON.stringify({ schemaVersion: 3, userId: 'alice', expenses }), 'alice');
  const seen: number[] = [];
  await applyRestore(prepared, (done) => seen.push(done));
  expect(seen).toEqual([200, 400, 450]);
  expect(await ids('expenses', 'alice', 'items')).toHaveLength(450);
});
