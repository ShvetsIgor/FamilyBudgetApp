'use client';

import { useAppDispatch, useAppSelector } from '@/store/store';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import { resultsShown } from './searchSlice';

const STEP = 100;

/** Thousands of rows would freeze a phone: a hundred at a time, starting over for new words. */
export function useResultLimit<T extends { date: string }>(kind: 'expense' | 'income', query: string, results: T[]) {
  const dispatch = useAppDispatch();
  const limit = useAppSelector((s) => (s.search.shown.query === query && s.search.shown[kind]) || STEP);
  let end = Math.min(limit, results.length);
  // A day is shown whole, or its total would lie
  const lastDay = end > 0 && end < results.length ? toLocalDateKey(results[end - 1].date) : null;
  while (lastDay && end < results.length && toLocalDateKey(results[end].date) === lastDay) end += 1;
  return {
    shown: end < results.length ? results.slice(0, end) : results,
    hidden: results.length - end,
    showMore: () => dispatch(resultsShown({ query, kind, limit: end + STEP })),
  };
}
