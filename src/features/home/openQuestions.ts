import type { SerializableChatMessage, StarterCardData } from '@/shared/types/message';
import { CHAT_STALL_MS, chatRecoveryAction } from '@/features/chat/services/chatSaveRecovery';
import { readReceiptCard, type ReceiptCardData } from '@/features/chat/services/receiptChat';
import { readStarterCard } from '@/features/chat/components/BotCard/starterCardData';

/** Older ones stay in the history: a question ignored for a week is not asked again. */
export const QUESTION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type HomeQuestion =
  | { kind: 'clarify'; id: string; card: SerializableChatMessage; userMsg?: SerializableChatMessage }
  | { kind: 'receipt'; id: string; card: SerializableChatMessage; receipt: ReceiptCardData; userMsg?: SerializableChatMessage }
  | { kind: 'starter'; id: string; card: SerializableChatMessage; starter: StarterCardData; userMsg?: SerializableChatMessage }
  /** Answered with words only, or a photo never read: nothing was recorded, and leaving must not hide that */
  | { kind: 'refused'; id: string; userMsg: SerializableChatMessage; reply?: SerializableChatMessage }
  /** No reply, or a save nobody confirmed. Nothing is booked twice: retries reuse the operation id. */
  | { kind: 'retry'; id: string; action: 'retry_save' | 'retry_parse'; userMsg: SerializableChatMessage };

/** The message this one answers, when it says so. Words from before `replyTo` do not. */
const answeredId = (message: SerializableChatMessage) =>
  (message.card?.data as { userMsgId?: string } | undefined)?.userMsgId ?? message.replyTo;

const isDigest = (message: SerializableChatMessage) =>
  message.card?.kind === 'morning' || message.card?.kind === 'weekly';

/** Digests, cards of other entries (Siri, the form) and finished setup answer nobody. */
function isReplyTo(message: SerializableChatMessage, userMsgId: string): boolean {
  if (message.kind !== 'bot' || isDigest(message)) return false;
  if (message.card?.kind === 'starter' && readStarterCard(message.card.data)?.resolved) return false;
  const named = answeredId(message);
  return named ? named === userMsgId : message.card?.kind !== 'saved';
}

/** Messages that got their own answer: a card that names them, or the words right after them (never for a list item). */
function repliedIds(messages: readonly SerializableChatMessage[]): Set<string> {
  const replied = new Set<string>();
  let last: string | null = null;
  for (const message of messages) {
    if (message.kind === 'user') { last = message.derivedFrom ? null : message.id; continue; }
    const target = answeredId(message) ?? last;
    if (target && isReplyTo(message, target)) replied.add(target);
  }
  return replied;
}

/**
 * Everything still waiting for the user, derived from the stored messages so
 * it survives a restart. The newest message comes first — what was just typed
 * must not hide behind an old question — and the purchases of one message
 * keep the order they were written in.
 */
