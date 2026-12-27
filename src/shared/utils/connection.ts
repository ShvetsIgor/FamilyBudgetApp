/** The browser is sure there is no network. `true` from it proves nothing, so `online` is never assumed. */
export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** The answer did not come in time; the request itself may still get through. */
export class NoAnswerError extends Error {
  constructor() { super('no-answer'); }
}

/** Thrown instead of starting what cannot work without the server. */
export class NeedsConnectionError extends Error {
  constructor() { super('needs-connection'); }
}

const NO_ANSWER_CODES = new Set(['unavailable', 'deadline-exceeded', 'cancelled', 'auth/network-request-failed']);
/** An answer, but not about this entry: the server is busy, over its quota, or wants a fresh sign-in token */
const BUSY_CODES = new Set(['resource-exhausted', 'aborted', 'internal', 'unknown', 'unauthenticated']);

const codeOf = (error: unknown) => (error as { code?: string } | null)?.code ?? '';

export function isNoAnswer(error: unknown): boolean {
  return error instanceof NoAnswerError || NO_ANSWER_CODES.has(codeOf(error));
}

/** The server never said no to it: worth repeating later exactly as it is. */
export function isConnectionError(error: unknown): boolean {
  return error instanceof NeedsConnectionError || isNoAnswer(error) || BUSY_CODES.has(codeOf(error));
}

export function withLimit<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new NoAnswerError()), ms); });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/**
 * Firestore applies a write locally at once and sends it when it can, but its
 * promise settles only on the server's answer. Waiting for that without a
 * connection locks the screen until the next one.
 */
export async function acknowledged(write: Promise<void>, limitMs = 4_000): Promise<void> {
  write.catch(() => {}); // it may still fail after nobody is waiting
  if (isOffline()) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => { timer = setTimeout(resolve, limitMs); });
  try { await Promise.race([write, limit]); } finally { clearTimeout(timer); }
}
