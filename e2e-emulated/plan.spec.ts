import { test, expect } from '@playwright/test';
import { IVY } from './constants';
import { login } from './helpers';

test('bills stay one line above the purchases, and Plan says what it holds', async ({ page }) => {
  await login(page, IVY.email);
  const tabBar = page.getByRole('navigation', { name: 'Primary navigation' });

  await tabBar.getByRole('link', { name: 'Plan' }).click();
  const plan = page.getByRole('navigation', { name: 'Plan', exact: true });
  await expect(plan.getByRole('link', { name: 'Savings' })).toContainText('goals: 1');
  await expect(plan.getByRole('link', { name: 'Recurring' })).toContainText('to pay: 8');
  await plan.getByRole('link', { name: 'Savings' }).click();
  await expect(page.getByRole('button', { name: /^Bike/ })).toBeVisible();

  await tabBar.getByRole('link', { name: 'Transactions' }).click();
  const bills = page.getByRole('button', { name: /Upcoming bills · 8/ });
  await expect(bills).toContainText('to pay: 8');
  await expect(bills).toContainText(/800/);
  await expect(page.getByText('Bill 1').filter({ visible: true })).toHaveCount(0);
  await expect(page.getByText('Ivy lunch')).toBeInViewport();

  // Paying from the opened list books the expense and shortens the list
  await bills.click();
  await page.getByRole('button', { name: 'Mark paid' }).filter({ visible: true }).first().click();
  await expect(page.getByRole('button', { name: /Upcoming bills · 7/ })).toContainText('to pay: 7');
});
