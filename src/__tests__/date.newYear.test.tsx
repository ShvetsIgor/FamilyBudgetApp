import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { enUS } from 'date-fns/locale';
import { extractDate } from '@/features/chat/parser/parseDate';
import { formatDayMonth, yearlessDateKey, withoutGuessedYear } from '@/shared/utils/yearlessDate';
import { earlierMonths, historyMonths } from '@/shared/utils/historyMonths';
import { sanitizeReceipt } from '@/features/ai/receiptParser/receipt';
import { parseExpenseText } from '@/features/ai/expenseParser/parseExpenseText';
import { useLastEntryMonth } from '@/shared/hooks/useLastEntryMonth';
import { MonthBar } from '@/shared/components/MonthBar';

vi.mock('@/shared/hooks/useT', () => ({ useT: () => (key: string) => key }));
vi.mock('@/shared/hooks/useDateFnsLocale', () => ({ useDateFnsLocale: () => enUS }));

describe('historyMonths', () => {
  it('keeps the year before on 1 January', () => {
    const months = historyMonths('2027-01');
    expect(months).toHaveLength(12);
    expect(months[0]).toBe('2026-02');
    expect(months.slice(-2)).toEqual(['2026-12', '2027-01']);
  });

  it('is the whole calendar year in December, and grows a year at a time without a gap', () => {
    const months = historyMonths('2026-12');
    expect([months[0], months.at(-1)]).toEqual(['2026-01', '2026-12']);
    const added = earlierMonths(months[0]);
    expect([added[0], added.at(-1)]).toEqual(['2025-01', '2025-12']);
    expect(historyMonths('2026-12', added[0])).toEqual([...added, ...months]);
  });
});

describe('entries dated ahead', () => {
  it('extend the list to their month, a year at most', () => {
    expect(historyMonths('2026-12', null, '2027-02').slice(-3)).toEqual(['2026-12', '2027-01', '2027-02']);
    expect(historyMonths('2026-12', null, '2026-05').at(-1)).toBe('2026-12');
    expect(historyMonths('2026-12', null, '2099-01').at(-1)).toBe('2027-12');
  });

  it('are found in the store and in the database, never those of the current month', async () => {
    const none = vi.fn(async () => null);
    const loaded = [{ date: '2026-12-30T10:00:00' }, { date: '2027-02-05T10:00:00' }];
    expect(renderHook(() => useLastEntryMonth('u', '2026-12', loaded, none)).result.current).toBe('2027-02');
    const stored = vi.fn(async () => '2027-01');
    const { result } = renderHook(() => useLastEntryMonth('u', '2026-12', loaded.slice(0, 1), stored));
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toBe('2027-01'));
  });
});

describe('a day without a year', () => {
  it('is the coming one when close, else the last one', () => {
    expect(yearlessDateKey(12, 30, '2027-01-02')).toBe('2026-12-30');
    expect(yearlessDateKey(1, 5, '2026-12-28')).toBe('2027-01-05');
    expect(yearlessDateKey(5, 9, '2026-06-01')).toBe('2026-05-09');
    expect(yearlessDateKey(3, 3, '2026-10-10')).toBe('2026-03-03'); // seven months back, not five ahead
    expect(yearlessDateKey(1, 1, '2026-07-10')).toBe('2026-01-01');
    expect(yearlessDateKey(12, 1, '2026-05-10')).toBe('2025-12-01');
    expect(yearlessDateKey(2, 29, '2028-01-10')).toBe('2028-02-29');
    expect(yearlessDateKey(2, 29, '2027-03-01')).toBeNull();
    expect(yearlessDateKey(2, 30, '2028-01-10')).toBeNull();
  });

  it('is read back without a year only when it is that one', () => {
    const now = new Date(2027, 0, 2);
    expect(formatDayMonth(new Date(2026, 11, 30), enUS, now)).toBe('30 December');
    expect(formatDayMonth(new Date(2027, 11, 30), enUS, now)).toBe('30 December 2027');
    expect(formatDayMonth(new Date(2026, 0, 2), enUS, now)).toBe('2 January 2026');
  });
});

