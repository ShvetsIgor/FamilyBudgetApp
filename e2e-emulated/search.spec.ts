import { test, expect, type Page } from '@playwright/test';
import { MIA } from './constants';
import { login } from './helpers';

const year = new Date().getFullYear() - 2;
const field = (page: Page) => page.getByRole('searchbox', { name: 'Search all months' });
const summary = (page: Page) => page.getByTestId('search-summary');

test.describe.configure({ mode: 'serial' });

test('finds a purchase from two years ago, opens it and comes back to the results', async ({ page }) => {
  await login(page, MIA.email);
  await page.goto('/expenses');
  await expect(page.getByText('Bike rental')).toBeVisible();
  await expect(page.getByText('Bike workshop')).toHaveCount(0);
  await field(page).fill('bike');
  await expect(page.getByText('Bike workshop')).toBeVisible();
  await expect(page.getByText(new RegExp(`10 \\w+ ${year}`))).toBeVisible();
  await expect(summary(page)).toContainText('Found over all time: 2');
  await expect(summary(page)).toContainText('442.5');
  await expect(page.getByText('Book corner')).toHaveCount(0);
  await expect(field(page)).toBeFocused();

  await page.getByText('Bike workshop').click();
  await page.waitForURL('**/expenses/mia-old');
  await page.goBack();
  await expect(field(page)).toHaveValue('bike');
  await expect(page.getByText('Bike workshop')).toBeVisible();

  // The same words in the other list
  await summary(page).getByRole('link', { name: 'Also in income: 2' }).click();
  await page.waitForURL('**/income');
  await expect(page.getByText('Sold my bike')).toBeVisible();
  await expect(summary(page)).toContainText('790');

  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(summary(page)).toHaveCount(0);
  await expect(field(page)).toBeFocused();
  await expect(page.getByText('Sold my bike')).toHaveCount(0);
});

test('finds by amount, says when there is nothing, and forgets the words on leaving', async ({ page }) => {
  await login(page, MIA.email);
  await page.goto('/expenses');
  await field(page).fill('412');
  await expect(page.getByText('Bike workshop')).toBeVisible();
  await field(page).fill('zebra');
  await expect(page.getByText('Nothing found in expenses')).toBeVisible();
  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await page.waitForURL('**/home');
  await page.getByRole('link', { name: 'Transactions', exact: true }).click();
  await page.waitForURL('**/expenses');
  await expect(field(page)).toHaveValue('');
  await expect(page.getByText('Bike rental')).toBeVisible();
});

test('without a connection it says the results may be incomplete, then completes them', async ({ page, context }) => {
  await login(page, MIA.email);
  await page.goto('/expenses');
  await expect(page.getByText('Bike rental')).toBeVisible();
  await context.setOffline(true);
  await field(page).fill('bike');
  await expect(page.getByText('Bike rental')).toBeVisible();
  await expect(page.getByText('No connection: showing only', { exact: false })).toBeVisible({ timeout: 30_000 });
  await context.setOffline(false);
  await expect(page.getByText('Bike workshop')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('No connection: showing only', { exact: false })).toHaveCount(0);
});

test('on a wide screen the chat search reaches old entries and opens them', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await login(page, MIA.email);
  await page.getByTitle('Search (⌘K)').click();
  await page.getByPlaceholder('Search expenses, categories…').fill('workshop');
  await page.getByRole('button', { name: /Bike workshop/ }).click();
  await page.waitForURL('**/expenses/mia-old');
  await page.goto('/expenses');
  await field(page).fill('corner');
  await expect(page.getByText('Book corner')).toBeVisible();

  // Another income opened while the form is: the form must follow
  await field(page).fill('');
  await page.goto('/income');
  await field(page).fill('bike');
  await page.getByText('Sold my bike').click();
  await expect(page.locator('input[value="700"]')).toBeVisible();
  await page.getByText('Bike refund').click();
  await expect(page.locator('input[value="90"]')).toBeVisible();
  await expect(page.locator('input[value="700"]')).toHaveCount(0);
});
