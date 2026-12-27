import { collection, getDocsFromCache, query, where } from 'firebase/firestore';
import { getDb } from '@/shared/lib/firebase';
import { deleteMessage, updateMessage } from '@/features/chat/services/messagesService';
import { editedCardData, type CardDisplay } from '@/features/chat/services/savedCardSync';
import type { SerializableExpense, SerializableIncome } from '@/shared/types';
import type { BotCard } from '@/shared/types/message';

type Kind = 'expense' | 'income';

/** From the device: the card was written here, and there may be no connection to ask over. */
async function linked(userId: string, kind: Kind, entryId: string) {
  const snap = await getDocsFromCache(query(
    collection(getDb(), 'messages', userId, 'items'),
    where(kind === 'expense' ? 'expenseId' : 'incomeId', '==', entryId),
  )).catch(() => null);
  return snap?.docs ?? [];
}

export async function deleteLinkedMessages(userId: string, kind: Kind, entryId: string): Promise<void> {
  for (const message of await linked(userId, kind, entryId)) void deleteMessage(userId, message.id).catch(() => {});
}

/** The chat card shows the entry as it was written: an edit made before sending must reach it too. */
export async function editLinkedCards<T extends SerializableExpense | SerializableIncome>(
  userId: string, kind: Kind, before: T, after: T, display?: CardDisplay,
): Promise<void> {
  for (const message of await linked(userId, kind, after.id)) {
    const card = message.data().card as BotCard | undefined;
    if (card?.kind !== 'saved') continue;
    const data = card.data as Record<string, unknown>;
    const next = editedCardData(data, before, after, message.data().createdAt?.toDate?.() ?? new Date(), display);
    if (next === data) continue;
    void updateMessage(userId, message.id, {
      card: { ...card, data: next } as BotCard,
      text: `${next.title} · ${next.isIncome ? '+' : ''}${next.currency}\u202F${next.amount}`,
    }).catch(() => {});
  }
}

/** An attempt of an earlier app version booked it under another id: the chat must open and undo that entry. */
export async function relinkMessages(userId: string, kind: Kind, from: string, to: string): Promise<void> {
  const field = kind === 'expense' ? 'expenseId' : 'incomeId';
  for (const message of await linked(userId, kind, from)) {
    const card = message.data().card as BotCard | undefined;
    void updateMessage(userId, message.id, {
      [field]: to, ...(card ? { card: { ...card, data: { ...card.data as object, [field]: to } } as BotCard } : {}),
    }).catch(() => {});
  }
}
