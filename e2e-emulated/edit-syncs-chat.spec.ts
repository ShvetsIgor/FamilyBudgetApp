import { test, expect } from '@playwright/test';
import { BOB } from './constants';
import { login } from './helpers';

// Reported on a phone: a salary corrected in Income kept its old amount in chat.
test('correcting an income amount corrects its chat card', async ({ page }) => {
  await login(page, BOB.email);
  await page.goto('/income/new');
  for (const key of ['4', '3', '2', '1']) await page.getByRole('button', { name: key, exact: true }).filter({ visible: true }).click();
  await page.getByRole('button', { name: '+₪ 4321', exact: true }).click();
  await page.waitForURL((url) => url.pathname !== '/income/new');

  await page.goto('/home');
  await expect(page.getByText(/^\+₪\s4,321$/)).toBeVisible({ timeout: 15_000 });

  await page.goto('/income');
  await page.getByText(/4[,\s]?321/).filter({ visible: true }).last().click();
  await page.getByRole('button', { name: 'Edit Income' }).click();
  await page.waitForURL('**/edit');
  await page.getByRole('button', { name: '⌫', exact: true }).filter({ visible: true }).click();
  await page.getByRole('button', { name: '9', exact: true }).filter({ visible: true }).click();
  await page.getByRole('button', { name: '+₪ 4329', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/edit'));

  await page.goto('/home');
  await expect(page.getByText(/^\+₪\s4,329$/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/^\+₪\s4,321$/)).toHaveCount(0);

  await page.goto('/account/history');
  await expect(page.getByText(/^\+₪\s4,329$/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('edited', { exact: true })).toBeVisible();
  await expect(page.getByText(/^\+₪\s4,321$/)).toHaveCount(0);
});
