import { createHash, timingSafeEqual } from 'node:crypto';
import { getAdminDb } from '@/shared/lib/firebaseAdmin';
import { sendDueReminders } from '@/features/reminders/server/sendReminders';
import { getPushSender } from '@/features/reminders/server/webPush';
import { reportServerFailure } from '@/shared/lib/serverMonitoring';

export const runtime = 'nodejs';
export const maxDuration = 60;
const ROUTE = 'reminders';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Called by the schedule in vercel.json, every three hours. Each device gets at
 * most one reminder per local day, so the runs are there for time zones and
 * for a run that failed, not for repeating.
 */
export async function GET(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get('authorization') ?? '';
  if (!secret || !timingSafeEqual(digest(header), digest(`Bearer ${secret}`))) return json({ ok: false, error: 'unauthorized' }, 401);

  const send = getPushSender();
  if (!send) return json({ ok: false, error: 'not_configured' }, 503);
  try {
    const run = await sendDueReminders({
      db: getAdminDb(), send, onError: (error) => reportServerFailure({ route: ROUTE, stage: 'send', error }),
    });
    return json({ ok: true, ...run });
  } catch (error) {
    reportServerFailure({ route: ROUTE, stage: 'context', error });
    return json({ ok: false, error: 'reminders_unavailable' }, 503);
  }
}
