import { describe, expect, it, vi } from 'vitest';
vi.mock('@/shared/lib/firebase', () => ({ getDb: () => ({}) }));
import { editedCardData, type CardEntry } from '@/features/chat/services/savedCardSync';

const written = new Date(2026, 11, 10, 15);
const day = (d: number) => new Date(2026, 11, d, 12).toISOString();
const entry = (over: Partial<CardEntry> = {}): CardEntry =>
  ({ amount: 5000, currency: 'ILS', categoryId: 'salary-x', date: day(10), splits: [], ...over });
const salary = { id: 'salary-x', name: 'Моя зарплата', icon: 'cash', color: '#10b981' };
const bonus = { id: 'bonus-x', name: 'Бонусы', icon: 'star', color: '#abcdef' };
const card = { icon: 'cash', color: '#10b981', title: 'Моя зарплата', catName: null, groupName: null, amount: 5000, currency: '₪', isIncome: true, incomeId: 'i1' };

describe('editedCardData', () => {
  it('carries the corrected amount and marks the card, touching nothing else', () => {
    expect(editedCardData(card, entry(), entry({ amount: 7000 }), written, { language: 'ru', category: salary }))
      .toEqual({ ...card, amount: 7000, edited: true });
  });
  it('fixes the money even when the caller gives no display data', () => {
    expect(editedCardData(card, entry(), entry({ amount: 7000 }), written).amount).toBe(7000);
  });
  it('repairs a card left stale by an earlier edit', () => {
    expect(editedCardData(card, entry({ amount: 7000 }), entry({ amount: 7000 }), written).amount).toBe(7000);
  });
  it('returns the same card when nothing it shows changed', () => {
    expect(editedCardData(card, entry(), entry(), written, { language: 'ru', category: salary })).toBe(card);
  });
  it('renames the card when the category changes', () => {
    expect(editedCardData(card, entry(), entry({ categoryId: 'bonus-x' }), written, { language: 'ru', category: bonus }))
      .toMatchObject({ title: 'Бонусы', icon: 'star', color: '#abcdef' });
  });
  it('keeps the merchant as the title and updates the category beside it', () => {
    const chat = { ...card, title: 'Ошер', catName: 'Продукты', groupName: 'Еда' };
    const e = entry({ store: 'Ошер' });
    expect(editedCardData(chat, e, { ...e, categoryId: 'bonus-x' }, written, { language: 'ru', category: bonus, folder: null }))
      .toMatchObject({ title: 'Ошер', catName: 'Бонусы', groupName: null });
  });
  it('dates the card relative to the day it was written, not to today', () => {
    const at = (d: number) => editedCardData(card, entry({ date: day(1) }), entry({ date: day(d) }), written, { language: 'ru', category: salary }).hint;
    expect(at(10)).toBeUndefined();
    expect(at(9)).toBe('Вчера');
    expect(at(5)).toBe('5 декабря');
  });
  it('updates the number of split rows', () => {
    expect(editedCardData(card, entry(), entry({ splits: [1, 2, 3] }), written, { language: 'ru', category: salary }).hint)
      .toBe('Разбивка · 3 позиции');
  });
  it('drops the «Unsorted» note once the expense is classified', () => {
    const later = { ...card, hint: 'Сохранено в «Неразобранное»' };
    expect(editedCardData(later, entry({ categoryId: 'unsorted' }), entry({ categoryId: 'bonus-x' }), written, { language: 'ru', category: bonus }))
      .not.toHaveProperty('hint');
  });
  it('keeps the Siri mark and merchant when date and category change', () => {
    const siri = { ...card, title: 'Ошер · Моя зарплата', hint: 'Через Siri · 2026-12-10' };
    const e = entry({ store: 'Ошер' });
    expect(editedCardData(siri, e, { ...e, categoryId: 'bonus-x', date: day(8) }, written, { language: 'ru', category: bonus }))
      .toMatchObject({ title: 'Ошер · Бонусы', hint: 'Через Siri · 2026-12-08' });
  });
  it('leaves goal and recurring titles to their goal or template', () => {
    const rent = { ...card, title: 'Квартира', hint: 'Регулярные' };
    const e = entry({ recurringId: 'r1' });
    expect(editedCardData(rent, e, { ...e, categoryId: 'bonus-x' }, written, { language: 'ru', category: bonus })).toBe(rent);
  });
});
