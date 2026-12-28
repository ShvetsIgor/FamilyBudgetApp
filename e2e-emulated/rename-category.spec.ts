import { test, expect, type Page } from '@playwright/test';
import { TARA } from './constants';
import { login } from './helpers';

/** Both ways there are: the name itself is a field once tapped, and the pencil leads to the editor. */
async function rename(page: Page, from: string, to: string, { tab, editor }: { tab?: string; editor?: boolean } = {}) {
  await page.goto('/categories');
  if (tab) await page.getByRole('button', { name: tab, exact: true }).filter({ visible: true }).first().click();
  const search = page.getByPlaceholder('Search…').filter({ visible: true }).first();
  await search.fill(from);
  const row = page.getByText(from, { exact: true }).filter({ visible: true }).first();
  await expect(row).toBeVisible();
  if (editor) {
    const edit = page.getByRole('button', { name: 'Edit', exact: true }).filter({ visible: true });
    await edit.click(); // the pencil opens a menu
    await expect(edit).toHaveCount(2);
    await edit.last().click();
    const name = page.getByPlaceholder(/name/i).filter({ visible: true }).first();
    await expect(name).toHaveValue(from);
    await name.fill(to);
    await page.getByRole('button', { name: 'Save', exact: true }).filter({ visible: true }).click();
    await expect(name).toHaveCount(0);
  } else {
    await row.click();
    const name = page.locator('input:focus');
    await expect(name).toHaveValue(from);
    await name.fill(to);
    await name.press('Enter');
  }
  await search.fill(to);
  await expect(page.getByText(to, { exact: true }).filter({ visible: true }).first()).toBeVisible();
}

test('a renamed category is renamed in the whole history, standard or own', async ({ page }) => {
  await login(page, TARA.email);
  await page.goto('/account/history');
  await expect(page.getByText('Aroma · Coffee', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Dog', { exact: true })).toBeVisible();

  await rename(page, 'Coffee', 'Morning cup');
  await rename(page, 'Dog', 'Rex', { editor: true });

  await page.goto('/account/history');
  await expect(page.getByText('Aroma · Morning cup', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Rex', { exact: true })).toBeVisible();
  await expect(page.getByText(/Coffee|Dog/)).toHaveCount(0);

  // The salary (its title and the line below it) and the monthly repeats under the list
  await rename(page, 'Pay', 'My job', { tab: 'Income' });
  await page.goto('/income');
  await expect(page.getByText('My job', { exact: true }).filter({ visible: true })).toHaveCount(3, { timeout: 15_000 });
  await expect(page.getByText('Pay', { exact: true })).toHaveCount(0);

  // The month of the purchases itself, and the chat of a wide screen
  await page.goto('/expenses/tara-dog');
  await expect(page.getByText('Rex', { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/home');
  await expect(page.getByText('Rex', { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Dining Out · Morning cup', { exact: true }).filter({ visible: true }).first()).toBeVisible();
});

test('a purchase in the renamed savings category can still be corrected', async ({ page }) => {
  await login(page, TARA.email);
  await page.goto('/expenses/tara-nest/edit');
  await expect(page.getByText('Nest egg', { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: '⌫', exact: true }).filter({ visible: true }).click();
  await page.getByRole('button', { name: '8', exact: true }).filter({ visible: true }).click();
  await page.getByRole('button', { name: /₪ ?58/ }).filter({ visible: true }).last().click();
  await page.waitForURL((url) => !url.pathname.endsWith('/edit'));
  await page.goto('/expenses/tara-nest');
  await expect(page.getByText(/₪\s?58/).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Nest egg', { exact: true }).filter({ visible: true }).first()).toBeVisible();
});
