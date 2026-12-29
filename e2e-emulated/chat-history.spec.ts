import { test, expect } from '@playwright/test';
import { UMA } from './constants';
import { login } from './helpers';

test('earlier messages are shown step by step, and the place is kept', async ({ page, context }) => {
  await login(page, UMA.email);
  await page.goto('/account/history');
  const note = (n: number) => page.getByText(`note ${n}`, { exact: true });
  const top = async (n: number) => (await note(n).boundingBox())!.y;
  const earlier = page.getByRole('button', { name: 'Show earlier' });
  await expect(note(221)).toBeVisible();
  await expect(note(220)).toHaveCount(0);

  // Nothing to read them from: the screen waits, and goes on by itself
  await context.setOffline(true);
  await earlier.click();
  await expect(page.getByText(/^No connection\. Earlier/)).toBeVisible();
  await context.setOffline(false);
  await expect(note(22)).toHaveCount(1, { timeout: 30_000 });
  await expect(note(221)).toBeInViewport();

  // Reading in the middle while one more step arrives above
  await earlier.scrollIntoViewIfNeeded();
  await expect(note(23)).toBeInViewport();
  const before = await top(23);
  await earlier.click();
  await expect(note(1)).toHaveCount(1);
  await expect(earlier).toHaveCount(0);
  await expect(note(320)).toHaveCount(1);
  expect(Math.abs(await top(23) - before)).toBeLessThan(3);

  // An old card is opened and left: the same messages, at the same place
  await page.getByText(/₪\s*64/).click();
  await expect(page).toHaveURL(/\/expenses\/uma-old$/);
  await page.goBack();
  await expect(note(41)).toBeInViewport();
  await expect(note(1)).toHaveCount(1);

  // Deleted there, it is gone from the conversation, and the place still holds
  await page.getByText(/₪\s*64/).click();
  await expect(page).toHaveURL(/\/expenses\/uma-old$/);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: /Delete/ }).click();
  await expect(page).toHaveURL(/\/account\/history/);
  await expect(note(41)).toBeInViewport();
  await expect(page.getByText(/₪\s*64/)).toHaveCount(0);
});
