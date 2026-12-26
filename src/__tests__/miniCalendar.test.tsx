/** The date picker's grid follows the week start chosen in Settings. */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { store } from '@/store/store';
import { setLanguage, setWeekStart } from '@/features/ui/store/uiSlice';
import { MiniCalendar } from '@/shared/components/MiniCalendar';

const show = (value: string, onChange = vi.fn()) => {
  const { container } = render(<Provider store={store}><MiniCalendar value={value} onChange={onChange} color="#000" /></Provider>);
  const [head, days] = [...container.querySelectorAll('.grid')];
  return {
    onChange,
    names: [...head.children].map((el) => el.textContent),
    /** The weekday heading a day of the month sits under. */
    under: (day: number) => head.children[[...days.children].findIndex((el) => el.textContent === String(day)) % 7].textContent,
  };
};
afterEach(() => { cleanup(); store.dispatch(setWeekStart('monday')); });

describe('MiniCalendar', () => {
  it.each([['monday', 'Mo', 'Su'], ['sunday', 'Su', 'Sa']] as const)('starts the week on %s', (weekStart, first, last) => {
    store.dispatch(setLanguage('en'));
    store.dispatch(setWeekStart(weekStart));
    // Months opening on a Sunday, a Monday and a Tuesday; the 1st stays under its real weekday
    for (const [value, weekday] of [['2026-11-15', 'Su'], ['2026-06-15', 'Mo'], ['2026-12-15', 'Tu']]) {
      const { names, under } = show(value);
      expect([names[0], names[6]]).toEqual([first, last]);
      expect(under(1)).toBe(weekday);
      cleanup();
    }
  });

  it('picks the tapped day', () => {
    store.dispatch(setWeekStart('sunday'));
    const { onChange } = show('2026-12-15');
    fireEvent.click(screen.getByRole('button', { name: '26' }));
    expect(onChange).toHaveBeenCalledWith('2026-12-26');
  });
});
