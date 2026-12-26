import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { AUTH_EMULATOR, E2E_PROJECT_ID, FIRESTORE_EMULATOR_HOST, FIRESTORE_EMULATOR_PORT, HEIDI, PASSWORD } from './constants';
import { login } from './helpers';

// Simplification step 2: a mistake is corrected where it is seen.
const base = `http://${FIRESTORE_EMULATOR_HOST}:${FIRESTORE_EMULATOR_PORT}/v1/projects/${E2E_PROJECT_ID}/databases/(default)/documents`;
const owner = { Authorization: 'Bearer owner' };

async function docs(request: APIRequestContext, collection: string) {
  const signIn = await request.post(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    { data: { email: HEIDI.email, password: PASSWORD, returnSecureToken: true } });
  const uid = (await signIn.json()).localId as string;
  const res = await request.get(`${base}/${collection}/${uid}/items?pageSize=100`, { headers: owner });
  return ((await res.json()).documents ?? []) as { name: string; fields: Record<string, { integerValue?: string; booleanValue?: boolean }> }[];
}
async function press(page: Page, keys: string) {
  for (const key of keys) await page.getByRole('button', { name: key, exact: true }).click();
}

test('an old entry is opened from the chat history and deleted with its card', async ({ page, request }) => {
  await login(page, HEIDI.email);
  await page.goto('/account/history');
  await expect(page.getByText('old lunch 83')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /₪\s?83$/ }).click();
  await page.waitForURL('**/expenses/heidi-old');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /^Delete/ }).first().click();
  await expect.poll(async () => (await docs(request, 'expenses')).filter((d) => d.name.endsWith('/heidi-old')).length).toBe(0);
  expect((await docs(request, 'messages')).filter((d) => /heidi-(card|text)$/.test(d.name))).toHaveLength(0);
});

test('the expense keypad is there at once, and Back never reopens a saved form', async ({ page }) => {
  await login(page, HEIDI.email);
  await page.getByRole('button', { name: 'New Expense', exact: true }).click();
  await page.waitForURL('**/expenses/new');
  await press(page, '45'); // no tap on the amount first
  await page.getByRole('button', { name: /Save receipt ₪45/ }).click();
  await page.waitForURL('**/expenses');
  await page.goBack();
  await page.waitForURL('**/home');

  // The row opens the entry; editing returns to it, and Back leaves for Home
  await page.getByTestId('home-recent').getByRole('link', { name: /₪\s45$/ }).click();
  await page.waitForURL(/\/expenses\/[^/]+$/);
  const entryUrl = page.url();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.waitForURL('**/edit');
  await press(page, '⌫6');
  await page.getByRole('button', { name: 'Save ₪46', exact: true }).click();
  await page.waitForURL(entryUrl);
  await expect(page.getByText(/-.*46/)).toBeVisible();
  await page.getByRole('button', { name: '← Back' }).click();
  await page.waitForURL('**/home');
  await expect(page.getByTestId('home-recent').getByRole('link', { name: /₪\s46$/ })).toBeVisible();
});

test('split amounts are typed on the same keypad', async ({ page, request }) => {
  await login(page, HEIDI.email);
  await page.goto('/expenses/new');
  await press(page, '90');
  await page.getByRole('button', { name: 'Split', exact: true }).click();
  for (const [category, amount] of [['Food', '60'], ['Books', '30']]) {
    await page.getByRole('button', { name: /Add categor/ }).click();
    await page.getByRole('button', { name: 'Without folder' }).click();
    await page.getByText(category, { exact: true }).last().click();
    await press(page, amount);
    await expect(page.getByRole('button', { name: /^Total/ })).toContainText(category === 'Food' ? '₪30.00' : /^Total₪90$/);
  }
  await page.getByRole('button', { name: /Save receipt ₪90/ }).click();
  await page.waitForURL('**/expenses');
  await expect.poll(async () => (await docs(request, 'expenses')).map((d) => d.fields.amount.integerValue)).toContain('90');
});

test('correcting a monthly income asks about future months, and the repeat can be turned off', async ({ page, request }) => {
  const template = async () => (await docs(request, 'recurringIncome'))[0]?.fields;
  await login(page, HEIDI.email);
  await page.goto('/income/new');
  await press(page, '5000');
  await page.getByRole('button', { name: /Monthly income/ }).click();
  await page.getByRole('button', { name: /^\+₪ 5000/ }).click();
  await page.waitForURL((url) => url.pathname !== '/income/new');
  await expect.poll(async () => (await template())?.amount.integerValue).toBe('5000');

  const edit = async (from: string, keys: string, to: string) => {
    await page.goto('/home');
    await page.getByRole('link', { name: new RegExp(`\\+₪\\s${from}$`) }).click();
    await page.getByRole('button', { name: 'Edit Income' }).click();
    await page.waitForURL('**/edit');
    await press(page, keys);
    await page.getByRole('button', { name: `+₪ ${to}`, exact: true }).click();
  };

  // Closing the question saves nothing
  await edit('5,000', '⌫1', '5001');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await page.getByRole('button', { name: '+₪ 5001', exact: true }).click();
  await page.getByRole('button', { name: 'Only this one' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/edit'));
  expect((await template()).amount.integerValue).toBe('5000');
  // The entry says what comes next, and offers the corrected amount
  await expect(page.getByText(/^Next: .*5,000/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Use .*5,001.* from now on$/ })).toBeVisible();

  await edit('5,001', '⌫2', '5002');
  await page.getByRole('button', { name: 'This and future ones' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/edit'));
  await expect.poll(async () => (await template()).amount.integerValue).toBe('5002');
  await expect(page.getByText(/^Next: .*5,002/)).toBeVisible();

  await page.getByRole('button', { name: 'Turn repeat off' }).click();
  await expect(page.getByText('Repeat is off')).toBeVisible();
  expect((await template()).isActive.booleanValue).toBe(false);
  await page.getByRole('button', { name: 'Turn repeat on' }).click();
  await expect.poll(async () => (await template()).isActive.booleanValue).toBe(true);

  await page.goto('/income');
  await expect(page.getByRole('heading', { name: 'Monthly income' })).toBeVisible();
});
