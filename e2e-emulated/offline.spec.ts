import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { format } from 'date-fns';
import { AUTH_EMULATOR, E2E_PROJECT_ID, FIRESTORE_EMULATOR_HOST, FIRESTORE_EMULATOR_PORT, NINA, PASSWORD } from './constants';
import { login, questionFor } from './helpers';

// Saving without the internet: the entry stays on the device and is sent, once, by itself.
const base = `http://${FIRESTORE_EMULATOR_HOST}:${FIRESTORE_EMULATOR_PORT}/v1/projects/${E2E_PROJECT_ID}/databases/(default)/documents`;
const owner = { Authorization: 'Bearer owner' };
type Fields = Record<string, { integerValue?: string; doubleValue?: number; stringValue?: string }>;

async function ninaUid(request: APIRequestContext) {
  const signIn = await request.post(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    { data: { email: NINA.email, password: PASSWORD, returnSecureToken: true } });
  return (await signIn.json()).localId as string;
}
const num = (value?: { integerValue?: string; doubleValue?: number }) => Number(value?.integerValue ?? value?.doubleValue ?? 0);
/** Amounts on the server, and the month's total kept beside them: they must always agree. */
async function booked(request: APIRequestContext) {
  const uid = await ninaUid(request);
  const res = await request.get(`${base}/expenses/${uid}/items?pageSize=100`, { headers: owner });
  const docs = ((await res.json()).documents ?? []) as { fields: Fields }[];
  const stats = await request.get(`${base}/monthlyStats/${uid}/months/${format(new Date(), 'yyyy-MM')}`, { headers: owner });
  const total = stats.ok() ? num((await stats.json()).fields.totalExpenses) : 0;
  const amounts = docs.map((d) => num(d.fields.amount)).sort((a, b) => a - b);
  return { amounts, total, sum: amounts.reduce((a, b) => a + b, 0) };
}
async function expectBooked(request: APIRequestContext, amounts: number[]) {
  const sum = amounts.reduce((a, b) => a + b, 0);
  await expect.poll(() => booked(request), { timeout: 30_000 }).toEqual({ amounts, total: sum, sum });
}
async function press(page: Page, keys: string) {
  for (const key of keys) await page.getByRole('button', { name: key, exact: true }).click();
}
/** The app is ready to open without the internet once its worker has taken over. */
const workerReady = (page: Page) => page.waitForFunction(
  () => navigator.serviceWorker.controller?.state === 'activated', undefined, { timeout: 30_000 });

/** Signed in with the categories loaded: from here on the internet may go away. */
async function start(page: Page) {
  await login(page, NINA.email);
  await expect(page.getByPlaceholder('Add expense…')).toBeEnabled({ timeout: 15_000 });
}

const notice = (page: Page) => page.getByTestId('connection-notice');
const recent = (page: Page, amount: number) => page.getByTestId('home-recent').getByRole('link', { name: new RegExp(`₪\\s${amount}$`) });

test('the form saves without the internet; the entry can be corrected, deleted, and is sent once', async ({ page, context, request }) => {
  await start(page);
  await workerReady(page);
  await context.setOffline(true);
  await expect(notice(page)).toContainText('No internet');

  // Two entries by the form, which was never opened before
  for (const amount of ['37', '12']) {
    await page.getByRole('button', { name: 'New Expense', exact: true }).click();
    await page.waitForURL('**/expenses/new');
    await press(page, amount);
    await page.getByRole('button', { name: new RegExp(`Save receipt ₪${amount}`) }).click();
    await page.waitForURL('**/expenses');
    await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: /Home/ }).click();
    await page.waitForURL('**/home');
  }
  await expect(notice(page)).toContainText('2');
  await expect(recent(page, 37)).toContainText('waiting to be sent');

  // One is corrected, the other deleted, still without the internet
  await recent(page, 37).click();
  await page.waitForURL(/\/expenses\/form-[^/]+$/);
  await expect(page.getByText('It will be sent by itself')).toBeVisible();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.waitForURL('**/edit');
  await press(page, '⌫8');
  await page.getByRole('button', { name: 'Save ₪38', exact: true }).click();
  await page.waitForURL(/\/expenses\/form-[^/]+$/);
  await page.getByRole('button', { name: '← Back' }).click();
  await page.waitForURL('**/home');
  await recent(page, 12).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /^Delete/ }).first().click();
  await page.waitForURL(/\/(home|expenses)$/);
  expect((await booked(request)).amounts).toEqual([]);

  await context.setOffline(false);
  await expectBooked(request, [38]);
  await expect(notice(page)).toHaveCount(0);
  await page.goto('/home');
  await expect(recent(page, 38)).toBeVisible();
  await expect(recent(page, 38)).not.toContainText('waiting');
  await expect(recent(page, 12)).toHaveCount(0);
});

