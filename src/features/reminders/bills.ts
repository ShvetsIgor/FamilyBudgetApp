import { parseISO } from 'date-fns';
import { nextOccurrence } from '@/features/recurring/utils/schedule';
import { formatAmount } from '@/shared/utils/currency';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import type { TFunc } from '@/shared/utils/makeT';
import type { Currency, RecurringFrequency } from '@/shared/types';

/** What a reminder needs to know about a recurring payment. Days are 'yyyy-MM-dd' keys of the OWNER's calendar. */
export interface Bill {
  id: string;
  name: string;
  amount: number;
  currency: Currency;
  frequency: RecurringFrequency;
  reminderDays: number;
  isActive: boolean;
  dueKey: string;
  endKey?: string;
}
export interface DueBill extends Bill { days: number }

/** A phone that was silent for longer is not told about everything it missed. */
const MAX_GAP_DAYS = 7;
const MAX_LINES = 4;

function dayNumber(key: string): number {
  const [year, month, day] = key.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

/**
 * The stored date moves only when the payment is marked as paid. One paid at
 * the bank and never marked here must still be reminded of next month, so the
 * occurrences after a missed one count too; the latest of them is spoken of.
 */
function dueDay(bill: Bill, today: number, isMoment: (days: number) => boolean): number | undefined {
  let found: number | undefined;
  for (let key = bill.dueKey; !(bill.endKey && key > bill.endKey);) {
    const days = dayNumber(key) - today;
    if (isMoment(days)) found = days;
    if (!(days < 0)) break; // the next one is not of interest until this one has passed
    const next: Date | undefined = nextOccurrence(parseISO(key), bill.frequency);
    if (!next) break; // a stored frequency this version does not know
    key = toLocalDateKey(next);
  }
  return found;
}

/**
 * Three reminders per payment: `reminderDays` ahead, on the day, and once more
 * the day after when it is still not marked as paid.
 *
 * `lastKey` is the last day reminders were looked at. A moment that fell on a
 * skipped day (server missed its run, app not opened) is still reported.
 */
export function billsToRemind(bills: readonly Bill[], todayKey: string, lastKey?: string): DueBill[] {
  const today = dayNumber(todayKey);
  const gap = lastKey ? Math.min(Math.max(today - dayNumber(lastKey), 0), MAX_GAP_DAYS) : 1;
  return bills
    .filter((bill) => bill.isActive)
    .flatMap((bill) => {
      const days = dueDay(bill, today, (left) => [bill.reminderDays, 0, -1].some((moment) => left <= moment && left + gap > moment));
      return days === undefined ? [] : { ...bill, days };
    })
    .sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
}

export interface ReminderMessage { title: string; body: string; url: string }

export function reminderMessage(due: readonly DueBill[], t: TFunc): ReminderMessage {
  const when = ({ days }: DueBill) => days < 0 ? t('recurring.overdueDays', { n: -days })
    : days === 0 ? t('reminders.today') : days === 1 ? t('reminders.tomorrow') : t('recurring.inDays', { n: days });
  if (due.length === 1) {
    const [bill] = due;
    return { title: bill.name, body: `${when(bill)} · ${formatAmount(bill.amount, bill.currency)}`, url: `/recurring/${bill.id}` };
  }
  const lines = due.slice(0, MAX_LINES).map((bill) => `${bill.name} · ${when(bill)} · ${formatAmount(bill.amount, bill.currency)}`);
  if (due.length > MAX_LINES) lines.push(t('reminders.more', { n: due.length - MAX_LINES }));
  return { title: t('reminders.several', { n: due.length }), body: lines.join('\n'), url: '/recurring' };
}
