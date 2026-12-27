import {
  collection, doc, getDocFromServer, getDocsFromServer, increment, Timestamp, writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { buildRestorePlan, type RestoreWrite } from '@/features/debug/services/restorePlan';
import { suggestionMemoryStorageKey } from '@/features/expenses/store/suggestionMemorySlice';
import { normalizeContributions } from '@/features/savings/services/savingsService';
import { isScheduleCompleted, nextOccurrence } from '@/features/recurring/utils/schedule';
import { getItem } from '@/features/outbox/outboxStorage';
import { nextIncomeDueDate } from '@/features/income/services/recurringIncomeService';
import { getDb } from '@/shared/lib/firebase';
import { isOffline, NeedsConnectionError, withLimit } from '@/shared/utils/connection';
import { toLocalDateKey, toLocalMonthKey } from '@/shared/utils/dateKey';

/**
 * Brings back what a «download all data» file has and the account does not.
 *
 * Only ever adds: an entry that is still here keeps its later corrections, so
 * the same file can be used twice, and a run cut off halfway is finished by
 * running it again.
 */

export type RestoreKind = 'expenses' | 'incomes' | 'goals' | 'payments' | 'categories' | 'messages';
export const RESTORE_KINDS: readonly RestoreKind[] = ['expenses', 'incomes', 'goals', 'payments', 'categories', 'messages'];

/** Written in this order: an entry never lands before the category or goal it points to. */
const SECTIONS: { path: (uid: string) => string; kind?: RestoreKind; valid: (data: DocumentData) => boolean }[] = [
  { path: (uid) => `categoryFolders/${uid}/expense`, kind: 'categories', valid: named },
  { path: (uid) => `categoryFolders/${uid}/income`, kind: 'categories', valid: named },
  { path: (uid) => `categories/${uid}/expense`, kind: 'categories', valid: named },
  { path: (uid) => `categories/${uid}/income`, kind: 'categories', valid: named },
  { path: (uid) => `savingsGoals/${uid}/goals`, kind: 'goals', valid: (d) => named(d) && Number.isFinite(d.targetAmount) && Number.isFinite(d.currentAmount) },
  { path: (uid) => `recurringPayments/${uid}/items`, kind: 'payments', valid: isPayment },
  { path: (uid) => `recurringIncome/${uid}/items`, kind: 'payments', valid: (d) => named(d) && isMoney(d) && isDayKey(d.nextDueDate) && Number.isInteger(d.dayOfMonth) },
  { path: (uid) => `expenses/${uid}/items`, kind: 'expenses', valid: isEntry },
  { path: (uid) => `incomes/${uid}/items`, kind: 'incomes', valid: isEntry },
  { path: (uid) => `messages/${uid}/items`, kind: 'messages', valid: (d) => typeof d.text === 'string' && typeof d.kind === 'string' && d.createdAt instanceof Timestamp },
  { path: (uid) => `users/${uid}/learnedKeywords`, valid: (d) => typeof d.categoryId === 'string' },
];
const BUDGET_FIELDS = ['budgetMode', 'budgetDailyLimit', 'budgetMonthlyLimit', 'budgetByMonth'] as const;

function named(data: DocumentData) { return typeof data.name === 'string'; }
function isMoney(data: DocumentData) { return Number.isFinite(data.amount) && data.amount > 0 && typeof data.currency === 'string'; }
function isEntry(data: DocumentData) { return isMoney(data) && data.date instanceof Timestamp && typeof data.categoryId === 'string'; }
function isPayment(data: DocumentData) {
  return named(data) && isMoney(data) && data.nextDueDate instanceof Timestamp && data.startDate instanceof Timestamp
    && ['daily', 'weekly', 'monthly', 'yearly'].includes(data.frequency);
}
function isDayKey(value: unknown) { return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value); }

/** The file is not a copy made by this app, or was cut short. */
export class NotABackupError extends Error {
  constructor() { super('not-a-backup'); }
}

interface Step extends RestoreWrite {
  /** Existing goal documents get single fields back, everything else is a new document */
  update?: boolean;
  merge?: boolean;
  /** Its totals are computed anew: a stored aggregate would not know about this entry */
  month?: string;
}
export interface PreparedRestore {
  uid: string;
  exportedAt?: string;
  /** Set when the copy was made in another account */
  otherOwner?: string;
  counts: Record<RestoreKind, number>;
  /** Records of the file the app could not read afterwards */
  damaged: number;
  steps: Step[];
  memory?: unknown;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function toTimestamp(iso: string): Timestamp | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : Timestamp.fromDate(date);
}

