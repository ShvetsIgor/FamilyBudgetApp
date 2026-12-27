import { resolveChatAuthorization } from '@/features/ai/chatAuth';
import { readLimitedJson, SiriRequestError } from '@/features/ai/siriRequest';
import { consumeWindowedQuota } from '@/features/ai/siriRateLimit';
import { readDevice, REMINDER_TAG } from '@/features/reminders/server/sendReminders';
import { getPushSender } from '@/features/reminders/server/webPush';
import { getAdminDb } from '@/shared/lib/firebaseAdmin';
import { makeT } from '@/shared/utils/makeT';
import { reportServerFailure } from '@/shared/lib/serverMonitoring';

export const runtime = 'nodejs';
const ROUTE = 'push_test';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

/** Sends a sample to one of the caller's own devices, the same way the real reminders travel. */
export async function POST(request: Request): Promise<Response> {
  let uid;
  try { uid = await resolveChatAuthorization(request.headers.get('authorization')); }
  catch (error) {
    reportServerFailure({ route: ROUTE, stage: 'auth', error });
    return json({ ok: false, error: 'auth_unavailable' }, 503);
  }
  if (!uid) return json({ ok: false, error: 'unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });

  let deviceId: unknown;
  try { deviceId = (await readLimitedJson(request, 1024) as { deviceId?: unknown } | null)?.deviceId; }
  catch (error) { return json({ ok: false, error: 'invalid_request' }, error instanceof SiriRequestError ? error.status : 400); }
  if (typeof deviceId !== 'string' || !/^[0-9a-f]{64}$/.test(deviceId)) return json({ ok: false, error: 'invalid_request' }, 400);

  const send = getPushSender();
  if (!send) return json({ ok: false, error: 'not_configured' }, 503);
  try {
    const quota = await consumeWindowedQuota([{
      path: `users/${uid}/shortcutUsage/pushTests`,
      windows: { minute: { duration: 60_000, limit: 3 }, day: { duration: 86_400_000, limit: 20 } },
    }]);
    if (!quota.allowed) return json({ ok: false, error: 'rate_limited' }, 429, { 'Retry-After': String(quota.retryAfter) });
    const ref = getAdminDb().doc(`users/${uid}/pushDevices/${deviceId}`);
    const device = readDevice(ref, (await ref.get()).data());
    if (!device) return json({ ok: false, error: 'device_gone' }, 410);
    const t = makeT(device.language);
    const result = await send(device, { title: t('reminders.testTitle'), body: t('reminders.testBody'), url: '/recurring', tag: `${REMINDER_TAG}-test` });
    if (result === 'gone') {
      await ref.delete();
      return json({ ok: false, error: 'device_gone' }, 410);
    }
    return json({ ok: true });
  } catch (error) {
    reportServerFailure({ route: ROUTE, stage: 'send', error });
    return json({ ok: false, error: 'send_unavailable' }, 503);
  }
}
