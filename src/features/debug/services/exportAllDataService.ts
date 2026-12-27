import { collection, doc, getDocFromServer, getDocsFromServer, Timestamp } from 'firebase/firestore';
import { getDb } from '@/shared/lib/firebase';
import { listItems, pendingExpense, pendingIncome } from '@/features/outbox/outboxStorage';
import { suggestionMemoryStorageKey } from '@/features/expenses/store/suggestionMemorySlice';
import { TIMESTAMP_TAG } from './restorePlan';

/**
 * Recursively converts Firestore Timestamps to `{ "$timestamp": iso }`.
 *
 * Tagged, not a bare ISO string: some fields are genuinely strings (a
 * contribution's date, a recurring income's next due day), and a restore
 * must know which values to turn back into Timestamps — a month query never
 * finds an expense whose date came back as a string.
 *
 * This must run BEFORE JSON.stringify: Timestamp has its own toJSON()
 * (returning {seconds, nanoseconds}), and JSON.stringify calls toJSON before
 * the replacer ever sees the value — a replacer-based conversion silently
 * never fires.
 */
export function normalizeForExport(value: unknown): unknown {
  if (value instanceof Timestamp) return { [TIMESTAMP_TAG]: value.toDate().toISOString() };
  if (Array.isArray(value)) return value.map(normalizeForExport);
  if (value !== null && typeof value === 'object' && value.constructor === Object) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, normalizeForExport(v)]),
    );
  }
  return value;
}

const toTimestamp = (iso: string) => Timestamp.fromDate(new Date(iso));

/**
 * Full account backup as pretty-printed JSON: every user-owned collection,
 * the profile and budgets docs, chat history, learned parser keywords, the
 * derived monthlyStats (restorable from expenses/incomes — kept for
 * reference), and the device-local suggestion memory.
 *
 * Read from the server only: offline the device would silently leave out
 * everything it has not seen, and that shows only when the copy is needed.
 *
 * Never includes Firebase config or auth tokens.
 */
export async function exportAllDataJson(userId: string): Promise<string> {
  const subcols: Array<[top: string, sub: string, key: string]> = [
    ['expenses', 'items', 'expenses'],
    ['incomes', 'items', 'incomes'],
    ['savingsGoals', 'goals', 'savingsGoals'],
    ['recurringPayments', 'items', 'recurringPayments'],
    ['recurringIncome', 'items', 'recurringIncome'],
    ['categories', 'expense', 'expenseCategories'],
    ['categories', 'income', 'incomeCategories'],
    ['categoryFolders', 'expense', 'expenseFolders'],
    ['categoryFolders', 'income', 'incomeFolders'],
    ['storeProfiles', 'profiles', 'storeProfiles'],
    ['messages', 'items', 'messages'],
    // Derived from expenses/incomes; exported for reference, safe to rebuild.
    ['monthlyStats', 'months', 'monthlyStats'],
  ];

  const result: Record<string, unknown> = {
    schemaVersion: 3,
    exportedAt: new Date().toISOString(),
    userId,
    derivedCollections: ['monthlyStats'],
  };

  // Entries that never reached the server exist only here, and «delete all» takes them too.
  // Listed before the first read: one sent meanwhile would otherwise be in neither place
  const unsent = listItems(userId).filter((item) => !item.deleted);

  await Promise.all(subcols.map(async ([top, sub, key]) => {
    const snap = await getDocsFromServer(collection(getDb(), top, userId, sub));
    result[key] = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }));

  for (const [key, entries] of [
    ['expenses', unsent.flatMap((item) => item.kind === 'expense' ? [pendingExpense(item)] : [])],
    ['incomes', unsent.flatMap((item) => item.kind === 'income' ? [pendingIncome(item)] : [])],
  ] as const) {
    const saved = result[key] as Record<string, unknown>[];
    const ids = new Set(saved.map((entry) => entry.id));
    for (const { pending: _pending, date, createdAt, updatedAt, ...entry } of entries) {
      if (!ids.has(entry.id)) saved.push({ ...entry, date: toTimestamp(date), createdAt: toTimestamp(createdAt), updatedAt: toTimestamp(updatedAt) });
    }
  }

  // Parser keywords live under the user doc, not a top-level collection.
  const learnedSnap = await getDocsFromServer(collection(getDb(), 'users', userId, 'learnedKeywords'));
  result.learnedKeywords = learnedSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

  const [profile, budgets] = await Promise.all([
    getDocFromServer(doc(getDb(), 'users', userId)),
    getDocFromServer(doc(getDb(), 'budgets', userId)),
  ]);
  result.profile = profile.exists() ? profile.data() : null;
  result.budgets = budgets.exists() ? budgets.data() : null;

  // Device-local ranking memory (merchants, recents, split combos) is not in
  // Firestore at all — include it as its own section.
  try {
    const localMemory = typeof window !== 'undefined'
      ? localStorage.getItem(suggestionMemoryStorageKey(userId))
      : null;
    result.localSuggestionMemory = localMemory ? JSON.parse(localMemory) : null;
  } catch {
    result.localSuggestionMemory = null;
  }

  return JSON.stringify(normalizeForExport(result), null, 2);
}
