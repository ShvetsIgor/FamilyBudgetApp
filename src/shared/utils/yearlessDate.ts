import { format } from 'date-fns';
import type { Locale } from 'date-fns';
import { toLocalDateKey } from './dateKey';

/** How far ahead a day named without a year may still be: entries are mostly about the past. */
const AHEAD_DAYS = 60;

function dayNumber(year: number, month: number, day: number): number | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.getTime() / 86_400_000 : null;
}

/** Whole days from today to the day; negative for the past. */
export function daysAhead(dateKey: string, todayKey: string): number {
  const number = (key: string) => {
    const [year, month, day] = key.split('-').map(Number);
    return Date.UTC(year, month - 1, day) / 86_400_000;
  };
  return number(dateKey) - number(todayKey);
}

/**
 * «30 December» without a year: the coming one when it is close, otherwise the
 * last one. On 2 January that is last week; on 28 December «5 January» is next
 * week; «3 March» in October is this year's. Null when there was no such day.
 */
export function yearlessDateKey(month: number, day: number, todayKey: string): string | null {
  const thisYear = Number(todayKey.slice(0, 4));
  for (const year of [thisYear + 1, thisYear, thisYear - 1]) {
    if (dayNumber(year, month, day) === null) continue;
    const key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (daysAhead(key, todayKey) <= AHEAD_DAYS) return key;
  }
  return null;
}

/** Month names by number, whole words only: «market» and «майка» are not months. */
const MONTH_NAMES = [
  'янв(?:ар[ьяе])?|jan(?:uary)?|ינואר', 'фев(?:р(?:ал[ьяе])?)?|feb(?:ruary)?|פברואר',
  'мар(?:т[ае]?)?|mar(?:ch)?|מרץ|מרס', 'апр(?:ел[ьяе])?|apr(?:il)?|אפריל', 'ма[йяе]|may|מאי',
  'июн[ьяе]?|june?|יוני', 'июл[ьяе]?|july?|יולי', 'авг(?:уст[ае]?)?|aug(?:ust)?|אוגוסט',
  'сен(?:т(?:ябр[ьяе])?)?|sept?(?:ember)?|ספטמבר', 'окт(?:ябр[ьяе])?|oct(?:ober)?|אוקטובר',
  'ноя(?:бр[ьяе])?|nov(?:ember)?|נובמבר', 'дек(?:абр[ьяе])?|dec(?:ember)?|דצמבר',
];

/** Words that place the day in time, so the year was not left out. */
const YEAR_IN_WORDS = [
  'следующ|будущ|эт(?:ого|ом)\\s+год|(?<!\\p{L})(?:next|this\\s+year)(?!\\p{L})|הבא|השנה|בעוד',
  'через\\s+(?:[\\d\\p{L}]+\\s+){0,2}(?:пол\\s?года|год|лет|месяц|недел|день|дня|дней)',
  '(?<!\\p{L})in\\s+(?:[\\d\\p{L}]+\\s+){1,2}(?:day|week|month|year)',
].join('|');

/**
 * A date the model read out of `text`. One far ahead, from a day and month
 * whose year the text never names, was completed with the wrong year. A year
 * the person did write is kept, and so is «in 8 months» or «next March».
 * Null when no such day fits: better asked about than saved a year ahead.
 */
export function withoutGuessedYear(dateKey: string, text: string, todayKey: string): string | null {
  const [year, month, day] = dateKey.split('-').map(Number);
  if (!(daysAhead(dateKey, todayKey) > AHEAD_DAYS) || dayNumber(year, month, day) === null) return dateKey;
  const yy = String(year).slice(2);
  const name = `(?<!\\p{L})[בלמ]?(?:${MONTH_NAMES[month - 1]})(?!\\p{L})`;
  const numeric = `(?<![\\d.,/-])(?:0?${day}[./-]0?${month}|0?${month}[./-]0?${day})(?!\\d)`;
  const has = (pattern: string) => new RegExp(pattern, 'iu').test(text);
  const dayWithoutYear = (has(name) || has(numeric))
    && !has(`(?<!\\d)${year}(?!\\d)`)
    && !has(`${numeric}[./-]${yy}(?!\\d)`)
    && !has(`${name}(?:[./-]${yy}(?!\\d)|\\s*['’]${yy}(?!\\d)|\\s*${yy}\\s*(?:г(?!\\p{L})|год))`)
    && !has(YEAR_IN_WORDS);
  return dayWithoutYear ? yearlessDateKey(month, day, todayKey) : dateKey;
}

/** The counterpart for reading: the year is printed unless the same words, typed now, would mean this very day. */
export function formatDayMonth(date: Date, locale: Locale, now = new Date()): string {
  const typedNow = yearlessDateKey(date.getMonth() + 1, date.getDate(), toLocalDateKey(now));
  return format(date, typedNow === toLocalDateKey(date) ? 'd MMMM' : 'd MMMM yyyy', { locale });
}
