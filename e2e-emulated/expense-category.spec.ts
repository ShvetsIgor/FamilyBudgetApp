import { test, expect } from '@playwright/test';
import { JUDY } from './constants';
import { login } from './helpers';

test('a new expense starts in the category used most this month, and the picker leaves the keyboard closed', async ({ page }) => {
  await login(page, JUDY.email);
  const category = page.getByRole('button', { name: /Tap to/ });

  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button').click();
  await expect(category).toContainText('Coffee');

  // Opened directly: nothing but the form itself loads the month
  await page.goto('/expenses/new');
  await expect(category).toContainText('Coffee');

  await category.click();
  await expect(page.getByText('Most used')).toBeVisible();
  await expect(page.getByPlaceholder(/search/i)).not.toBeFocused();
  await page.getByRole('button', { name: 'Books', exact: true }).click();
  await expect(page.getByText('Most used')).toHaveCount(0);
  await expect(category).toContainText('Books');
});
