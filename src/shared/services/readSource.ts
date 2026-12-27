import { getDocs, getDocsFromCache, getDocsFromServer } from 'firebase/firestore';

/**
 * Without a connection a plain read RESOLVES with whatever this device has
 * seen, even nothing. Where an incomplete answer would mislead, ask the server.
 */
export type ReadSource = 'any' | 'server' | 'cache';

export const READ: Record<ReadSource, typeof getDocs> = {
  any: getDocs, server: getDocsFromServer, cache: getDocsFromCache,
};
