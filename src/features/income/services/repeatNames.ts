import { collection, deleteField, doc, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { getDb } from '@/shared/lib/firebase';
import { READ } from '@/shared/services/readSource';
import type { Category, SerializableIncome } from '@/shared/types';
import { fetchRecurringIncome, type RecurringIncomeItem } from './recurringIncomeService';

/**
 * Whether the comment is the name the app copied from the repeat when it booked
 * the entry. Such entries used to be titled by it, so a renamed category kept
 * its old name on every salary. Only the app's own bookings have the copy: an
 * entry from the form names its repeat, but holds what the user typed. The
 * oldest bookings have neither the id nor the repeat.
 */
export function hasCopiedName(
  income: Pick<SerializableIncome, 'id' | 'categoryId' | 'comment' | 'recurringIncomeId'>, repeat: RecurringIncomeItem,
): boolean {
  if (!income.comment || income.comment !== repeat.name) return false;
  if (income.id.startsWith('recurring-')) return income.id.startsWith(`recurring-${repeat.id}-`);
  return !income.recurringIncomeId && income.categoryId === repeat.categoryId;
}

/** A batch takes 500 writes */
const BATCH_SIZE = 450;

/**
 * A repeat is named by its category. After a rename the copies of the old name
 * are taken off the booked entries, and the repeat gets the new one LAST: until
 * then the next launch finds the difference and finishes the work. Nothing but
 * the repeats is read while the names agree. Returns the entries changed.
 */
export async function followIncomeRenames(userId: string, categories: readonly Category[]): Promise<string[]> {
  const stale = (await fetchRecurringIncome(userId)).flatMap((repeat) => {
    const category = categories.find((item) => item.id === repeat.categoryId);
    return category && category.name !== repeat.name ? [{ repeat, name: category.name }] : [];
  });
  if (stale.length === 0) return [];

  const booked = await READ.server(query(collection(getDb(), 'incomes', userId, 'items'), where('tags', 'array-contains', 'recurring')));
  const copied = booked.docs.filter((snap) => {
    const income = { ...snap.data(), id: snap.id } as SerializableIncome;
    return stale.some(({ repeat }) => hasCopiedName(income, repeat));
  });
  for (let i = 0; i < copied.length; i += BATCH_SIZE) {
    const batch = writeBatch(getDb());
    copied.slice(i, i + BATCH_SIZE).forEach((snap) => batch.update(snap.ref, { comment: deleteField(), updatedAt: serverTimestamp() }));
    await batch.commit();
  }
  const names = writeBatch(getDb());
  stale.forEach(({ repeat, name }) => names.update(doc(getDb(), 'recurringIncome', userId, 'items', repeat.id), { name }));
  await names.commit();
  return copied.map((snap) => snap.id);
}
