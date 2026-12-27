'use client';

import { useEffect, useRef, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { useT } from '@/shared/hooks/useT';
import { cn } from '@/shared/utils/cn';
import { earlierMonths, historyMonths } from '@/shared/utils/historyMonths';

const CHIP = 'min-h-11 shrink-0 rounded-full px-3.5 text-sm font-bold transition-colors';

/** The months of a list, oldest first; «Earlier» adds a year at a time. */
export function MonthBar({ currentMonth, lastMonth, selected, onSelect }: {
  currentMonth: string;
  /** The latest month with an entry dated ahead */
  lastMonth?: string | null;
  selected: string;
  onSelect: (month: string) => void;
}) {
  const t = useT();
  const locale = useDateFnsLocale();
  const barRef = useRef<HTMLDivElement>(null);
  const [firstMonth, setFirstMonth] = useState<string | null>(null);
  /** What the bar should bring into view: the chosen month, or the newest of the months just added */
  const [focus, setFocus] = useState<string | null>(null);
  const months = historyMonths(currentMonth, firstMonth, lastMonth);
  const inView = focus ?? selected;

  useEffect(() => {
    barRef.current?.querySelector(`[data-month="${inView}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }, [inView]);

  function showEarlier() {
    const added = earlierMonths(months[0]);
    setFirstMonth(added[0]);
    setFocus(added[added.length - 1]);
  }

  return (
    <div
      ref={barRef}
      className="flex gap-1.5 overflow-x-auto px-4 pt-3 pb-2 scrollbar-none [-webkit-overflow-scrolling:touch] lg:px-0"
      style={{ background: 'hsl(var(--card))' }}
    >
      <button onClick={showEarlier} className={cn(CHIP, 'text-primary')}>← {t('common.earlier')}</button>
      {months.map((month) => {
        const on = month === selected;
        return (
          <button
            key={month}
            data-month={month}
            aria-pressed={on}
            onClick={() => { setFocus(null); onSelect(month); }}
            className={cn(CHIP, 'whitespace-nowrap capitalize',
              on ? 'bg-primary text-primary-foreground shadow-sm' : 'bg-muted text-muted-foreground hover:text-foreground')}
          >
            {format(parseISO(`${month}-01`), month.slice(0, 4) === currentMonth.slice(0, 4) ? 'LLL' : 'LLL yyyy', { locale })}
          </button>
        );
      })}
    </div>
  );
}