/** Compares the file with the account on the server. Writes nothing. */
export async function prepareRestore(text: string, uid: string): Promise<PreparedRestore> {
  let file: unknown;
  let writes: RestoreWrite[];
  let sourceUid: string;
  try {
    file = JSON.parse(text);
    ({ writes, sourceUid } = buildRestorePlan(file, uid, toTimestamp));
  } catch { throw new NotABackupError(); }
  if (!isObject(file)) throw new NotABackupError();
  if (isOffline()) throw new NeedsConnectionError();

  const fromFile = new Map<string, RestoreWrite[]>();
  for (const write of writes) {
    const section = write.path.slice(0, write.path.lastIndexOf('/'));
    fromFile.set(section, [...(fromFile.get(section) ?? []), write]);
  }

  // The server's answer only: offline the device would call years of entries missing
  const db = getDb();
  const [profile, budgets, ...existing] = await withLimit(Promise.all([
    getDocFromServer(doc(db, 'users', uid)),
    getDocFromServer(doc(db, 'budgets', uid)),
    ...SECTIONS.map(async ({ path }) => fromFile.has(path(uid)) ? getDocsFromServer(collection(db, path(uid))) : null),
  ] as const), 60_000);
  const current = new Map<string, DocumentData>();
  for (const snapshot of existing) snapshot?.docs.forEach((entry) => current.set(entry.ref.path, entry.data()));

  const counts = Object.fromEntries(RESTORE_KINDS.map((kind) => [kind, 0])) as Record<RestoreKind, number>;
  const steps: Step[] = [];
  let damaged = 0;
  const inFile = new Map(writes.map((write) => [write.path, write.data as DocumentData]));
  const now = (path: string) => current.get(path) ?? inFile.get(path);
  const today = toLocalDateKey(new Date());

  // Days each recurring payment is paid for, and the contributions that have an expense, with the file's entries back
  const paidDays = new Map<string, Set<string>>();
  const claimed = new Set<string>();
  const returning = new Set<string>();
  const expensesPath = `expenses/${uid}/items/`;
  for (const path of new Set([...current.keys(), ...inFile.keys()])) {
    const expense = path.startsWith(expensesPath) ? now(path) : undefined;
    if (!expense || !isEntry(expense)) continue;
    if (expense.contributionId) claimed.add(expense.contributionId);
    if (!expense.recurringId) continue;
    paidDays.set(expense.recurringId, (paidDays.get(expense.recurringId) ?? new Set()).add(toLocalDateKey((expense.date as Timestamp).toDate())));
    if (!current.has(path)) returning.add(expense.recurringId);
  }
  // Before the expenses, so a run cut off in between is completed by the next one
  for (const id of returning) {
    const path = `recurringPayments/${uid}/items/${id}`;
    const template = current.get(path);
    const moved = template && isPayment(template) ? pastPaid(template, paidDays.get(id), inFile.get(path)) : null;
    if (moved) steps.push({ path, merge: true, data: moved });
  }

  for (const { path, kind, valid } of SECTIONS) {
    for (const write of fromFile.get(path(uid)) ?? []) {
      if (current.has(write.path)) continue;
      let data = write.data as DocumentData;
      if (!valid(data)) { damaged += 1; continue; }
      // Still on its way from this device: it will be saved under the same id
      if ((kind === 'expenses' || kind === 'incomes') && getItem(uid, write.path.slice(write.path.lastIndexOf('/') + 1))) continue;
      const step: Step = { path: write.path, data };

      if (kind === 'expenses' || kind === 'incomes') {
        const type = kind === 'expenses' ? 'expense' : 'income';
        step.month = toLocalMonthKey((data.date as Timestamp).toDate());
        const splits = Array.isArray(data.splits) ? data.splits as { categoryId?: string }[] : [];
        const goalPath = data.goalId && (data.goalOwnerId ?? uid) === uid ? `savingsGoals/${uid}/goals/${data.goalId}` : null;
        // Hidden from the family since the copy was made: it must not come back visible
        const hidden = [data.categoryId, ...splits.map((split) => split.categoryId)]
          .some((id) => now(`categories/${uid}/${type}/${id}`)?.isPrivate === true) || (goalPath && now(goalPath)?.isPrivate === true);
        if (hidden || !data.privacy) data = { ...data, privacy: hidden ? 'secret' : 'regular' };

        // Deleting this expense took its money out of a goal that is still here: both come back together
        const goal = goalPath ? current.get(goalPath) : undefined;
        if (goalPath && goal && isObject(goal.contributions ?? {})) {
          const gone = normalizeContributions(inFile.get(goalPath)?.contributions).filter((c) => c.id && !goal.contributions?.[c.id]);
          // Older expenses do not name their contribution; the deletion went by the amount, and so does this
          const entry = data.contributionId ? gone.find((c) => c.id === data.contributionId)
            : gone.filter((c) => !claimed.has(c.id!) && c.amount === data.amount && (!c.byId || c.byId === uid)).at(-1);
          if (entry && Number.isFinite(entry.amount)) {
            const { id, ...rest } = entry;
            claimed.add(id!);
            data = { ...data, contributionId: id };
            steps.push({ path: goalPath, update: true, data: {
              [`contributions.${id}`]: Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)),
              lastContributionId: id, currentAmount: increment(entry.amount),
            } });
          }
        }
      }
      // The app books every owed salary by itself. How many were really paid since the copy is not known
      if (path(uid).startsWith('recurringIncome/')) {
        let due = data.nextDueDate as string;
        while (due <= today) due = nextIncomeDueDate(due, data.dayOfMonth);
        data = { ...data, nextDueDate: due };
      }
      if (path(uid).startsWith('recurringPayments/')) {
        data = { ...data, ...pastPaid(data, paidDays.get(write.path.slice(write.path.lastIndexOf('/') + 1))) };
      }
      steps.push({ ...step, data });
      if (kind) counts[kind] += 1;
    }
  }

  // Limits and budget settings: only where nothing is set now
  const limits = (budgets.data()?.limits ?? {}) as Record<string, number>;
  const oldLimits = inFile.get(`budgets/${uid}`)?.limits;
  const missing = isObject(oldLimits)
    ? Object.entries(oldLimits).filter(([id, limit]) => !(id in limits) && typeof limit === 'number' && limit > 0) : [];
  if (missing.length > 0) steps.push({ path: `budgets/${uid}`, merge: true, data: { limits: Object.fromEntries(missing) } });
  const oldProfile = inFile.get(`users/${uid}`);
  const settings = profile.data() ?? {};
  if (oldProfile && BUDGET_FIELDS.every((field) => settings[field] === undefined)) {
    const data = Object.fromEntries(BUDGET_FIELDS.filter((field) => oldProfile[field] !== undefined).map((field) => [field, oldProfile[field]]));
    if (Object.keys(data).length > 0) steps.push({ path: `users/${uid}`, merge: true, data });
  }

  return {
    uid, counts, damaged, steps,
    exportedAt: typeof file.exportedAt === 'string' && toTimestamp(file.exportedAt) ? file.exportedAt : undefined,
    otherOwner: sourceUid === uid ? undefined : String(oldProfile?.name ?? ''),
    memory: file.localSuggestionMemory,
  };
}

