import { test, expect, type Page } from '@playwright/test';
import { LEO, LEO_DECEMBER } from './constants';
import { login } from './helpers';

const oldYear = LEO_DECEMBER.getFullYear();
const month = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function typeIncome(page: Page, text: string) {
  const line = page.getByPlaceholder('Add expense…');
  await line.fill(text);
  await line.press('Enter');
  await page.getByTestId('home-question').getByRole('button', { name: 'Salary' }).click();
  await expect(page.getByTestId('home-question')).toHaveCount(0);
}

test.describe.configure({ mode: 'serial' });

test('in December «5.01» is next week, and the entry can be opened at once', async ({ page }) => {
  await page.clock.setFixedTime(new Date(oldYear, 11, 28, 10));
  await login(page, LEO.email);
  await typeIncome(page, '+900 5.01');
  await page.goto('/income');
  await expect(page.getByText(`December ${oldYear}`)).toBeVisible();
  await month(page, `Jan ${oldYear + 1}`).click();
  await expect(page.getByText(`January ${oldYear + 1}`)).toBeVisible();
  await expect(page.getByText(/900/).first()).toBeVisible();
});

test('on 2 January the year before is still there, and «30.12» is last week', async ({ page }) => {
  await page.clock.setFixedTime(new Date(oldYear + 1, 0, 2, 10));
  await login(page, LEO.email);
  await expect(page.getByTestId('home-recent')).toContainText('December shop');
  await typeIncome(page, '+500 30.12');
  await expect(page.getByTestId('home-recent')).toContainText('500');

  await page.goto('/income');
  await expect(page.getByText(`January ${oldYear + 1}`)).toBeVisible();
  await expect(page.getByText(/7,000/)).toHaveCount(0);
  await month(page, `Dec ${oldYear}`).click();
  await expect(page.getByText(/7,500/).first()).toBeVisible();

  await page.goto('/expenses');
  await month(page, `Dec ${oldYear}`).click();
  await expect(page.getByText('December shop')).toBeVisible();
  await expect(month(page, `Dec ${oldYear - 1}`)).toHaveCount(0);
  await page.getByRole('button', { name: 'Earlier' }).click();
  await expect(month(page, `Jan ${oldYear}`)).toBeInViewport();
});

test('on a wide screen a December purchase deleted from the open list leaves it at once', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.clock.setFixedTime(new Date(oldYear + 1, 0, 2, 10));
  await login(page, LEO.email);
  await page.goto('/expenses');
  await month(page, `Dec ${oldYear}`).click();
  await expect(page.getByText(/78/).first()).toBeVisible();
  const shop = page.getByText('Mistaken shop');
  await shop.hover();
  await page.locator('.group').filter({ has: shop }).getByRole('button', { name: '✕' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Mistaken shop', { exact: true })).toHaveCount(0);
  await expect(page.getByText('December shop')).toBeVisible();
  await expect(page.getByText(/78/)).toHaveCount(0);
});

test('a month opened without a connection is not called empty and loads when it returns', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date(oldYear + 1, 0, 2, 10));
  await login(page, LEO.email);
  await page.goto('/income');
  await expect(page.getByText(/900/).first()).toBeVisible();
  await context.setOffline(true);
  await month(page, `Dec ${oldYear}`).click();
  await expect(page.getByText('Couldn’t load your entries.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('No income', { exact: false })).toHaveCount(0);
  await context.setOffline(false);
  await expect(page.getByText(/7,500/).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Couldn’t load your entries.')).toHaveCount(0);
});
