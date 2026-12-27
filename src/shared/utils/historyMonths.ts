import { addMonths, format, parseISO } from 'date-fns';

const shift = (month: string, by: number) => format(addMonths(parseISO(`${month}-01`), by), 'yyyy-MM');

/**
 * Month keys a list offers, oldest first, ending with the current one: the last
 * twelve, or from `firstMonth` on. They must never start at January of the
 * current year: on 1 January that would hide everything before it. Entries
 * dated ahead extend the list to `lastMonth`, a year at most.
 */
export function historyMonths(currentMonth: string, firstMonth: string | null = null, lastMonth: string | null = null): string[] {
  const twelve = shift(currentMonth, -11);
  const start = firstMonth && firstMonth < twelve ? firstMonth : twelve;
  const limit = shift(currentMonth, 12);
  const end = !lastMonth || lastMonth < currentMonth ? currentMonth : lastMonth > limit ? limit : lastMonth;
  const months: string[] = [];
  for (let month = start; month <= end; month = shift(month, 1)) months.push(month);
  return months;
}

/** The twelve months right before the first one shown, oldest first. */
export function earlierMonths(firstShown: string): string[] {
  return Array.from({ length: 12 }, (_, i) => shift(firstShown, i - 12));
}
