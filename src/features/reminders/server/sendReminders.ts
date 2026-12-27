import 'server-only';
import { FieldValue, type DocumentReference, type Firestore, type Timestamp } from 'firebase-admin/firestore';
import { toZonedDateKey } from '@/shared/utils/dateKey';
import { makeT } from '@/shared/utils/makeT';
import type { Currency, RecurringFrequency } from '@/shared/types';
import { billsToRemind, reminderMessage, type Bill } from '../bills';
import { isPushEndpoint } from '../pushEndpoint';
import type { SendPush } from './webPush';

/** Reminders go out in the owner's daytime: from 8:00, and never at night. */
const FIRST_HOUR = 8;
const LAST_HOUR = 20;
const OWNERS_AT_ONCE = 10;
const MAX_DEVICES_PER_OWNER = 10;
export const REMINDER_TAG = 'bills';

export interface PushDevice {
  ref: DocumentReference;
  uid: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  timeZone: string;
  language: string;
  updatedAt: number;
  /** Last local day this device was looked at; written by the server only. */
  lastDay?: string;
}

/** Written by a client, so nothing in it is taken for granted. */
export function readDevice(ref: DocumentReference, data: Record<string, unknown> | undefined): PushDevice | null {
  const uid = ref.parent.parent?.id;
  if (!uid || !data || !isPushEndpoint(data.endpoint)) return null;
  const { endpoint, p256dh, auth, timeZone, language, updatedAt, lastDay } = data;
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || typeof timeZone !== 'string') return null;
  return {
    ref, uid, endpoint, p256dh, auth, timeZone, language: language === 'ru' ? 'ru' : 'en',
    updatedAt: (updatedAt as Timestamp | undefined)?.toMillis?.() ?? 0,
    ...(typeof lastDay === 'string' ? { lastDay } : {}),
  };
}

/** The device's local day, or null outside reminder hours and for an unknown zone. */
export function reminderDay(now: Date, timeZone: string): string | null {
  try {
    const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now));
    return hour >= FIRST_HOUR && hour <= LAST_HOUR ? toZonedDateKey(now, timeZone) : null;
  } catch { return null; }
}

function toBill(id: string, data: Record<string, unknown>, timeZone: string): Bill | null {
  const day = (value: unknown) => {
    const date = (value as Timestamp | undefined)?.toDate?.();
    return date ? toZonedDateKey(date, timeZone) : undefined;
  };
  const dueKey = day(data.nextDueDate);
  if (!dueKey || typeof data.name !== 'string' || typeof data.amount !== 'number') return null;
  return {
    id, name: data.name, amount: data.amount, currency: (data.currency as Currency) ?? 'ILS', dueKey, endKey: day(data.endDate),
    frequency: data.frequency as RecurringFrequency,
    // Same defaults as the app's own reader of these documents
    reminderDays: typeof data.reminderDays === 'number' ? data.reminderDays : 3, isActive: data.isActive !== false,
  };
}

/**
 * Taken before sending: the scheduler may deliver one run twice, and two
 * reminders are worse than a rare missed one.
 */
async function claimDay(db: Firestore, device: PushDevice, day: string): Promise<{ previous?: string } | null> {
  return db.runTransaction(async (tx) => {
    const data = (await tx.get(device.ref)).data();
    const previous = data?.lastDay as string | undefined;
    if (!data || (previous && previous >= day)) return null;
    tx.update(device.ref, { lastDay: day });
    return { previous };
  });
}

export interface ReminderRun { devices: number; sent: number; gone: number; failed: number }
interface Deps { db: Firestore; send: SendPush; now?: Date; onError?: (error: unknown) => void }

export async function sendDueReminders({ db, send, now = new Date(), onError = () => {} }: Deps): Promise<ReminderRun> {
  const run: ReminderRun = { devices: 0, sent: 0, gone: 0, failed: 0 };
  const snapshot = await db.collectionGroup('pushDevices').get();

  // One browser belongs to the account that used it last, even if an earlier
  // sign-out never reached the server: nobody else's bills may appear on it
  const byEndpoint = new Map<string, PushDevice>();
  for (const doc of snapshot.docs) {
    const device = readDevice(doc.ref, doc.data());
    if (!device) continue;
    const known = byEndpoint.get(device.endpoint);
    if (!known || known.updatedAt < device.updatedAt) byEndpoint.set(device.endpoint, device);
  }

  const owners = new Map<string, { device: PushDevice; day: string }[]>();
  for (const device of [...byEndpoint.values()].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const day = reminderDay(now, device.timeZone);
    if (!day || (device.lastDay && device.lastDay >= day)) continue;
    const list = owners.get(device.uid) ?? [];
    if (list.length < MAX_DEVICES_PER_OWNER) owners.set(device.uid, [...list, { device, day }]);
  }

  async function remind(device: PushDevice, day: string, payments: FirebaseFirestore.QuerySnapshot) {
    const claim = await claimDay(db, device, day);
    if (!claim) return;
    run.devices += 1;
    const bills = payments.docs.flatMap((doc) => toBill(doc.id, doc.data(), device.timeZone) ?? []);
    const due = billsToRemind(bills, day, claim.previous);
    if (due.length === 0) return;
    try {
      const result = await send(device, { ...reminderMessage(due, makeT(device.language)), tag: REMINDER_TAG });
      if (result === 'gone') await device.ref.delete();
      run[result] += 1;
    } catch (error) {
      // Give the day back: the next run, a few hours later, tries again
      await device.ref.update({ lastDay: claim.previous ?? FieldValue.delete() }).catch(() => {});
      throw error;
    }
  }

  const queue = [...owners];
  await Promise.all(Array.from({ length: Math.min(OWNERS_AT_ONCE, queue.length) }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [uid, devices] = next;
      try {
        const payments = await db.collection(`recurringPayments/${uid}/items`).get();
        for (const { device, day } of devices) {
          await remind(device, day, payments).catch((error) => { run.failed += 1; onError(error); });
        }
      } catch (error) { run.failed += 1; onError(error); }
    }
  }));
  return run;
}
