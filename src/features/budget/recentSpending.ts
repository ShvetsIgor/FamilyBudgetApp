import type { SerializableExpense } from '@/shared/types';
import { raisedCategoryIds } from './utils/limitAlerts';

/**
 * Entries recorded a moment ago on this device. Every save goes through a few
 * services, not through one screen, so they report here and `LimitNotice` says
 * what is left of a limit wherever the person lands afterwards.
 */
export interface RecentSpending {
  id: string;
  categoryIds: string[];
}

/** Long enough to read two lines, gone before the next purchase */
const SHOWN_MS = 12_000;
const NOTHING: RecentSpending[] = [];

let recent = NOTHING;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: RecentSpending[]) {
  recent = next;
  listeners.forEach((listener) => listener());
}

export function noteSpending(expense: SerializableExpense, previous?: SerializableExpense): void {
  const categoryIds = raisedCategoryIds(expense, previous);
  if (categoryIds.length === 0) return;
  clearTimeout(timer);
  timer = setTimeout(forgetSpending, SHOWN_MS);
  // Purchases of one message are recorded one after another and are told about together
  set([...recent.filter((entry) => entry.id !== expense.id), { id: expense.id, categoryIds }]);
}

export function forgetSpending(): void {
  clearTimeout(timer);
  if (recent !== NOTHING) set(NOTHING);
}

export const recentSpending = () => recent;
export const noSpending = () => NOTHING;

export function onSpending(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
