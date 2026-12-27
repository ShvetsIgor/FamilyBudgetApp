import { isConnectionError } from '@/shared/utils/connection';

/** Why an entry could not be saved, changed or deleted, in words that say what to do. */
export function entryErrorKey(error: unknown): string {
  return isConnectionError(error) ? 'common.needsConnection' : 'common.error';
}