describe('dates read on 2 January 2027', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 0, 2, 10) }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('income typed with a day only', () => {
    expect(extractDate('+500 30.12')?.date).toBe('2026-12-30');
    expect(extractDate('+500 30 декабря')?.date).toBe('2026-12-30');
    expect(extractDate('+500 30.12.2027')?.date).toBe('2027-12-30');
    expect(extractDate('+500 30.12.27')?.date).toBe('2027-12-30');
    expect(extractDate('+500 5 января')?.date).toBe('2027-01-05');
    expect(extractDate('+500 31.02')).toBeNull();
    expect(extractDate('+500 5 марта 2025')).toMatchObject({ date: '2025-03-05', rest: '+500' });
    // An amount after the month is not its year
    expect(extractDate('+ зарплата 1 августа 8000')).toMatchObject({ date: '2026-08-01', rest: '+ зарплата  8000' });
    expect(extractDate('+ зарплата 5 декабря 2000')).toMatchObject({ date: '2026-12-05', rest: '+ зарплата  2000' });
    expect(extractDate('+ зарплата 5 декабря 2025 8000')).toMatchObject({ date: '2025-12-05', rest: '+ зарплата  8000' });
    expect(extractDate('+500 позавчера')).toMatchObject({ date: '2026-12-31', rest: '+500' });
    expect(extractDate('+500 послезавтра')).toMatchObject({ date: '2027-01-04', rest: '+500' });
  });

  it('the model’s guess of a year is corrected, a year the person wrote is not', () => {
    const today = '2027-01-02';
    expect(withoutGuessedYear('2027-12-30', 'coffee 20 30.12', today)).toBe('2026-12-30');
    expect(withoutGuessedYear('2027-12-30', 'coffee 5.27 on 30 December', today)).toBe('2026-12-30');
    expect(withoutGuessedYear('2027-12-30', 'кофе 20 тридцатого декабря', today)).toBe('2026-12-30');
    expect(withoutGuessedYear('2027-12-30', 'кофе 30 декабря 27 шекелей', today)).toBe('2026-12-30');
    expect(withoutGuessedYear('2027-12-30', 'קפה 20 ב30 בדצמבר', today)).toBe('2026-12-30');
    expect(withoutGuessedYear('2027-12-30', 'кофе 20 30 декабря 27 года', today)).toBe('2027-12-30');
    expect(withoutGuessedYear('2027-08-27', 'insurance 500 in 8 months', today)).toBe('2027-08-27');
    expect(withoutGuessedYear('2028-03-05', 'rent 500 on 5 March next year', today)).toBe('2028-03-05');
    for (const [date, text] of [
      ['2027-12-01', 'страховка 500 1 декабря этого года'], ['2027-12-01', 'insurance 500 on 1 December this year'],
      ['2027-12-30', 'coffee 20 30-Dec-27'], ['2027-06-01', 'аренда 5000 с 1 июня через полгода'],
      ['2027-04-02', 'market 500 in 3 months'], ['2027-05-27', 'майка 50 через 5 месяцев'], ['2028-03-02', 'market 500 in a year'],
    ]) expect(withoutGuessedYear(date, text, today), text).toBe(date);
    expect(withoutGuessedYear('2027-12-30', 'кофе 20 30 декабря через приложение', today)).toBe('2026-12-30');
    expect(withoutGuessedYear('2028-02-29', 'coffee 20 29.02', '2027-03-01')).toBeNull();
    expect(withoutGuessedYear('2027-12-30', 'coffee 20 30.12.27', today)).toBe('2027-12-30');
    expect(withoutGuessedYear('2027-12-30', 'coffee 20 30 December 2027', today)).toBe('2027-12-30');
    expect(withoutGuessedYear('2027-01-09', 'rent 900 next week', today)).toBe('2027-01-09');
    expect(withoutGuessedYear('2026-01-02', 'coffee 20 a year ago', today)).toBe('2026-01-02');
    expect(withoutGuessedYear('2027-02-30', 'coffee 20', today)).toBe('2027-02-30');
  });

  it('holds for what the parser returns, which Siri saves without asking', async () => {
    vi.stubEnv('GROQ_API_KEY', 'k');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({
      amount: 20, currency: null, merchant: null, description: 'coffee', categoryId: 'c', suggestedCategoryName: null,
      date: '2027-12-30', confidence: 1, needsClarification: false, clarificationQuestion: null,
    }) } }] }) })));
    const result = await parseExpenseText({
      text: 'coffee 20 30.12', categories: [{ id: 'c', name: 'Coffee' }], defaultCurrency: 'ILS', language: 'en', todayKey: '2027-01-02',
    });
    expect(result).toMatchObject({ date: '2026-12-30', needsClarification: false });
  });

  it('a receipt from last week is not filed under today', () => {
    const opts = { categoryIds: [], defaultCurrency: 'ILS' as const, todayKey: '2027-01-02' };
    const date = (value: string) => {
      const result = sanitizeReceipt({ total: 10, currency: null, merchant: null, items: [], date: value }, opts);
      return result.ok && result.receipt.date;
    };
    expect(date('2027-12-30')).toBe('2026-12-30');
    expect(date('2027-01-03')).toBe('2027-01-02');
    expect(date('2027-10-01')).toBe('2027-01-02'); // day and month swapped: today is closer than last October
  });
});

describe('MonthBar', () => {
  it('names the year of older months and adds earlier ones on demand', () => {
    Element.prototype.scrollIntoView = vi.fn();
    const onSelect = vi.fn();
    render(<MonthBar currentMonth="2027-01" selected="2027-01" onSelect={onSelect} />);
    expect(screen.getByRole('button', { name: 'Jan' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Dec 2026' }));
    expect(onSelect).toHaveBeenCalledWith('2026-12');
    expect(screen.queryByRole('button', { name: 'Jan 2026' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /common.earlier/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Feb 2025' }));
    expect(onSelect).toHaveBeenLastCalledWith('2025-02');
  });
});
