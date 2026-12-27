import { test, expect, type APIRequestContext } from '@playwright/test';
import { AUTH_EMULATOR, E2E_PROJECT_ID, FIRESTORE_EMULATOR_HOST, FIRESTORE_EMULATOR_PORT, IVY, PASSWORD } from './constants';
import { login, logout } from './helpers';

// The default headless shell refuses every notification; the full browser does not
test.use({ channel: 'chromium' });

// A test browser has no push service, so the subscription is a stand-in. The
// registration, the security rules and the worker's notification are real.
async function devices(request: APIRequestContext) {
  const signIn = await request.post(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    { data: { email: IVY.email, password: PASSWORD, returnSecureToken: true } });
  const uid = (await signIn.json()).localId as string;
  const res = await request.get(`http://${FIRESTORE_EMULATOR_HOST}:${FIRESTORE_EMULATOR_PORT}/v1/projects/${E2E_PROJECT_ID}/databases/(default)/documents/users/${uid}/pushDevices`,
    { headers: { Authorization: 'Bearer owner' } });
  return (((await res.json()).documents ?? []) as { fields: { endpoint: { stringValue: string } } }[]).map((d) => d.fields.endpoint.stringValue);
}

test('reminders are offered with the payments, reach the phone, and stop on sign-out', async ({ page, context, request }) => {
  await context.grantPermissions(['notifications']);
  await page.addInitScript(() => {
    const key = 'e2e-subscription';
    const subscription = () => localStorage.getItem(key) && {
      options: {}, unsubscribe: async () => { localStorage.removeItem(key); return true; },
      toJSON: () => ({ endpoint: localStorage.getItem(key), keys: { p256dh: 'p', auth: 'a' } }),
    };
    PushManager.prototype.getSubscription = async () => (subscription() || null) as never;
    PushManager.prototype.subscribe = async () => { localStorage.setItem(key, 'https://web.push.apple.com/e2e'); return subscription() as never; };
  });
  await login(page, IVY.email);
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated', undefined, { timeout: 30_000 });

  // The bell has already told about the bills, whatever the phone allows
  await page.getByRole('button', { name: 'Notifications' }).click();
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toContainText(/Payments: \d/);
  await page.getByRole('dialog', { name: 'Notifications' }).getByRole('button', { name: 'Close' }).click();

  await page.goto('/recurring');
  const hint = page.getByTestId('reminders-hint').filter({ visible: true });
  await hint.getByRole('button', { name: 'Turn on' }).click();
  await expect(hint).toBeHidden();
  await expect.poll(() => devices(request)).toEqual(['https://web.push.apple.com/e2e']);

  await page.goto('/account');
  const card = page.getByTestId('reminders-card');
  await expect(card.getByRole('switch')).toBeChecked();
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/reminders-settings.png' });

  // A push arriving at the real worker
  const cdp = await context.newCDPSession(page);
  const registration = new Promise<string>((resolve) => cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
    if (registrations[0]) resolve(registrations[0].registrationId);
  }));
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(page.url()).origin, registrationId: await registration,
    data: JSON.stringify({ title: 'Rent', body: 'Today · ₪ 3,500', url: '/recurring', tag: 'bills' }) });
  await expect.poll(() => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications())
    .map((n) => [n.title, n.body, n.tag, (n.data as { url: string }).url]))).toEqual([['Rent', 'Today · ₪ 3,500', 'bills', '/recurring']]);
  // Tapping it moves the open app to the payments
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'open-reminder', url: '/recurring' } })));
  await page.waitForURL('**/recurring');

  await logout(page);
  expect(await devices(request)).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('e2e-subscription'))).toBeNull();
  // The same person signs in again: nothing to turn on
  await login(page, IVY.email);
  await expect.poll(() => devices(request), { timeout: 15_000 }).toEqual(['https://web.push.apple.com/e2e']);
});
