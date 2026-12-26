import { subMonths } from 'date-fns';
import { toLocalMonthKey } from '@/shared/utils/dateKey';

export const REPORT_RANGES = ['month', 'last', '3m', '6m', '12m'] as const;
export type ReportRange = (typeof REPORT_RANGES)[number];

/** Month keys a range covers, oldest first. */
export function reportMonthKeys(range: ReportRange, now: Date): string[] {
  if (range === 'last') return [toLocalMonthKey(subMonths(now, 1))];
  const count = { month: 1, '3m': 3, '6m': 6, '12m': 12 }[range];
  return Array.from({ length: count }, (_, i) => toLocalMonthKey(subMonths(now, count - 1 - i)));
}

/** The month a single-month report is compared with; longer ranges have none. */
export function comparedMonthKey(range: ReportRange, now: Date): string | null {
  if (range === 'month') return toLocalMonthKey(subMonths(now, 1));
  if (range === 'last') return toLocalMonthKey(subMonths(now, 2));
  return null;
}
