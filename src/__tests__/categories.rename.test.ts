import { describe, expect, it, vi } from 'vitest';
vi.mock('@/shared/lib/firebase', () => ({ getDb: () => ({}) }));
import { categoryName } from '@/features/categories/config/categoryLabels';
import { findSavingsCategory, isAppManagedSavingsCategory, keepSavingsRole } from '@/features/categories/policy/categoryPolicy';
import { findCategoryBlueprint, findStandardCategory, unlessRenamed } from '@/features/categories/utils/libraryLookup';
import { liveCardData, liveChips, liveEnvelopes, type CardCatalog, type CardData } from '@/features/chat/services/liveCard';
import { buildMorningCard } from '@/features/chat/bot/morning';
import { buildWeeklyCard } from '@/features/chat/bot/weekly';
import type { DigestContext } from '@/features/chat/bot/context';
import categoriesReducer, { addCategory } from '@/features/categories/store/categoriesSlice';
import { hasCopiedName } from '@/features/income/services/repeatNames';
import type { RecurringIncomeItem } from '@/features/income/services/recurringIncomeService';
import type { Category, CategoryFolder, SerializableExpense, SerializableIncome } from '@/shared/types';

const cat = (id: string, name: string, over: Partial<Category> = {}): Category =>
  ({ id, name, userId: 'u', icon: 'box', color: '#111111', type: 'expense', order: 0, isPrivate: false, ...over });
const expense = (over: Partial<SerializableExpense> = {}) => ({
  id: 'e1', userId: 'u', amount: 40, currency: 'ILS', categoryId: 'coffee', splits: [], tags: [],
  date: '2026-08-10T09:00:00.000Z', createdAt: '2026-08-10T09:00:00.000Z', updatedAt: '2026-08-10T09:00:00.000Z', ...over,
}) as SerializableExpense;
const catalog = (entry: object | null, over: Partial<CardCatalog> = {}): CardCatalog => ({
  language: 'ru',
  entries: new Map(entry ? [['e1', entry as SerializableExpense]] : []),
  expense: [cat('coffee', 'Кафе у дома', { folderId: 'dining', icon: 'mug', color: '#222222' }), cat('own', 'Собака')],
  income: [cat('salary', 'Моя работа', { type: 'income' })],
  expenseFolders: [{ id: 'dining', name: 'Выходы', userId: 'u', type: 'expense', order: 0 } as CategoryFolder],
  ...over,
});
const card = (over: CardData = {}): CardData =>
  ({ icon: 'coffee', color: '#aaaaaa', title: 'Кофе', catName: null, groupName: null, amount: 40, currency: '₪', expenseId: 'e1', ...over });

describe('the name of a category', () => {
  it('is the user’s own, also for a renamed preset', () => {
    expect(categoryName(cat('coffee', 'Кафе у дома'), 'ru')).toBe('Кафе у дома');
    expect(categoryName(cat('coffee', 'Кафе у дома'), 'en')).toBe('Кафе у дома');
  });
  it('follows the language while it is a standard one', () => {
    expect(categoryName(cat('coffee', 'Coffee'), 'ru')).toBe('Кофе');
    expect(categoryName(cat('rec_subscription', 'Subscription'), 'ru')).toBe('Подписка');
  });
  it('falls back to the preset only when the category is gone', () => {
    expect(categoryName(undefined, 'ru', 'coffee')).toBe('Кофе');
    expect(categoryName(undefined, 'ru', 'x1')).toBe('Другое');
  });
});

