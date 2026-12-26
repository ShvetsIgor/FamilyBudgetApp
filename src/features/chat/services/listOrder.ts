import type { SerializableChatMessage } from '@/shared/types/message';

/**
 * The purchases of one list are written together and their cards follow. In a
 * conversation each card belongs under its own purchase.
 */
export function cardsUnderTheirItems(messages: readonly SerializableChatMessage[]): SerializableChatMessage[] {
  const items = new Set(messages.filter((message) => message.derivedFrom).map((message) => message.id));
  const itemOf = (message: SerializableChatMessage) => {
    const id = (message.card?.data as { userMsgId?: string } | undefined)?.userMsgId;
    return id && items.has(id) ? id : null;
  };
  const cards = new Map<string, SerializableChatMessage[]>();
  for (const message of messages) {
    const id = itemOf(message);
    if (id) cards.set(id, [...(cards.get(id) ?? []), message]);
  }
  return messages.filter((message) => !itemOf(message))
    .flatMap((message) => [message, ...(cards.get(message.id) ?? [])]);
}
