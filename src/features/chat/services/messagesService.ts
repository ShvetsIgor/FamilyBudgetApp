import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDocsFromServer,
  query,
  orderBy,
  limit as fsLimit,
  onSnapshot,
  runTransaction,
  waitForPendingWrites,
  serverTimestamp,
  Timestamp,
  writeBatch,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { getDb } from '@/shared/lib/firebase';
import { noteFirestoreDown } from '@/shared/utils/firestoreHealth';
import { acknowledged, withLimit } from '@/shared/utils/connection';
import type { SerializableChatMessage, ParseResult, BotCard, MessageStatus, ChatSaveAttempt } from '@/shared/types/message';

function col(userId: string) {
  return collection(getDb(), 'messages', userId, 'items');
}

function toISO(v: unknown): string {
  return v instanceof Timestamp ? v.toDate().toISOString() : (v as string) ?? new Date().toISOString();
}

function toSerializable(id: string, data: Record<string, unknown>): SerializableChatMessage {
  return {
    id,
    userId:    data.userId    as string,
    senderId:  data.senderId  as string,
    kind:      data.kind      as 'user' | 'bot',
    text:      data.text      as string,
    status:    data.status    as MessageStatus,
    parsed:    data.parsed    as ParseResult | undefined,
    expenseId: data.expenseId as string | undefined,
    incomeId:  data.incomeId  as string | undefined,
    card:      data.card      as BotCard | undefined,
    saveAttempt: data.saveAttempt as ChatSaveAttempt | undefined,
    derivedFrom: data.derivedFrom as string | undefined,
    receipt: data.receipt as boolean | undefined,
    writtenOn: data.writtenOn as string | undefined,
    replyTo: data.replyTo as string | undefined,
    createdAt: toISO(data.createdAt),
    updatedAt: data.updatedAt ? toISO(data.updatedAt) : undefined,
  };
}

export interface AddMessageInput {
  userId: string;
  senderId: string;
  kind: 'user' | 'bot';
  text: string;
  status: MessageStatus;
  parsed?: ParseResult;
  expenseId?: string;
  incomeId?: string;
  card?: BotCard;
  derivedFrom?: string;
  receipt?: boolean;
  writtenOn?: string;
  replyTo?: string;
}

// desc + limit gives the NEWEST N messages; reversed for chronological display
const newestQuery = (userId: string, count: number) => query(col(userId), orderBy('createdAt', 'desc'), fsLimit(count));

function chronological(snap: QuerySnapshot): SerializableChatMessage[] {
  return snap.docs.slice().reverse().map((d) => toSerializable(d.id, d.data()));
}

export function subscribeMessages(
  userId: string,
  msgLimit: number,
  callback: (messages: SerializableChatMessage[]) => void
): Unsubscribe {
  return onSnapshot(newestQuery(userId, msgLimit), (snap) => callback(chronological(snap)));
}

/**
 * The same window for reading back. Says whether the server has answered:
 * without a connection it holds only what this device has seen.
 */
export function subscribeHistory(
  userId: string,
  msgLimit: number,
  callback: (answer: { messages: SerializableChatMessage[]; fromServer: boolean }) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  // A Firestore cut off from its storage throws from both calls instead of using `onError`
  try {
    const stop = onSnapshot(newestQuery(userId, msgLimit), { includeMetadataChanges: true },
      (snap) => callback({ messages: chronological(snap), fromServer: !snap.metadata.fromCache }), onError);
    return () => { try { stop(); } catch (error) { noteFirestoreDown(error); } };
  } catch (error) {
    queueMicrotask(() => onError(error as Error));
    return () => {};
  }
}

// Recursively strip undefined from plain objects (Firestore rejects undefined values)
function stripUndef(v: unknown): unknown {
  if (v === null || v === undefined) return v;
  if (Array.isArray(v)) return v.map(stripUndef);
  if (v !== null && typeof v === 'object' && v.constructor === Object) {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([, val]) => val !== undefined)
        .map(([k, val]) => [k, stripUndef(val)])
    );
  }
  return v;
}

