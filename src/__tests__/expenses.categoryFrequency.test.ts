import { describe, it, expect } from 'vitest';
import { mostUsedCategoryIds } from '@/features/expenses/utils/categoryFrequency';
import type { SerializableExpense } from '@/shared/types';

const spend = (categoryId: string, day: number, extra: Partial<SerializableExpense> = {}) => ({
  id: `${categoryId}-${day}`, categoryId, isRecurring: false,
  date: new Date(2026, 11, day, 12).toISOString(), ...extra,
}) as SerializableExpense;

describe('mostUsedCategoryIds', () => {
  it('ranks by number of purchases, not by the last one', () => {
    expect(mostUsedCategoryIds([spend('fuel', 20), spend('food', 1), spend('food', 2)], '2026-12')).toEqual(['food', 'fuel']);
  });

  it('gives a tie to the category used later', () => {
    expect(mostUsedCategoryIds([spend('food', 3), spend('fuel', 5)], '2026-12')).toEqual(['fuel', 'food']);
  });

  it('ignores other months and recurring payments', () => {
    const list = [
      spend('food', 2),
      spend('rent', 3, { isRecurring: true }), spend('rent', 4, { recurringId: 'r1' }),
      spend('fuel', 0), spend('fuel', -1),
    ];
    expect(mostUsedCategoryIds(list, '2026-12')).toEqual(['food']);
  });
});
