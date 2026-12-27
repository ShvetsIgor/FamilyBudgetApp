import 'server-only';
import { sendNotification } from 'web-push';
import type { ReminderMessage } from '../bills';

export interface PushTarget { endpoint: string; p256dh: string; auth: string }
/** `gone`: the browser dropped this subscription and it will never work again. */
export type SendResult = 'sent' | 'gone';
export type SendPush = (target: PushTarget, message: ReminderMessage & { tag: string }) => Promise<SendResult>;

const SEND_TIMEOUT_MS = 10_000;
/** A phone switched off all day must not hear «today» tomorrow. */
const TTL_SECONDS = 12 * 60 * 60;
/** Push services want a contact for the sender: the site itself, not a person's email. */
const DEFAULT_SUBJECT = 'https://family-budget-app-pi.vercel.app';

/** Null until the keys are set: the routes then answer 503 instead of failing on every device. */
export function getPushSender(env: Record<string, string | undefined> = process.env): SendPush | null {
  const publicKey = env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const vapidDetails = { subject: env.VAPID_SUBJECT?.trim() || DEFAULT_SUBJECT, publicKey, privateKey };
  return async ({ endpoint, p256dh, auth }, { tag, ...message }) => {
    try {
      await sendNotification({ endpoint, keys: { p256dh, auth } }, JSON.stringify({ ...message, tag }),
        { vapidDetails, TTL: TTL_SECONDS, topic: tag, timeout: SEND_TIMEOUT_MS });
      return 'sent';
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return 'gone';
      // The library's error carries the endpoint and the service's answer; neither may reach the logs
      throw Object.assign(new Error('push-failed'), { code: status ?? (error as { code?: string }).code });
    }
  };
}
