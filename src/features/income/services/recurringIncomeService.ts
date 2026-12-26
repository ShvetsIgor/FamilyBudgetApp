import {
  collection, doc, getDocs, setDoc,
  updateDoc, serverTimestamp, Timestamp, type Transaction,
} from 'firebase/firestore';
import { getDb } from '@/shared/lib/firebase';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import type { Currency, SerializableIncome } from '@/shared/types';

export interface RecurringIncomeItem {
  id: string;
  userId: string;
  name: string;
  amount: number;
  currency: Currency;
  categoryId: string;
  dayOfMonth: number;
  isActive: boolean;
  nextDueDate: string; // YYYY-MM-DD
  createdAt: string;
}

function col(userId: string) {
  return collection(getDb(), 'recurringIncome', userId, 'items');
}

function toItem(id: string, data: Record<string, unknown>): RecurringIncomeItem {
  const toISO = (v: unknown) =>
    v instanceof Timestamp ? v.toDate().toISOString() : (v as string) ?? new Date().toISOString();
  return {
    id,
    userId: data.userId as string,
    name: data.name as string,
    amount: data.amount as number,
    currency: data.currency as Currency,
    categoryId: data.categoryId as string,
    dayOfMonth: data.dayOfMonth as number,
    isActive: (data.isActive as boolean) ?? true,
    nextDueDate: data.nextDueDate as string,
    createdAt: toISO(data.createdAt),
  };
}

export async function fetchRecurringIncome(userId: string): Promise<RecurringIncomeItem[]> {
  const snap = await getDocs(col(userId));
  return snap.docs.map((d) => toItem(d.id, d.data()));
}

export interface AddRecurringIncomeInput {
  userId: string;
  name: string;
  amount: number;
  currency: Currency;
  categoryId: string;
  dayOfMonth: number;
  nextDueDate: string;
}

const newTemplateData = (input: AddRecurringIncomeInput) => ({ ...input, isActive: true, createdAt: serverTimestamp() });

export async function addRecurringIncome(input: AddRecurringIncomeInput): Promise<void> {
  await setDoc(doc(col(input.userId)), newTemplateData(input));
}

/** Creates the template in the caller's transaction, so an entry and its repeat are saved together or not at all. */
export function queueAddRecurringIncome(tx: Transaction, input: AddRecurringIncomeInput): string {
  const ref = doc(col(input.userId));
  tx.set(ref, newTemplateData(input));
  return ref.id;
}

/**
 * The template behind an entry. Newer entries store its id, generated ones
 * carry it in their own id. The first entry of an older template has neither:
 * it is matched by category, currency and day of the month, and only when a
 * single template fits. The amount is not compared — a corrected salary next
 * to an uncorrected template is exactly the case this exists for.
 */
export function findIncomeTemplate(
  income: SerializableIncome, templates: RecurringIncomeItem[],
): RecurringIncomeItem | null {
  if (income.recurringIncomeId) return templates.find((t) => t.id === income.recurringIncomeId) ?? null;
  const generated = templates.find((t) => income.id.startsWith(`recurring-${t.id}-`));
  if (generated) return generated;
  if (!income.tags.includes('recurring') || income.id.startsWith('recurring-')) return null;
  const [year, month, day] = toLocalDateKey(income.date).split('-').map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const fitting = templates.filter((t) => t.categoryId === income.categoryId
    && t.currency === income.currency && Math.min(t.dayOfMonth, daysInMonth) === day);
  const active = fitting.filter((t) => t.isActive);
  const candidates = active.length > 0 ? active : fitting;
  return candidates.length === 1 ? candidates[0] : null;
}

/** Reads nothing for an entry that never repeated. */
export async function fetchIncomeTemplate(userId: string, income: SerializableIncome): Promise<RecurringIncomeItem | null> {
  if (!income.recurringIncomeId && !income.tags.includes('recurring')) return null;
  return findIncomeTemplate(income, await fetchRecurringIncome(userId));
}

export async function setRecurringIncomeAmount(userId: string, id: string, amount: number): Promise<void> {
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('invalid-income');
  await updateDoc(doc(col(userId), id), { amount });
}

/**
 * Switches the monthly repeat off or back on. Switching on moves the schedule
 * past today: the months it was off for must not be booked all at once.
 */
export async function setRecurringIncomeActive(
  userId: string, item: RecurringIncomeItem, isActive: boolean, todayKey = toLocalDateKey(new Date()),
): Promise<RecurringIncomeItem> {
  let { nextDueDate } = item;
  if (isActive) while (nextDueDate <= todayKey) nextDueDate = nextIncomeDueDate(nextDueDate, item.dayOfMonth);
  await updateDoc(doc(col(userId), item.id), { isActive, nextDueDate });
  return { ...item, isActive, nextDueDate };
}

/**
 * The month after `dueDate`, clamped to the anchor day (a 31st becomes the
 * 28th in February and stays the 31st in March, because the anchor is kept
 * separately rather than derived from the last due date).
 */
export function nextIncomeDueDate(dueDate: string, dayOfMonth: number): string {
  const [year, month] = dueDate.split('-').map(Number);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const daysInNext = new Date(nextYear, nextMonth, 0).getDate();
  const day = Math.min(dayOfMonth, daysInNext);
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Every occurrence owed on or before `todayKey`, oldest first.
 *
 * Startup used to book only the OLDEST missed occurrence and advance the
 * template by exactly one month, so someone returning after a three-month
 * break had to relaunch the app three times to collect three salaries.
 */
export function dueIncomeOccurrences(
  nextDueDate: string,
  dayOfMonth: number,
  todayKey: string,
  maxOccurrences = 120,
): string[] {
  const due: string[] = [];
  let cursor = nextDueDate;
  while (cursor <= todayKey && due.length < maxOccurrences) {
    due.push(cursor);
    cursor = nextIncomeDueDate(cursor, dayOfMonth);
  }
  return due;
}
