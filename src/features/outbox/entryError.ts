import { isConnectionError } from '@/shared/utils/connection';
import { noteFirestoreDown } from '@/shared/utils/firestoreHealth';

/** Why an entry could not be saved, changed or deleted, in words that say what to do. */
export function entryErrorKey(error: unknown): string {
  noteFirestoreDown(error);
  return isConnectionError(error) ? 'common.needsConnection' : 'common.error';
}