export function openQuestions(messages: readonly SerializableChatMessage[], now: number): HomeQuestion[] {
  const byId = new Map(messages.map((message) => [message.id, message]));
  const answered = repliedIds(messages);
  const retried = new Set<string>();
  const found: { question: HomeQuestion; batch: string }[] = [];

  const fresh = (message: SerializableChatMessage) => now - Date.parse(message.createdAt) < QUESTION_MAX_AGE_MS;
  const batchOf = (userMsg: SerializableChatMessage | undefined, fallback: string) =>
    userMsg?.derivedFrom ?? userMsg?.id ?? fallback;

  for (const message of messages) {
    if (message.kind !== 'user' || !fresh(message)) continue;
    // The photo itself is not kept, so it can only be taken again
    if (message.receipt && message.status === 'pending' && !answered.has(message.id)
      && now - Date.parse(message.createdAt) > CHAT_STALL_MS) {
      found.push({ question: { kind: 'refused', id: message.id, userMsg: message }, batch: message.id });
      continue;
    }
    const action = chatRecoveryAction(message, now, false, answered.has(message.id));
    if (action !== 'retry_save' && action !== 'retry_parse') continue;
    retried.add(message.id);
    found.push({ question: { kind: 'retry', id: message.id, action, userMsg: message }, batch: batchOf(message, message.id) });
  }

  for (const message of messages) {
    if (!message.card || !fresh(message)) continue;
    const userMsg = byId.get(answeredId(message) ?? '');
    const settled = userMsg?.status === 'saved' || userMsg?.status === 'undone';
    const base = { id: message.id, card: message, userMsg };
    let question: HomeQuestion | null = null;
    if (message.card.kind === 'clarify') {
      if (!settled && !(userMsg && retried.has(userMsg.id))) question = { kind: 'clarify', ...base };
    } else if (message.card.kind === 'receipt') {
      const receipt = readReceiptCard(message.card.data);
      if (receipt && !settled) question = { kind: 'receipt', ...base, receipt };
    } else if (message.card.kind === 'starter') {
      const starter = readStarterCard(message.card.data);
      if (starter && !starter.resolved && !settled) question = { kind: 'starter', ...base, starter };
    }
    if (question) found.push({ question, batch: batchOf(userMsg, message.id) });
  }

  const refused = refusedMessage(messages);
  if (refused && fresh(refused.userMsg)) {
    found.push({ question: { kind: 'refused', id: refused.userMsg.id, ...refused }, batch: refused.userMsg.id });
  }

  const position = new Map(messages.map((message, index) => [message.id, index]));
  const place = (question: HomeQuestion) => position.get(question.userMsg?.id ?? question.id) ?? 0;
  const batchPlace = new Map<string, number>();
  for (const { question, batch } of found) {
    batchPlace.set(batch, Math.max(batchPlace.get(batch) ?? -1, place(question)));
  }
  return found
    .sort((a, b) => batchPlace.get(b.batch)! - batchPlace.get(a.batch)! || place(a.question) - place(b.question))
    .map(({ question }) => question);
}

/** Written without a connection and not read yet, oldest first. The app asks about them itself once it can. */
export function waitingMessages(messages: readonly SerializableChatMessage[], now: number): SerializableChatMessage[] {
  return messages.filter((message) => message.kind === 'user' && message.status === 'waiting'
    && now - Date.parse(message.createdAt) < QUESTION_MAX_AGE_MS);
}

/** Bot texts carry light markup for the chat bubbles. */
export const plainText = (text: string) => text.replace(/<[^>]+>/g, '');

/**
 * The last thing the user wrote, when the bot could only answer in words:
 * AI unavailable, no amount found. Writing again replaces it — the refusal was
 * on the screen above the line while that was typed.
 */
function refusedMessage(messages: readonly SerializableChatMessage[]) {
  let index = messages.length - 1;
  while (index >= 0 && (messages[index].kind !== 'user' || messages[index].derivedFrom)) index -= 1;
  const userMsg = messages[index];
  if (!userMsg || (userMsg.status !== 'clarifying' && userMsg.status !== 'pending')) return null;
  // Read late, after the words meant for another message: its own card is the answer
  if (messages.some((message) => message.card && answeredId(message) && isReplyTo(message, userMsg.id))) return null;
  const reply = messages.slice(index + 1).find((message) => isReplyTo(message, userMsg.id));
  return reply && !reply.card ? { userMsg, reply } : null;
}

/**
 * The bot's last words when no question carries them, e.g. «could not read
 * this photo». `known` are the messages that were there when the screen
 * opened: those are history, not news.
 */
export function latestNotice(messages: readonly SerializableChatMessage[], known: ReadonlySet<string> | null) {
  let index = messages.length - 1;
  while (index >= 0 && isDigest(messages[index])) index -= 1;
  const message = messages[index];
  if (!known || !message || message.kind !== 'bot' || message.card || known.has(message.id)) return null;
  return { id: message.id, text: plainText(message.text) };
}
