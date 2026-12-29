/**
 * Shared constants for the emulated (authenticated) E2E suite.
 * The `demo-` project prefix makes the Firebase SDK treat it as emulator-only —
 * it can never reach real GCP even if a host were misconfigured.
 */
export const E2E_PROJECT_ID = 'demo-family-budget';
export const AUTH_EMULATOR = 'http://127.0.0.1:9099';
export const FIRESTORE_EMULATOR_HOST = '127.0.0.1';
export const FIRESTORE_EMULATOR_PORT = 8090;

export const PASSWORD = 'e2e-password-123';

export const ALICE = { email: 'alice@e2e.test', name: 'Alice' };
export const BOB = { email: 'bob@e2e.test', name: 'Bob' };
/** No expense categories at all — exercises the first-expense starter card. */
export const CAROL = { email: 'carol@e2e.test', name: 'Carol' };
/** Spends across ten categories this month — more than any top list shows. */
export const ERIN = { email: 'erin@e2e.test', name: 'Erin' };
/** Spent yesterday and has a monthly budget: the morning card must say so on a cold start. */
export const FRANK = { email: 'frank@e2e.test', name: 'Frank' };
/** Owns a little data and is deleted by the account-deletion spec. */
export const DAVE = { email: 'dave@e2e.test', name: 'Dave' };
/** Has an expense, an income and a chat message; wiped from Settings by the navigation spec. */
export const GRACE = { email: 'grace@e2e.test', name: 'Grace' };
/** An expense from an earlier month with its chat card, and nothing else: fixes made from the chat. */
export const HEIDI = { email: 'heidi@e2e.test', name: 'Heidi' };
/** Eight bills due, one goal and one purchase: the bills must not bury the purchase. */
export const IVY = { email: 'ivy@e2e.test', name: 'Ivy' };
/** Three small purchases in one category, then a later one in another: the form must offer the first. */
export const JUDY = { email: 'judy@e2e.test', name: 'Judy' };
/** One purchase today and nothing else: Home, questions and the return to the app. */
export const KIM = { email: 'kim@e2e.test', name: 'Kim' };
/** One purchase and one income on 30 December; the new-year spec opens the app on 2 January. */
export const LEO = { email: 'leo@e2e.test', name: 'Leo' };
/** Purchases two years ago, three months ago and today, and an old income: the search must reach all of them. */
export const MIA = { email: 'mia@e2e.test', name: 'Mia' };
/** Records without a connection: a known shop, a form entry and an ordinary message. */
export const NINA = { email: 'nina@e2e.test', name: 'Nina' };
/** One expense and one income: downloads a copy, deletes everything and brings it back. */
export const OLGA = { email: 'olga@e2e.test', name: 'Olga' };
/** A family of their own for the limit: Pavel owns it and spent 300, Rita 120 and a hidden 400. */
export const PAVEL = { email: 'pavel@e2e.test', name: 'Pavel' };
export const RITA = { email: 'rita@e2e.test', name: 'Rita' };
/** Four months of purchases before January and a cafe limit that is nearly used up in it. */
export const SARA = { email: 'sara@e2e.test', name: 'Sara' };
/** Purchases of three months ago with their chat cards: a renamed category must be renamed there too. */
export const TARA = { email: 'tara@e2e.test', name: 'Tara' };
/** 320 chat messages, more than the history opens with. */
export const UMA = { email: 'uma@e2e.test', name: 'Uma' };
export const LEO_DECEMBER = new Date(new Date().getFullYear(), 11, 30, 12);