test('a network that answers nothing does not lose the entry, and it is booked once', async ({ page, request }) => {
  await start(page);
  await expect(recent(page, 38)).toBeVisible();
  await page.getByRole('button', { name: 'New Expense', exact: true }).click();
  await press(page, '7');
  // The phone shows a connection; Firestore gets nothing through it
  const dead = /127\.0\.0\.1:8090/;
  await page.route(dead, (route) => route.abort());
  await page.getByRole('button', { name: /Save receipt ₪7/ }).click();
  await page.waitForURL('**/expenses', { timeout: 20_000 });
  await expect(page.getByText('waiting to be sent', { exact: true })).toBeVisible();
  expect((await booked(request)).amounts).toEqual([38]);
  await page.unroute(dead);
  await expectBooked(request, [7, 38]);
  await expect(page.getByText('waiting to be sent', { exact: true })).toHaveCount(0);
});

test('Home records a known shop at once and reads the rest when the internet is back', async ({ page, context, request }) => {
  await page.route('**/api/chat/parse-expense', (route) => route.fulfill({ json: { ok: true, expense: {
    type: 'expense', amount: 33, currency: 'ILS', date: format(new Date(), 'yyyy-MM-dd'), categoryId: 'nina-books', confidence: 0.95,
    needsClarification: false, clarificationQuestion: null, suggestedCategoryName: null, merchant: null, description: 'Taxi',
  } } }));
  await start(page);
  await expect(recent(page, 38)).toBeVisible();
  await context.setOffline(true);
  await expect(notice(page)).toBeVisible();

  const line = page.getByPlaceholder('Add expense…');
  await line.fill('taxi 33');
  await line.press('Enter');
  await expect(page.getByTestId('home-waiting')).toContainText('taxi 33');
  await expect(page.getByTestId('home-question')).toHaveCount(0);

  await line.fill('Shufersal 44');
  await line.press('Enter');
  await questionFor(page, '44').getByRole('button', { name: 'Category', exact: true }).click();
  await page.getByRole('button', { name: 'Without folder' }).click();
  await page.getByRole('button', { name: 'Food', exact: true }).last().click();
  await expect(recent(page, 44)).toContainText('waiting to be sent');

  await context.setOffline(false);
  await expect(questionFor(page, '33')).toContainText('Taxi', { timeout: 30_000 });
  await expect(page.getByTestId('home-waiting')).toHaveCount(0);
  await questionFor(page, '33').getByRole('button', { name: 'Books', exact: true }).click();
  await expectBooked(request, [7, 33, 38, 44]);
});

test('the app opens on any of its screens without the internet', async ({ page, context }) => {
  await start(page);
  await workerReady(page);
  await context.setOffline(true);
  for (const path of ['/', '/expenses/new', '/expenses/chat-abc', '/analytics']) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    // The emulator build keeps no data on the device, so the app itself says what is wrong
    await expect(page.getByText('Can’t reach the server')).toBeVisible();
  }
  await context.setOffline(false);
  await expect(page.getByText('Can’t reach the server')).toHaveCount(0, { timeout: 30_000 });
});

test('an app closed in the middle of saving still has the entry', async ({ page, request }) => {
  await start(page);
  await page.getByRole('button', { name: 'New Expense', exact: true }).click();
  await press(page, '9');
  // Asked, and no answer yet
  const silent = /127\.0\.0\.1:8090/;
  await page.route(silent, () => {});
  await page.getByRole('button', { name: /Save receipt ₪9/ }).click();
  await page.goto('about:blank');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  expect((await booked(request)).amounts).not.toContain(9);
  await page.goto('/home');
  await expectBooked(request, [7, 9, 33, 38, 44]);
  await expect(recent(page, 9)).toBeVisible();
});
