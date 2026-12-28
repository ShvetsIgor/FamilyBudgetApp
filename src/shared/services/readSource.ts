import {
  documentId, getDocs, getDocsFromCache, getDocsFromServer, query, where,
  type CollectionReference, type QueryDocumentSnapshot,
} from 'firebase/firestore';

/**
 * Without a connection a plain read RESOLVES with whatever this device has
 * seen, even nothing. Where an incomplete answer would mislead, ask the server.
 */
export type ReadSource = 'any' | 'server' | 'cache';

export const READ: Record<ReadSource, typeof getDocs> = {
  any: getDocs, server: getDocsFromServer, cache: getDocsFromCache,
};

/** One page of a long list; `next` starts the following one and is absent on the last. */
export interface EntryPage<T> { list: T[]; next?: QueryDocumentSnapshot }

export const ENTRY_PAGE_SIZE = 500;

/** Firestore takes at most this many values in one «in» */
const IDS_PER_QUERY = 30;

/** Only the documents asked for, a query per 30 instead of a round trip each. */
export async function readByIds(col: CollectionReference, ids: readonly string[], source: ReadSource): Promise<QueryDocumentSnapshot[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_QUERY) chunks.push(ids.slice(i, i + IDS_PER_QUERY));
  const found = await Promise.all(chunks.map((chunk) => READ[source](query(col, where(documentId(), 'in', chunk)))));
  return found.flatMap((snap) => snap.docs);
}
