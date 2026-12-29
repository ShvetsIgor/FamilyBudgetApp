import { test, expect } from '@playwright/test';
import { AUTH_EMULATOR, E2E_PROJECT_ID, FIRESTORE_EMULATOR_HOST, FIRESTORE_EMULATOR_PORT, GRACE, PASSWORD } from './constants';
import { login } from './helpers';

const base = `http://${FIRESTORE_EMULATOR_HOST}:${FIRESTORE_EMULATOR_PORT}/v1/projects/${E2E_PROJECT_ID}/databases/(default)/documents`;

test('each place has one way in on a phone', async ({ page }) => {
  await login(page, GRACE.email);
  // Home carries the name, no second Add button, no bin and no verification card
  await expect(page.getByText('family.budget')).toBeVisible();
  await expect(page.getByPlaceholder('Add expense…')).toBeVisible();
  await expect(page.getByRole('link', { name: 'New Expense' })).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Clear chat' })).toHaveCount(0);
  await expect(page.getByText('Verify your email')).toHaveCount(0);

  // No menu: reports have a tab, settings a gear, categories live inside settings
  const tabBar = page.getByRole('navigation', { name: 'Primary navigation' });
  await expect(tabBar.getByRole('link')).toHaveText(['Home', 'Transactions', 'Savings', 'Recurring', 'Reports']);
  await expect(page.getByRole('button', { name: 'More' })).toHaveCount(0);
  await tabBar.getByRole('link', { name: 'Reports' }).click();
  await expect(page).toHaveURL(/\/analytics$/);
  await expect(tabBar.getByRole('link', { name: 'Reports' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByRole('button', { name: 'Sign Out' })).toBeVisible();
  await page.locator('main a[href="/categories"]').click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  await page.locator('main a[href="/budget"]').click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);

  // Income sits beside expenses under the same tab, and Add follows the list
  await tabBar.getByRole('link', { name: 'Transactions' }).click();
  await expect(page.getByRole('link', { name: 'New Expense' })).toHaveAttribute('href', '/expenses/new');
  const lists = page.getByRole('navigation', { name: 'Transactions' });
  await lists.getByRole('link', { name: 'Income' }).click();
  await expect(page).toHaveURL(/\/income$/);
  await expect(lists.getByRole('link', { name: 'Income' })).toHaveAttribute('aria-current', 'page');
  await expect(tabBar.getByRole('link', { name: 'Transactions' })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'Add income' }).click();
  await expect(page).toHaveURL(/\/income\/new$/);
});

test('chat and all entries are cleared from Settings, the entries only after a typed word', async ({ page, request }) => {
  const signIn = await request.post(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    { data: { email: GRACE.email, password: PASSWORD, returnSecureToken: true } });
  const uid = (await signIn.json()).localId as string;
  const count = async (path: string) => {
    const res = await request.get(`${base}/${path}`, { headers: { Authorization: 'Bearer owner' } });
    return ((await res.json()).documents ?? []).length as number;
  };

  await login(page, GRACE.email);
  await page.goto('/account/history');
  await expect(page.getByText('lunch 71')).toBeVisible();
  await page.goto('/account');
  await expect(page.getByText('Verify your email', { exact: true })).toBeVisible();

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Clear chat' }).click();
  await expect(page.getByText('Chat cleared.')).toBeVisible();
  expect(await count(`messages/${uid}/items`)).toBe(0);
  expect(await count(`expenses/${uid}/items`)).toBe(1); // the chat only

  await page.getByRole('button', { name: 'Delete all entries' }).click();
  const submit = page.getByRole('button', { name: 'Delete forever' });
  await expect(submit).toBeDisabled();
  await page.getByLabel(/^Type/).fill('delete');
  await submit.click();
  await expect(page.getByText('All entries deleted.')).toBeVisible();
  expect(await count(`expenses/${uid}/items`)).toBe(0);
  expect(await count(`incomes/${uid}/items`)).toBe(0);
  expect(await count(`categories/${uid}/expense`)).toBe(1);
});
