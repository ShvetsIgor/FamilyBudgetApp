import type { AppDispatch, RootState } from '@/store/store';
import { fetchExpensePage } from '@/features/expenses/services/expensesService';
import { forgetExpenses, syncMonthExpenses } from '@/features/expenses/store/expensesSlice';
import { fetchIncomePage } from '@/features/income/services/incomeService';
import { forgetIncomes, syncMonthIncome } from '@/features/income/store/incomeSlice';
import type { EntryPage, ReadSource } from '@/shared/services/readSource';
import { historyReadEnded, historyReadStarted } from './searchSlice';

/** What another device changed in an old month shows up after this long. */
export const HISTORY_FRESH_MS = 60 * 60 * 1000;

interface Entry { id: string; updatedAt: string; pending?: string }

/** Newest page first, each put in the store as it arrives, so results grow while older months load. */
async function readAll<T extends Entry>({ source, fetchPage, stored, add, remove, active }: {
  source: ReadSource;
  fetchPage: (source: ReadSource, after?: EntryPage<T>['next']) => Promise<EntryPage<T>>;
  stored: () => T[];
  add: (list: T[]) => void;
  remove: (ids: string[]) => void;
  active: () => boolean;
}): Promise<void> {
  const startedAt = new Date().toISOString();
  const before = stored().map((entry) => entry.id);
  const seen = new Set<string>();
  let next: EntryPage<T>['next'];
  do {
    const page = await fetchPage(source, next);
    if (!active()) return;
    add(page.list);
    page.list.forEach((entry) => seen.add(entry.id));
    next = page.next;
  } while (next);
  if (source !== 'server') return;
  // Known before, not on the server and not touched here meanwhile: deleted on another device
  const current = new Map(stored().map((entry) => [entry.id, entry]));
  const gone = before.filter((id) => !seen.has(id) && !current.get(id)?.pending && (current.get(id)?.updatedAt ?? startedAt) < startedAt);
  if (gone.length > 0) remove(gone);
}

/** Brings the entries of every month into the store. Firestore cannot search text, so the search runs over them here. */
export async function loadHistory(dispatch: AppDispatch, getState: () => RootState): Promise<void> {
  const userId = getState().auth.user?.id;
  const { history, readAt } = getState().search;
  if (!userId || history === 'loading') return;
  if (history === 'ready' && Date.now() - readAt < HISTORY_FRESH_MS) return;

  dispatch(historyReadStarted());
  const { run } = getState().search;
  const session = getState().auth.sessionVersion;
  const active = () => getState().auth.sessionVersion === session && getState().search.run === run;

  const read = (source: ReadSource) => Promise.all([
    readAll({
      source, active,
      fetchPage: (from, after) => fetchExpensePage(userId, from, after),
      stored: () => getState().expenses.list,
      add: (list) => dispatch(syncMonthExpenses({ month: '', list, knownIds: [], partial: true })),
      remove: (ids) => dispatch(forgetExpenses(ids)),
    }),
    readAll({
      source, active,
      fetchPage: (from, after) => fetchIncomePage(userId, from, after),
      stored: () => getState().income.list,
      add: (list) => dispatch(syncMonthIncome({ month: '', list, knownIds: [], partial: true })),
      remove: (ids) => dispatch(forgetIncomes(ids)),
    }),
  ]);

  try {
    await read('server');
    if (active()) dispatch(historyReadEnded({ readAt: Date.now() }));
  } catch {
    if (active()) await read('cache').catch(() => {});
    if (active()) dispatch(historyReadEnded({ readAt: null }));
  }
}