describe('cards in the history after a rename', () => {
  it('renames a form card titled by its category', () => {
    expect(liveCardData(card(), catalog(expense()))).toMatchObject({ title: 'Кафе у дома', icon: 'mug', color: '#222222', edited: false });
  });
  it('renames a category the user created', () => {
    expect(liveCardData(card({ title: 'Пёс' }), catalog(expense({ categoryId: 'own' }))).title).toBe('Собака');
  });
  it('keeps the merchant and renames the category and section beside it', () => {
    const data = card({ title: 'Арома', catName: 'Кофе', groupName: 'Вне дома' });
    expect(liveCardData(data, catalog(expense({ store: 'Арома' })))).toMatchObject({ title: 'Арома', catName: 'Кафе у дома', groupName: 'Выходы' });
  });
  it('keeps a merchant title of a form card', () => {
    expect(liveCardData(card({ title: 'Арома' }), catalog(expense({ store: 'Арома' }))).title).toBe('Арома');
  });
  it('renames the category inside a Siri title', () => {
    expect(liveCardData(card({ title: 'Арома · Кофе' }), catalog(expense({ store: 'Арома' }))).title).toBe('Арома · Кафе у дома');
  });
  it('renames an income', () => {
    const income = { ...expense({ categoryId: 'salary' }) } as unknown as SerializableIncome;
    const data = card({ title: 'Зарплата', isIncome: true, expenseId: undefined, incomeId: 'e1' });
    expect(liveCardData(data, catalog(income)).title).toBe('Моя работа');
  });
  it('leaves goal, recurring and old contribution titles alone', () => {
    const goal = card({ title: 'Отпуск' });
    expect(liveCardData(goal, catalog(expense({ goalId: 'g' }))).title).toBe('Отпуск');
    expect(liveCardData(goal, catalog(expense({ recurringId: 'r' }))).title).toBe('Отпуск');
    expect(liveCardData(goal, catalog(expense({ categoryId: 's', tags: ['savings'] }), { expense: [cat('s', 'Savings')] })).title).toBe('Отпуск');
    // An ordinary purchase filed there is titled by the category
    expect(liveCardData(goal, catalog(expense({ categoryId: 's' }), { expense: [cat('s', 'Копилка', { role: 'savings' })] })).title).toBe('Копилка');
  });
  it('believes the card when it was edited later than the entry known here', () => {
    const later = '2026-08-10T10:00:00.000Z';
    const edited = card({ amount: 120, edited: true });
    // Money and category: the edit may have moved it to another one
    const moved = card({ amount: 120, edited: true, title: 'Развлечения' });
    expect(liveCardData(moved, catalog(expense()), later)).toEqual(moved);
    expect(liveCardData(edited, catalog(expense({ pending: 'waiting' })), later).amount).toBe(40);
    expect(liveCardData(edited, catalog(expense({ updatedAt: later, amount: 130 })), later).amount).toBe(130);
  });
  it('keeps the copy without the entry or its category', () => {
    expect(liveCardData(card(), catalog(null))).toEqual(card());
    expect(liveCardData(card(), catalog(expense({ categoryId: 'gone' }))).title).toBe('Кофе');
  });
  it('follows the category of a card without an entry', () => {
    const data = card({ title: 'Зарплата', isIncome: true, expenseId: undefined, categoryId: 'salary' });
    expect(liveCardData(data, catalog(null)).title).toBe('Моя работа');
  });
  it('shows the entry’s money and says it was changed', () => {
    expect(liveCardData(card(), catalog(expense({ amount: 45, currency: 'USD' })))).toMatchObject({ amount: 45, currency: '$', edited: true });
  });
  it('renames suggestions and balance rows, but not figures', () => {
    const { expense: categories } = catalog(null);
    expect(liveChips([{ id: 'coffee', name: 'Кофе', icon: 'a', color: 'b' }], categories, 'ru')[0].name).toBe('Кафе у дома');
    expect(liveChips(undefined, categories, 'ru')).toEqual([]);
    const row = { icon: 'a', color: 'b', spent: 10, limit: 20, currency: '₪' };
    expect(liveEnvelopes({ monthLabel: 'm', envelopes: [{ ...row, id: 'own', name: 'Пёс' }, { ...row, name: 'Старое' }] }, categories, 'ru').envelopes)
      .toEqual([{ ...row, id: 'own', name: 'Собака' }, { ...row, name: 'Старое' }]);
  });
});

