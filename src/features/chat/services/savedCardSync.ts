import { serverTimestamp, type DocumentReference, type Transaction } from 'firebase/firestore';
import { format, subDays } from 'date-fns';
import { formatDayMonth } from '@/shared/utils/yearlessDate';
import { getPresetDisplayName } from '@/features/categories/config/categoryLabels';
import { getCurrencySymbol } from '@/shared/utils/currency';
import { getDateFnsLocale } from '@/shared/utils/dateLocale';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import { makeT } from '@/shared/utils/makeT';
import type { Category, Currency } from '@/shared/types';

/**
 * A saved card is a copy of the entry made when it was recorded, so editing
 * the entry must rewrite the copy — in the same transaction, or the chat keeps
 * showing money that is no longer there.
 */
export interface CardEntry {
  amount: number;
  currency: Currency;
  categoryId: string;
  date: string;
  store?: string;
  splits?: unknown[];
  /** Goal contributions and recurring payments are titled by their goal/template. */
  goalId?: string;
  recurringId?: string;
}

/** What the services cannot know: how the new category is displayed. */
export interface CardDisplay {
  language: string;
  category?: Pick<Category, 'id' | 'name' | 'icon' | 'color'>;
  folder?: { id: string; name: string } | null;
}

type CardData = Record<string, unknown>;

export function splitCountLabel(count: number, language: string): string {
  if (language === 'ru') {
    if (count === 1) return '1 позиция';
    return count >= 2 && count <= 4 ? `${count} позиции` : `${count} позиций`;
  }
  return count === 1 ? '1 item' : `${count} items`;
}

/** The date as seen from the day the card was written — that is where it sits in the chat. */
function dateHint(entryDate: string, writtenAt: Date, display: CardDisplay): string | undefined {
  const day = toLocalDateKey(entryDate);
  if (day === toLocalDateKey(writtenAt)) return undefined;
  if (day === toLocalDateKey(subDays(writtenAt, 1))) return makeT(display.language)('common.yesterday');
  return formatDayMonth(new Date(entryDate), getDateFnsLocale(display.language), writtenAt);
}

const SIRI_LABELS = ['en', 'ru'].map((language) => makeT(language)('shortcuts.chatSource'));

function nextHint(data: CardData, after: CardEntry, writtenAt: Date, display: CardDisplay): string | undefined {
  const siri = SIRI_LABELS.find((label) => String(data.hint ?? '').startsWith(label));
  if (siri) return `${siri} · ${toLocalDateKey(after.date)}`;
  const t = makeT(display.language);
  if (after.categoryId === 'unsorted') return t('chat.clarify.deferHint');
  const splits = after.splits?.length ?? 0;
  return [
    dateHint(after.date, writtenAt, display),
    splits > 1 ? `${t('expense.split2')} · ${splitCountLabel(splits, display.language)}` : undefined,
  ].filter(Boolean).join(' · ') || undefined;
}

/** The card's data after an edit. Only what the edit changed is rewritten. */
export function editedCardData(
  data: CardData,
  before: CardEntry,
  after: CardEntry,
  writtenAt: Date,
  display?: CardDisplay,
): CardData {
  const next: CardData = { ...data, amount: after.amount, currency: getCurrencySymbol(after.currency) };
  const linked = !!(after.goalId || after.recurringId);

  if (display && !linked) {
    const { category } = display;
    if (category && category.id === after.categoryId && before.categoryId !== after.categoryId) {
      const name = getPresetDisplayName(category.id, display.language) ?? makeT(display.language).cat(category.name);
      next.icon = category.icon;
      next.color = category.color;
      // Chat cards name the category beside the merchant; form cards carry one
      // ready title, which is the merchant's when there is one.
      if (data.catName) {
        next.catName = name;
        next.groupName = display.folder
          ? getPresetDisplayName(display.folder.id, display.language) ?? display.folder.name
          : null;
      }
      const siriPrefix = after.store ? `${after.store} · ` : '';
      if (!after.store) next.title = name;
      else if (String(data.title).startsWith(siriPrefix)) next.title = siriPrefix + name;
    }

    const hintChanged = toLocalDateKey(before.date) !== toLocalDateKey(after.date)
      || (before.splits?.length ?? 0) !== (after.splits?.length ?? 0)
      || (before.categoryId === 'unsorted') !== (after.categoryId === 'unsorted');
    if (hintChanged) {
      const hint = nextHint(data, after, writtenAt, display);
      if (hint) next.hint = hint;
      else delete next.hint;
    }
  }

  const changed = [...new Set([...Object.keys(data), ...Object.keys(next)])].some((key) => data[key] !== next[key]);
  return changed ? { ...next, edited: true } : data;
}

/**
 * Reads the cards inside the transaction (Firestore wants every read before
 * the first write) and returns the write. A card deleted meanwhile is skipped:
 * updating it would fail the whole edit.
 */
export async function prepareSavedCardEdits(tx: Transaction, refs: DocumentReference[]) {
  const cards = (await Promise.all(refs.map((ref) => tx.get(ref))))
    .filter((snap) => snap.exists() && snap.data().card?.kind === 'saved');
  return (before: CardEntry, after: CardEntry, display?: CardDisplay) => {
    for (const snap of cards) {
      const message = snap.data()!;
      const data = message.card.data as CardData;
      const next = editedCardData(data, before, after, message.createdAt?.toDate?.() ?? new Date(), display);
      if (next === data) continue;
      tx.update(snap.ref, {
        'card.data': next,
        text: `${next.title} · ${next.isIncome ? '+' : ''}${next.currency}\u202F${next.amount}`,
        updatedAt: serverTimestamp(),
      });
    }
  };
}
