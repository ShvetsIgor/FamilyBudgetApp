import { test, expect, type Page } from '@playwright/test';
import { LEO_DECEMBER, SARA } from './constants';
import { login } from './helpers';

test.describe.configure({ mode: 'serial' });

const SECOND_OF_JANUARY = new Date(LEO_DECEMBER.getFullYear() + 1, 0, 2, 10);
const bell = (page: Page) => page.getByRole('button', { name: 'Notifications' }).click();
const panel = (page: Page) => page.getByRole('dialog', { name: 'Notifications' });

test('the finished month is summed up in the bell once and opens its report', async ({ page }) => {
  await page.clock.setFixedTime(SECOND_OF_JANUARY);
  await login(page, SARA.email);
  await expect(page.getByTestId('home-recent')).toContainText('Aroma');
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith('month_summary_')))).toBe(true);
  await bell(page);
  await expect(panel(page).getByText('Month in review: December')).toHaveCount(1);
  await expect(panel(page)).toContainText(/Spent ₪\s1,500, 50% more than usual/);
  await expect(panel(page)).toContainText(/Corner cafe \+₪\s500/);
  await expect(panel(page)).toContainText(/₪\s2,500 left of ₪\s4,000 income/);
  await panel(page).getByText('Month in review: December').click();
  await expect(page).toHaveURL(/\/analytics$/);
  await expect(page.getByRole('button', { name: 'Last Month' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('report-spent')).toContainText('1,500');

  await page.goto('/home');
  await expect(page.getByTestId('home-recent')).toContainText('Aroma');
  await bell(page);
  await expect(panel(page).getByText('Month in review: December')).toHaveCount(1);
});

test('an earlier coffee is recorded again for today, and the cafe limit speaks up', async ({ page }) => {
  await page.clock.setFixedTime(SECOND_OF_JANUARY);
  await login(page, SARA.email);
  await page.getByTestId('home-recent').getByText('Aroma').click();
  await page.waitForURL('**/expenses/s-jan2');
  const repeat = page.getByRole('button', { name: 'Repeat today' });
  await repeat.click();
  await expect(page.getByText(/Recorded for today: ₪\s60/)).toBeVisible();
  await expect(page.getByTestId('limit-notice')).toContainText(/Corner cafe: ₪\s40 left of ₪\s600/);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(repeat).toBeVisible();
  await expect(page.getByTestId('limit-notice')).toHaveCount(0);

  await repeat.click();
  await page.getByRole('link', { name: 'Open', exact: true }).click();
  await expect(page).not.toHaveURL(/s-jan2/);
  await expect(page.getByRole('button', { name: 'Repeat today' })).toBeVisible();
  // Four hundred and forty, sixty and the one kept repeat: the undone one is gone from the server too
  await page.goto('/expenses');
  await expect(page.getByText('Aroma')).toHaveCount(2);
  await expect(page.getByText(/₪\s560/).first()).toBeVisible();
  await bell(page);
  await expect(panel(page)).toContainText(/Corner cafe: ₪\s40 left of ₪\s600/);
});
