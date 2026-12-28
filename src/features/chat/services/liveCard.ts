import { categoryName } from '@/features/categories/config/categoryLabels';
import { getCurrencySymbol } from '@/shared/utils/currency';
import type { EnvelopesCardData } from '@/features/chat/components/BotCard/EnvelopesCard';
import type { Category, CategoryFolder, SerializableExpense, SerializableIncome } from '@/shared/types';

export type CardData = Record<string, unknown>;

/** The category as it is now, for the parts of a card that were copied from it. */
export interface CardNames {
  language: string;
  category: Pick<Category, 'id' | 'name' | 'icon' | 'color'>;
  folder?: Pick<CategoryFolder, 'id' | 'name'> | null;
}

/**
 * Chat cards name the category beside the merchant; form cards carry one
 * ready title, which is the merchant's when there is one.
 */
export function withCategory(data: CardData, store: string | undefined, { language, category, folder }: CardNames): CardData {
  const name = categoryName(category, language);
  const next: CardData = { ...data, icon: category.icon, color: category.color };
  if (data.catName) {
    next.catName = name;
    next.groupName = folder ? categoryName(folder, language) : null;
  }
  const siriPrefix = store ? `${store} · ` : '';
  if (!store) next.title = name;
  else if (String(data.title).startsWith(siriPrefix)) next.title = siriPrefix + name;
  return next;
}

export interface CardCatalog {
  language: string;
  entries: ReadonlyMap<string, SerializableExpense | SerializableIncome>;
  expense: readonly Category[];
  income: readonly Category[];
  expenseFolders: readonly CategoryFolder[];
}

export const cardEntryId = (data: CardData) => (data.expenseId ?? data.incomeId) as string | undefined;

/** The entry and its card are written together, so a card changed later knows of an edit this device has not read. */
export function isCardNewer(entry: { updatedAt: string; pending?: string }, cardUpdatedAt: string | undefined): boolean {
  return !entry.pending && !!cardUpdatedAt && cardUpdatedAt > entry.updatedAt;
}

/**
 * A saved card is a copy made when the entry was recorded. Money and names are
 * taken from the entry and its category as they are now, so a renamed category
 * is renamed in the whole history. Without the entry the copy is all there is.
 * An edit on another device reaches the card first: then the card is right and
 * the entry known here is not, its category included.
 */
export function liveCardData(data: CardData, { language, entries, expense, income, expenseFolders }: CardCatalog, cardUpdatedAt?: string): CardData {
  const entry = entries.get(cardEntryId(data) ?? '');
  if (entry && isCardNewer(entry, cardUpdatedAt)) return data;
  const categoryId = entry?.categoryId ?? (data.categoryId as string | undefined);
  const category = (data.incomeId || data.isIncome ? income : expense).find((item) => item.id === categoryId);
  const { goalId, recurringId, store, tags } = (entry ?? {}) as Partial<SerializableExpense>;
  // Contributions and recurring payments are titled by their goal or template;
  // the oldest contributions do not carry its id, only the tag
  const named = category && !goalId && !recurringId && !tags?.includes('savings')
    ? withCategory(data, store, { language, category, folder: expenseFolders.find((folder) => folder.id === category.folderId) })
    : data;
  if (!entry) return named;
  return {
    ...named, amount: entry.amount, currency: getCurrencySymbol(entry.currency),
    edited: data.edited === true || entry.amount !== data.amount,
  };
}

/** Suggested categories were copied into the question too. */
export function liveChips<T extends { id: string; name: string; icon: string; color: string }>(
  chips: readonly T[] | undefined, categories: readonly Category[], language: string,
): T[] {
  return (chips ?? []).map((chip) => {
    const category = categories.find((item) => item.id === chip.id);
    return category ? { ...chip, name: categoryName(category, language), icon: category.icon, color: category.color } : chip;
  });
}

/** The rows of an old /balance answer. Its figures are of that day and stay. */
export function liveEnvelopes(data: EnvelopesCardData, categories: readonly Category[], language: string): EnvelopesCardData {
  return {
    ...data,
    envelopes: data.envelopes.map((row) => {
      const category = categories.find((item) => item.id === row.id);
      return category ? { ...row, name: categoryName(category, language) } : row;
    }),
  };
}
