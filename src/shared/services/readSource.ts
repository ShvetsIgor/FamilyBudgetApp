import { getDocs, getDocsFromCache, getDocsFromServer, type QueryDocumentSnapshot } from 'firebase/firestore';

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
