import { test, expect } from '@playwright/test';
import { OLGA } from './constants';
import { login } from './helpers';

test('everything deleted comes back from the downloaded copy', async ({ page }) => {
  await login(page, OLGA.email);
  await page.goto('/account');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download all data (JSON)' }).click();
  const copy = await (await download).path();

  await page.getByRole('button', { name: 'Delete all entries' }).click();
  await page.getByLabel(/^Type/).fill('delete');
  await page.getByRole('button', { name: 'Delete forever' }).click();
  await expect(page.getByText('All entries deleted.')).toBeVisible();

  await page.getByTestId('restore-file').setInputFiles(copy);
  const preview = page.getByTestId('restore-preview');
  await expect(preview).toContainText('Expenses: 1');
  await expect(preview).toContainText('Income: 1');
  await preview.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/restore-preview.png' });
  await preview.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('Done: the data from the copy is back.')).toBeVisible({ timeout: 20_000 });

  await page.goto('/expenses');
  await expect(page.getByText(/62/).first()).toBeVisible();

  // The same file again: nothing to add
  await page.goto('/account');
  await page.getByTestId('restore-file').setInputFiles(copy);
  await expect(preview).toContainText('You already have everything this copy holds.');
  // And a file that is something else
  await page.getByTestId('restore-file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await expect(page.getByRole('alert').filter({ hasText: 'not a copy' })).toBeVisible();
});
