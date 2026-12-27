import { toLocalMonthKey } from '@/shared/utils/dateKey';

interface Entry { id: string; date: string; updatedAt: string; pending?: string }

export interface MonthSync<T extends Entry> {
  month: string;
  /** What the server holds for that month */
  list: T[];
  /** Ids in the store when the read began */
  knownIds: string[];
  /** Another month than the current one: whether the current one is loaded stays as it was */
  otherMonth?: boolean;
  /** Read from this device only: it may lack entries, so nothing is removed for being absent */
  partial?: boolean;
}

/**
 * The ids to pass as `knownIds`. One still being sent is left out: it may reach
 * the server after this read, and its absence would look like a deletion.
 */
export const knownIdsOf = (list: readonly Entry[]) => list.filter((entry) => !entry.pending).map((entry) => entry.id);

/**
 * Brings one month up to date with the server without undoing what happened
 * on this device while the read was running: an entry added meanwhile stays,
 * one deleted meanwhile does not come back, a newer local edit wins,
 * and one the server has never seen is not taken for a deleted one.
 */
export function syncMonth<T extends Entry>(
  current: T[], { month, list, knownIds, partial }: MonthSync<T>, deletedIds: readonly string[] = [],
): T[] {
  const known = new Set([...knownIds, ...deletedIds]);
  const local = new Map(current.map((entry) => [entry.id, entry]));
  const incoming = new Set(list.map((entry) => entry.id));
  return [
    ...list
      .filter((entry) => local.has(entry.id) || !known.has(entry.id))
      .map((entry) => {
        const mine = local.get(entry.id);
        return mine && mine.updatedAt > entry.updatedAt ? mine : entry;
      }),
    ...current.filter((entry) => !incoming.has(entry.id)
      && (partial || entry.pending || toLocalMonthKey(entry.date) !== month || !known.has(entry.id))),
  ];
}