/**
 * Moves a recurring payment past the occurrences whose expenses exist. Deleting
 * such an expense had moved it back, and a copy knows nothing of later
 * payments: either way «pay» would book the same bill again. Not simply past
 * today, as with income: a bill without an expense may really be unpaid.
 */
function pastPaid(template: DocumentData, paid: ReadonlySet<string> | undefined, copy?: DocumentData): Pick<DocumentData, 'nextDueDate' | 'isActive'> | null {
  let due = (template.nextDueDate as Timestamp).toDate();
  if (!paid?.has(toLocalDateKey(due))) return null;
  while (paid.has(toLocalDateKey(due))) due = nextOccurrence(due, template.frequency);
  // A skipped bill leaves a gap in the paid days: never stand earlier than the copy did
  if (copy && isPayment(copy) && copy.frequency === template.frequency && copy.nextDueDate.toDate() > due) due = copy.nextDueDate.toDate();
  const end = template.endDate instanceof Timestamp ? template.endDate.toDate().toISOString() : undefined;
  return { nextDueDate: Timestamp.fromDate(due), isActive: template.isActive !== false && !isScheduleCompleted(due.toISOString(), end) };
}

const PER_BATCH = 200; // each entry may also drop one month's total, and a batch holds 500 writes

export async function applyRestore(prepared: PreparedRestore, onProgress: (done: number, total: number) => void = () => {}): Promise<void> {
  const { uid, steps, memory } = prepared;
  const db = getDb();
  for (let from = 0, to = 0; from < steps.length; from = to) {
    if (isOffline()) throw new NeedsConnectionError();
    to = Math.min(from + PER_BATCH, steps.length);
    // A goal's money and the expense it came from are neighbours; never split them between two batches
    if (steps[to - 1].update) to -= 1;
    const part = steps.slice(from, to);
    const batch = writeBatch(db);
    for (const { path, data, update, merge } of part) {
      if (update) batch.update(doc(db, path), data);
      else batch.set(doc(db, path), data, { merge: merge === true });
    }
    // In the same batch, so no interruption can leave a total without its entries
    for (const month of new Set(part.flatMap((step) => step.month ?? []))) batch.delete(doc(db, 'monthlyStats', uid, 'months', month));
    await withLimit(batch.commit(), 60_000);
    onProgress(to, steps.length);
  }
  restoreMemory(uid, memory);
}

/** Which categories go with which shop lives on the device; a new phone has none. */
function restoreMemory(uid: string, memory: unknown): void {
  if (!isObject(memory) || !isObject(memory.merchants)) return;
  try {
    const key = suggestionMemoryStorageKey(uid);
    const now = JSON.parse(localStorage.getItem(key) ?? 'null') as { recents?: unknown[] } | null;
    if (!now?.recents?.length) localStorage.setItem(key, JSON.stringify({ ...memory, uid }));
  } catch { /* suggestions build up again by themselves */ }
}
