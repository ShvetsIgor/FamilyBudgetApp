import { test, expect } from '@playwright/test';
import { PAVEL, RITA } from './constants';
import { login } from './helpers';

test('the owner sets a shared limit, then one per member, and the other member sees it', async ({ page, browser }) => {
  await login(page, PAVEL.email);
  await page.goto('/expenses');
  await page.getByRole('button', { name: 'Family', exact: true }).click();
  await page.getByRole('link', { name: /Set a family limit/ }).click();
  await page.waitForURL('**/budget#family');

  await page.getByRole('button', { name: 'Set a family limit' }).click();
  await page.getByLabel(/^Monthly limit/).fill('1000');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  // 300 and 120; the hidden 400 is not counted
  const limit = page.getByTestId('family-limit');
  await expect(limit).toContainText(/420 of .*1,000/);
  await expect(limit).toContainText(/Left .*580/);
  await page.screenshot({ path: 'test-results/family-limit-shared.png' });

  const section = page.getByRole('region', { name: 'Family limit for the month' });
  await section.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('radio', { name: 'One for each member' }).click();
  await page.getByLabel(/^Rita/).fill('100');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(limit).toContainText(/120 of .*100/);
  await expect(limit).toContainText('No limit');

  const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const rita = await other.newPage();
  await login(rita, RITA.email);
  await rita.goto('/expenses');
  await rita.getByRole('button', { name: 'Family', exact: true }).click();
  await expect(rita.getByTestId('family-limit')).toContainText(/Over budget .*20/);
  await rita.screenshot({ path: 'test-results/family-limit-member.png' });
  await rita.getByRole('link', { name: /Family limit for the month/ }).click();
  await expect(rita.getByText(/Pavel sets the limit/)).toBeVisible();
  await expect(rita.getByRole('region', { name: 'Family limit for the month' }).getByRole('button', { name: 'Change' })).toHaveCount(0);
  await other.close();
});