export async function addMessage(input: AddMessageInput): Promise<SerializableChatMessage> {
  const { userId, expenseId, incomeId, parsed, card, ...rest } = input;
  const data = Object.fromEntries(
    Object.entries({
      ...rest,
      userId,
      expenseId,
      incomeId,
      parsed: parsed ? stripUndef(parsed) : undefined,
      card: card ? stripUndef(card) : undefined,
      createdAt: serverTimestamp(),
    }).filter(([, v]) => v !== undefined)
  );
  const ref = doc(col(userId));
  await acknowledged(setDoc(ref, data));
  return toSerializable(ref.id, {
    ...data,
    createdAt: Timestamp.fromDate(new Date()),
  });
}

export async function updateMessage(
  userId: string,
  messageId: string,
  updates: Partial<Pick<SerializableChatMessage, 'status' | 'expenseId' | 'incomeId' | 'parsed' | 'card' | 'text' | 'saveAttempt'>>
): Promise<void> {
  const clean = Object.fromEntries(
    Object.entries({ ...updates, updatedAt: serverTimestamp() }).filter(([, v]) => v !== undefined)
  );
  await acknowledged(updateDoc(doc(col(userId), messageId), stripUndef(clean) as typeof clean));
}

/**
 * Takes a message written without a connection to be read, for one device
 * only: every device with Home open sees it waiting. False: not here, or not yet.
 */
export async function claimWaitingMessage(userId: string, messageId: string): Promise<boolean> {
  // Its own write may still be on the way
  await withLimit(waitForPendingWrites(getDb()), 5_000).catch(() => {});
  return withLimit(runTransaction(getDb(), async (tx) => {
    const ref = doc(col(userId), messageId);
    const snap = await tx.get(ref);
    if (snap.data()?.status !== 'waiting') return false;
    tx.update(ref, { status: 'pending', updatedAt: serverTimestamp() });
    return true;
  }), 8_000);
}

/** Delete a single chat message. Does not cascade — entity-side delete handlers own the cascade. */
export async function deleteMessage(userId: string, messageId: string): Promise<void> {
  await acknowledged(deleteDoc(doc(col(userId), messageId)));
}

/**
 * Splits a list message into one message per purchase. All at once: an app
 * closed halfway must not leave a list marked done with purchases missing.
 * One batch is one timestamp, so the order comes from the ids.
 */
export async function addListItems(
  userId: string, listId: string, intro: string, list: readonly { text: string; parsed: ParseResult }[],
): Promise<SerializableChatMessage[]> {
  const batch = writeBatch(getDb());
  const createdAt = serverTimestamp();
  batch.update(doc(col(userId), listId), { status: 'saved', updatedAt: createdAt });
  batch.set(doc(col(userId), `${listId}-0`), {
    userId, senderId: 'bot', kind: 'bot', status: 'saved', text: intro, replyTo: listId, createdAt,
  });
  const items = list.map(({ text, parsed }, index) => {
    // With its draft: «yesterday» was said once, for the whole list
    const data = { userId, senderId: userId, kind: 'user', status: 'pending', derivedFrom: listId, text, parsed: stripUndef(parsed), createdAt };
    const id = `${listId}-${index + 1}`;
    batch.set(doc(col(userId), id), data);
    return toSerializable(id, { ...data, createdAt: Timestamp.fromDate(new Date()) });
  });
  await acknowledged(batch.commit());
  return items;
}

/**
 * Delete every chat message for this user. Expenses, income, savings etc. stay.
 * Firestore batches cap at 500 ops, so we commit in chunks.
 */
export async function clearAllMessages(userId: string): Promise<void> {
  // From the server: the cache holds only the newest messages
  const snap = await getDocsFromServer(col(userId));
  if (snap.empty) return;

  let batch = writeBatch(getDb());
  let n = 0;
  for (const docSnap of snap.docs) {
    batch.delete(docSnap.ref);
    n++;
    if (n === 450) {
      await batch.commit();
      batch = writeBatch(getDb());
      n = 0;
    }
  }
  if (n > 0) await batch.commit();
}
