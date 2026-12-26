import type { SavingsGoal } from '@/shared/types';
import { backfillContributionsShape, backfillGoalPrivacy, fetchGoals } from './savingsService';

/** The owner's goals for the store. Every first load also migrates goals saved in an older shape. */
export async function loadOwnGoals(userId: string, options?: { fromServer?: boolean }): Promise<SavingsGoal[]> {
  const goals = await fetchGoals(userId, options);
  // Pre-privacy goals lack the isPrivate field and would drop out of the
  // family view (equality filters skip missing fields) — backfill once
  backfillGoalPrivacy(userId, goals).catch(() => {});
  // Legacy array-shaped contributions → map with stable ids (family
  // contribution rules require the map shape) — owner-side, once
  backfillContributionsShape(userId, goals).catch(() => {});
  return goals;
}
