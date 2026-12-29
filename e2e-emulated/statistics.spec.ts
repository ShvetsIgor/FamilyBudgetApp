import { test, expect } from '@playwright/test';
import { ERIN } from './constants';
import { login } from './helpers';

// Erin spends in ten categories, ₪10…₪100, ₪550 in total.
test('one report lists every category and its total, and the old address leads to it', async ({ page }) => {
  await login(page, ERIN.email);
  await page.goto('/statistics');
  await expect(page).toHaveURL(/\/analytics$/);
  // The small ones wait under one line: ₪30 + ₪20 + ₪10
  await expect(page.getByText('Erin 4', { exact: true })).toBeVisible();
  await expect(page.getByText('Erin 3', { exact: true })).toHaveCount(0);
  const more = page.getByRole('button', { name: /More categories: 3/ });
  await expect(more).toContainText(/₪\s*60/);
  await more.click();
  for (let i = 1; i <= 10; i += 1) {
    await expect(page.getByText(`Erin ${i}`, { exact: true })).toBeVisible();
  }
  const spent = page.getByTestId('report-spent');
  await expect(spent).toHaveText(/₪\s*550/); // the largest eight alone read less
  await page.getByRole('button', { name: '12 Months' }).click();
  await expect(page.getByText('Trend by month')).toBeVisible();
  await expect(spent).toHaveText(/₪\s*550/);
  await page.getByRole('button', { name: 'Last Month' }).click();
  await expect(page.getByText('No entries in this period')).toBeVisible();
});

test('a limit set in the report shows up in the budget, and the budget mode changes in place', async ({ page }) => {
  await login(page, ERIN.email);
  await page.goto('/budget');
  await page.getByRole('link', { name: 'Set category limits' }).click();
  await expect(page).toHaveURL(/\/categories$/); // lists categories nothing was spent on, too
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Reports' }).click();
  await page.getByRole('button', { name: /Erin 10/ }).click();
  await page.getByLabel('Monthly limit (0 to remove)').fill('80');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText(/^Over the ₪\s*80 limit by ₪\s*20$/)).toBeVisible();

  // Two edits in a row keep both, and zero removes only its own
  for (const value of ['50', '0']) {
    await page.getByRole('button', { name: /Erin 9/ }).click();
    await page.getByLabel('Monthly limit (0 to remove)').fill(value);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
  }
  // The budget is not a tab: it opens from the total it belongs to, and Back returns there
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Transactions' }).click();
  await page.getByTestId('month-total').click();
  await expect(page).toHaveURL(/\/budget$/);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/expenses$/);
  await page.getByTestId('month-total').click();
  await expect(page.getByText(/₪\s*100 \/ ₪\s*80/)).toBeVisible();

  await page.getByRole('button', { name: 'Change', exact: true }).click();
  await page.getByRole('radio', { name: /Monthly limit/ }).click();
  await page.locator('input[type=number]').fill('1000');
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.locator('dl')).toContainText(/Left₪\s*450/);
  await page.reload();
  await expect(page.locator('dl')).toContainText(/Left₪\s*450/);
  await expect(page.getByText(/₪\s*100 \/ ₪\s*80/)).toBeVisible();
  await expect(page.getByText('Erin 9')).toHaveCount(0);
});

test('a goal and a recurring payment are added from labelled buttons', async ({ page }) => {
  await login(page, ERIN.email);
  await page.goto('/savings');
  await page.getByRole('button', { name: 'New goal' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/savings\/new$/);
  await page.goto('/recurring');
  await page.getByRole('button', { name: 'New payment' }).filter({ visible: true }).click();
  await expect(page.getByPlaceholder(/Netflix/).filter({ visible: true })).toBeVisible();
});