describe('the bot after a rename', () => {
  it('names the category as the user does in the morning card and the weekly summary', () => {
    const now = new Date(2026, 7, 11, 20);
    const ctx = {
      userId: 'u', currency: 'ILS', language: 'ru', weekStart: 'monday', budgetLimits: { coffee: 400 },
      categoriesById: new Map(catalog(null).expense.map((item) => [item.id, item])),
      allExpenses: [expense({ date: new Date(2026, 7, 10, 12).toISOString() })],
    } as unknown as DigestContext;
    expect(JSON.stringify(buildMorningCard(ctx, now))).toContain('кафе у дома');
    const week = buildWeeklyCard(ctx, now);
    expect(week.envelopes[0].name).toBe('Кафе у дома');
    expect(week.mostFrequent).toBe('Кафе у дома ×1');
  });
});

describe('booked salaries', () => {
  const repeat = { id: 'r', name: 'Зарплата', categoryId: 'salary' } as RecurringIncomeItem;
  const income = (over: object) => ({ id: 'x', categoryId: 'salary', comment: 'Зарплата', ...over });
  it('tells the copied name from a comment of the user', () => {
    expect(hasCopiedName(income({ id: 'recurring-r-2026-08-10', recurringIncomeId: 'r' }), repeat)).toBe(true);
    expect(hasCopiedName(income({ id: 'recurring-r-2026-08-10' }), repeat)).toBe(true);
    // The first entry of a repeat comes from the form
    expect(hasCopiedName(income({ recurringIncomeId: 'r' }), repeat)).toBe(false);
    expect(hasCopiedName(income({}), repeat)).toBe(true);
    expect(hasCopiedName(income({ id: 'recurring-r-2026-08-10', comment: 'премия' }), repeat)).toBe(false);
    expect(hasCopiedName(income({ recurringIncomeId: 'other' }), repeat)).toBe(false);
    expect(hasCopiedName(income({ id: 'recurring-other-2026-08-10' }), repeat)).toBe(false);
  });
});

describe('what a rename must not break', () => {
  it('shows one category when an archived standard one is brought back', () => {
    let state = categoriesReducer(undefined, addCategory(cat('coffee', 'Кофе', { archived: true })));
    state = categoriesReducer(state, addCategory(cat('coffee', 'Кофе')));
    expect(state.expense.filter((item) => item.id === 'coffee')).toEqual([cat('coffee', 'Кофе')]);
  });
  it('keeps finding the savings bucket', () => {
    const bucket = cat('random', 'Savings');
    const renamed = keepSavingsRole(bucket, { ...bucket, name: 'Копилка' });
    expect(isAppManagedSavingsCategory(renamed)).toBe(true);
    expect(findSavingsCategory([cat('own', 'Собака'), renamed])?.id).toBe('random');
    expect(findSavingsCategory([{ ...renamed, archived: true }])).toBeUndefined();
    expect(keepSavingsRole(cat('own', 'Пёс'), cat('own', 'Собака'))).not.toHaveProperty('role');
  });
  it('lets the freed standard name be used for a new category', () => {
    const preset = findCategoryBlueprint('expense', { name: 'Кофе' });
    expect(unlessRenamed(preset, [])?.id).toBe('coffee');
    expect(unlessRenamed(preset, [cat('coffee', 'Coffee')])?.id).toBe('coffee');
    expect(unlessRenamed(preset, [cat('coffee', 'Кофе')])?.id).toBe('coffee');
    expect(unlessRenamed(preset, [cat('coffee', 'Кафе у дома')])).toBeUndefined();
  });

  it('recognizes a standard category in any language, but not by a name three of them share', () => {
    expect(findStandardCategory('expense', { id: 'own', name: 'Продукты' })?.id).toBe('groceries');
    expect(findStandardCategory('expense', { id: 'h_insurance', name: 'Страховка' })?.id).toBe('h_insurance');
    expect(findStandardCategory('expense', { id: 'own', name: 'Страховка' })).toBeUndefined();
    expect(findStandardCategory('expense', { id: 'groceries', name: 'Еда домой' })).toBeUndefined();
  });
});
