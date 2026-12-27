import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getDb, getFirebaseAuth } from '@/shared/lib/firebase';
import { acknowledged, withLimit } from '@/shared/utils/connection';
import { isPushEndpoint } from './pushEndpoint';

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ?? '';
const WORKER_LIMIT_MS = 10_000;
/** Refreshes a registration the server might have lost, without a write on every launch. */
const REFRESH_MS = 30 * 86_400_000;

export type PushSupport =
  | 'ready'
  | 'denied'       // the user, or the browser, said no; only its settings can change that
  | 'install'      // iPhone: only an app on the Home Screen may show notifications
  | 'unsupported'
  | 'unavailable'; // this build has no keys

function isIosBrowserTab(): boolean {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  return ios && !installed;
}

export function pushSupport(): PushSupport {
  if (!PUBLIC_KEY) return 'unavailable';
  if (isIosBrowserTab()) return 'install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  return Notification.permission === 'denied' ? 'denied' : 'ready';
}

// ── What this device remembers. The key carries the uid: account deletion clears it.
interface Saved { id: string; signature: string; at: number }
const storageKey = (uid: string) => `push_${uid}`;

function readSaved(uid: string): Saved | null {
  try { return JSON.parse(localStorage.getItem(storageKey(uid)) ?? 'null') as Saved | null; } catch { return null; }
}
function writeSaved(uid: string, saved: Saved | null): void {
  try {
    if (saved) localStorage.setItem(storageKey(uid), JSON.stringify(saved));
    else localStorage.removeItem(storageKey(uid));
  } catch { /* storage blocked: reminders work until the next launch */ }
}

export function remindersOn(uid: string): boolean {
  return pushSupport() === 'ready' && Notification.permission === 'granted' && !!readSaved(uid);
}

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
  const binary = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator)) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return await registration?.pushManager?.getSubscription() ?? null;
}

async function subscribe(): Promise<PushSubscription> {
  const registration = await withLimit(navigator.serviceWorker.ready, WORKER_LIMIT_MS);
  const applicationServerKey = keyBytes(PUBLIC_KEY);
  const existing = await registration.pushManager.getSubscription();
  if (existing) {
    const used = existing.options?.applicationServerKey;
    // A subscription made with an older key is refused by the push service
    if (!used || String(new Uint8Array(used)) === String(applicationServerKey)) return existing;
    await existing.unsubscribe();
  }
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
}

/** The same browser always maps to the same document, so registering twice never means two reminders. */
async function deviceId(endpoint: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
const deviceDoc = (uid: string, id: string) => doc(getDb(), 'users', uid, 'pushDevices', id);

async function register(uid: string, language: string): Promise<void> {
  const subscription = await subscribe();
  const { endpoint, keys } = subscription.toJSON();
  if (!isPushEndpoint(endpoint) || !keys?.p256dh || !keys.auth) throw new Error('push-service-unknown');
  const id = await deviceId(endpoint);
  // Everything above waits: the account may have changed meanwhile
  if (getFirebaseAuth().currentUser?.uid !== uid) return;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const signature = [timeZone, language].join('|');
  const saved = readSaved(uid);
  if (saved?.id === id && saved.signature === signature && Date.now() - saved.at < REFRESH_MS) return;
  await acknowledged(setDoc(deviceDoc(uid, id),
    { endpoint, p256dh: keys.p256dh, auth: keys.auth, timeZone, language, updatedAt: serverTimestamp() }, { merge: true }));
  if (saved && saved.id !== id) deleteDoc(deviceDoc(uid, saved.id)).catch(() => {});
  writeSaved(uid, { id, signature, at: Date.now() });
}

/** Must start from a tap: browsers ignore or punish a permission request that does not. */
export async function enableReminders(uid: string, language: string): Promise<'on' | 'denied' | 'dismissed'> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'dismissed';
  writeSaved(uid, null);
  await register(uid, language);
  return 'on';
}

/** On launch: a new address, time zone or language must reach the server. */
export async function refreshReminders(uid: string, language: string): Promise<void> {
  if (remindersOn(uid)) await register(uid, language);
}

/** Without a subscription the server's next attempt is refused, whatever it still has on record. */
export async function dropSubscription(): Promise<void> {
  try { await (await currentSubscription())?.unsubscribe(); } catch { /* nothing to drop */ }
}

async function removeDevice(uid: string): Promise<void> {
  const saved = readSaved(uid);
  if (saved) await acknowledged(deleteDoc(deviceDoc(uid, saved.id))).catch(() => {});
  await dropSubscription();
}

export async function disableReminders(uid: string): Promise<void> {
  await removeDevice(uid);
  writeSaved(uid, null);
}

/** Signing out: the next account must not see these bills. Signing in again on this device turns reminders back on. */
export async function pauseReminders(uid: string): Promise<void> {
  const saved = readSaved(uid);
  if (!saved) return;
  await removeDevice(uid);
  // Kept as the wish to be reminded, but no longer as proof that the server knows this device
  writeSaved(uid, { ...saved, at: 0 });
}

export async function sendTestReminder(uid: string): Promise<'sent' | 'gone' | 'later' | 'failed'> {
  const user = getFirebaseAuth().currentUser;
  const saved = readSaved(uid);
  if (!saved || user?.uid !== uid) return 'gone';
  try {
    const response = await fetch('/api/push/test', {
      method: 'POST', cache: 'no-store', body: JSON.stringify({ deviceId: saved.id }),
      headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
    });
    return response.ok ? 'sent' : response.status === 410 ? 'gone' : response.status === 429 ? 'later' : 'failed';
  } catch { return 'failed'; }
}
