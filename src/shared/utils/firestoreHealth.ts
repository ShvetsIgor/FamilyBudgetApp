/**
 * An iPhone may cut Firestore off from its storage while the app is in the
 * background. Firestore then refuses every call until the page is loaded anew,
 * with an error that says nothing about the entry or about the network.
 */
const EVENT = 'firestore-down';
let down = false;

/** True when the error means that; the app then offers a restart (`ConnectionNotice`). */
export function noteFirestoreDown(error: unknown): boolean {
  if (!(error instanceof Error) || !error.message.includes('INTERNAL ASSERTION FAILED')) return false;
  if (!down) {
    down = true;
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
  }
  return true;
}

export const isFirestoreDown = (): boolean => down;

export function onFirestoreDown(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
