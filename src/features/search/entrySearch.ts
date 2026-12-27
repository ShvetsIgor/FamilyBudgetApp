import { exactMerchant } from '@/features/chat/parser/merchantDraft';
import { getExpenseListMeta } from '@/features/expenses/utils/expensePresentation';
import type { TFunc } from '@/shared/utils/makeT';
import type { Category, CategoryFolder, SerializableExpense, SerializableIncome } from '@/shared/types';

/** Case, «ё» and the apostrophe a phone turns into a curly one do not change what is meant. */
function normalize(text: string): string {
  return text.toLowerCase().replace(/ё/g, 'е').replace(/['’ʼ`]/g, '');
}

export interface SearchTerm {
  text: string;
  /** Set when the word is an amount */
  amount?: { value: number; exact: boolean };
}

/** Every word must be found. A number is an amount as well as text: «45» finds 45 and 45.90, «45.9» only the latter. */
function searchTerms(words: string): SearchTerm[] {
  return words
    .split(/\s+/)
    .map((word) => word.replace(/^[.,;:+\-−–]+|[.,;:]+$/g, ''))
    .filter(Boolean)
    .map((text) => {
      const number = /^\d+(?:[.,]\d{1,2})?$/.test(text) ? Number(text.replace(',', '.')) : null;
      return number === null ? { text } : { text, amount: { value: number, exact: /[.,]/.test(text) } };
    });
}

/** «1 500» is an amount, but «iPhone 15 256» are just words: either reading may match. */
function readings(query: string): SearchTerm[][] {
  const words = normalize(query).replace(/[₪$€₽]/g, ' ');
  const joined = words.replace(/(?<![\d.,])\d{1,3}(?:[\s,]\d{3})+(?!\d|,\d{3}|\s\d)/g, (grouped) => grouped.replace(/[\s,]/g, ''));
  return (joined === words ? [words] : [joined, words]).map(searchTerms).filter((terms) => terms.length > 0);
}

/** One letter would match nearly everything, so it does not start a search yet. */
export function isSearchable(query: string): boolean {
  return readings(query).some((terms) => terms.some((term) => term.amount || term.text.length > 1));
}

function matches(terms: SearchTerm[], text: string, amount: number): boolean {
  return terms.every((term) => text.includes(term.text)
    || (!!term.amount && (term.amount.exact
      ? Math.abs(amount - term.amount.value) < 0.005
      : Math.trunc(amount + 0.001) === term.amount.value)));
}

export interface SearchCatalog {
  expense: Category[];
  income: Category[];
  expenseFolders: CategoryFolder[];
  incomeFolders: CategoryFolder[];
  language: string;
  t: TFunc;
}

export interface Searchable<T> { entry: T; text: string }

function joinWords(words: (string | undefined | null)[]): string {
  return normalize(words.filter(Boolean).join('\n'));
}

/** A saved name in another spelling: «шуферсал» finds «Shufersal». */
function merchantWords(name: string | undefined): string[] {
  const merchant = name ? exactMerchant(name) : undefined;
  return merchant ? [merchant.name, ...merchant.aliases] : [];
}

/** What each entry can be found by, worked out once and not on every letter. */
export function indexExpenses(expenses: SerializableExpense[], catalog: SearchCatalog): Searchable<SerializableExpense>[] {
  const { t } = catalog;
  const byId = new Map(catalog.expense.map((category) => [category.id, category]));
  const folderById = new Map(catalog.expenseFolders.map((folder) => [folder.id, folder.name]));
  return expenses.map((entry) => {
    const names = [entry.categoryId, ...entry.splits.filter((split) => split.amount > 0).map((split) => split.categoryId)]
      .flatMap((id) => {
        const category = byId.get(id);
        return [category?.name, category?.folderId ? folderById.get(category.folderId) : undefined];
      });
    // The name the row itself is shown under
    names.push(getExpenseListMeta(entry, catalog.expense, catalog.expenseFolders, catalog.language)?.labelSource);
    return {
      entry,
      text: joinWords([
        entry.store, entry.comment, ...merchantWords(entry.store), ...merchantWords(entry.comment),
        ...names, ...names.map((name) => name && t.cat(name)),
        entry.tags.includes('savings') ? t('savings.expenseLabel') : null,
      ]),
    };
  });
}

export function indexIncomes(incomes: SerializableIncome[], catalog: SearchCatalog): Searchable<SerializableIncome>[] {
  const byId = new Map(catalog.income.map((category) => [category.id, category]));
  const folderById = new Map(catalog.incomeFolders.map((folder) => [folder.id, folder.name]));
  return incomes.map((entry) => {
    const category = byId.get(entry.categoryId);
    const names = [category?.name, category?.folderId ? folderById.get(category.folderId) : undefined];
    return { entry, text: joinWords([entry.comment, ...names, ...names.map((name) => name && catalog.t.cat(name))]) };
  });
}

/** Another member's entries: their categories come with them, by «member|category». */
export function indexFamily<T extends { memberId: string; memberName: string; categoryId: string; store?: string; comment?: string }>(
  entries: T[], categoryMeta: Record<string, { name: string } | undefined>, t: TFunc,
): Searchable<T>[] {
  return entries.map((entry) => {
    const name = categoryMeta[`${entry.memberId}|${entry.categoryId}`]?.name;
    return { entry, text: joinWords([entry.store, entry.comment, ...merchantWords(entry.store), name, name && t.cat(name), entry.memberName]) };
  });
}

/** Newest first. */
export function findEntries<T extends { amount: number; date: string; createdAt: string }>(
  index: Searchable<T>[], query: string,
): T[] {
  const variants = readings(query);
  return index
    .filter(({ entry, text }) => variants.some((terms) => matches(terms, text, entry.amount)))
    .map(({ entry }) => entry)
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}
