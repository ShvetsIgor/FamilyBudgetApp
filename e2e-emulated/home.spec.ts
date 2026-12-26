import { test, expect, type APIRequestContext } from '@playwright/test';
import { format } from 'date-fns';
import { AUTH_EMULATOR, E2E_PROJECT_ID, FIRESTORE_EMULATOR_HOST, FIRESTORE_EMULATOR_PORT, KIM, PASSWORD } from './constants';
import { login, questionFor } from './helpers';

const base = `http://${FIRESTORE_EMULATOR_HOST}:${FIRESTORE_EMULATOR_PORT}/v1/projects/${E2E_PROJECT_ID}/databases/(default)/documents`;
const owner = { Authorization: 'Bearer owner' };

async function kimUid(request: APIRequestContext) {
  const signIn = await request.post(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    { data: { email: KIM.email, password: PASSWORD, returnSecureToken: true } });
  return (await signIn.json()).localId as string;
}

test('Home shows what was recorded, asks above the line, and other tabs say a question waits', async ({ page }) => {
  await page.route('**/api/chat/parse-expense', (route) => route.fulfill({ json: { ok: true, expense: {
    type: 'expense', amount: 33, currency: 'ILS', date: format(new Date(), 'yyyy-MM-dd'), categoryId: 'kim-food', confidence: 0.95,
    needsClarification: false, clarificationQuestion: null, suggestedCategoryName: null, merchant: null, description: 'Taxi',
  } } }));
  await login(page, KIM.email);
  await expect(page.getByTestId('home-recent').getByRole('link', { name: /Corner shop/ })).toBeVisible();
  await expect(page.getByTestId('home-budget')).toContainText(/₪\s40/); // no budget yet: what was spent
  await expect(page.getByTestId('home-budget')).toContainText('Tap to set a budget');

  const line = page.getByPlaceholder('Add expense…');
  await line.fill('taxi 33');
  await line.press('Enter');
  await expect(questionFor(page, '33')).toContainText('Taxi');

  // Not answered: it survives leaving, and the tab bar says so
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Plan' }).click();
  await expect(page.getByRole('img', { name: 'A question is waiting' })).toBeVisible();
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: /Home/ }).click();
  await questionFor(page, '33').getByRole('button', { name: 'Food', exact: true }).click();
  await expect(page.getByTestId('home-question')).toHaveCount(0);
  await expect(page.getByTestId('home-recent').getByRole('link', { name: /₪\s33$/ })).toBeVisible();
  await expect(page.getByTestId('home-budget')).toContainText(/₪\s73/);
});

test('an entry made elsewhere shows up on return, without a reload', async ({ page, request }) => {
  const uid = await kimUid(request);
  await login(page, KIM.email);
  const list = page.getByTestId('home-recent');
  await expect(list.getByRole('link', { name: /Corner shop/ })).toBeVisible();

  const now = { timestampValue: new Date().toISOString() };
  const created = await request.patch(`${base}/expenses/${uid}/items/kim-siri`, { headers: owner, data: { fields: {
    userId: { stringValue: uid }, amount: { integerValue: '19' }, currency: { stringValue: 'ILS' }, categoryId: { stringValue: 'kim-food' },
    store: { stringValue: 'By voice' }, date: now, createdAt: now, updatedAt: now, paymentMethod: { stringValue: 'other' },
    tags: { arrayValue: {} }, splits: { arrayValue: {} }, privacy: { stringValue: 'regular' }, isRecurring: { booleanValue: false },
  } } });
  expect(created.ok()).toBe(true);
  await expect(list.getByText('By voice')).toHaveCount(0);

  await expect.poll(async () => {
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    return list.getByText('By voice').count();
  }, { timeout: 20_000 }).toBe(1);
  await expect(list.getByRole('link', { name: /Corner shop/ })).toBeVisible();
});

test('× drops a save that never happened, and never hides one that did', async ({ page, request }) => {
  const uid = await kimUid(request);
  const write = async (path: string, fields: object) => {
    expect((await request.patch(`${base}/${path}`, { headers: owner, data: { fields } })).ok(), path).toBe(true);
  };
  // Both lost the connection while saving; only the second one had reached the server
  for (const [id, text, age] of [['kim-lost', 'lost 11', 60], ['kim-done', 'done 40', 90]] as const) {
    await write(`messages/${uid}/items/${id}`, {
      userId: { stringValue: uid }, senderId: { stringValue: uid }, kind: { stringValue: 'user' }, text: { stringValue: text }, status: { stringValue: 'failed' },
      createdAt: { timestampValue: new Date(Date.now() - age * 1000).toISOString() },
      parsed: { mapValue: { fields: { amount: { integerValue: text.split(' ')[1] }, currency: { stringValue: 'ILS' } } } },
      saveAttempt: { mapValue: { fields: { categoryId: { stringValue: 'kim-food' }, startedAt: { stringValue: new Date().toISOString() } } } },
    });
  }
  await write(`users/${uid}/entryOperations/chat-kim-done`, { kind: { stringValue: 'expense' }, entryId: { stringValue: 'kim-1' } });
  const statusOf = async (id: string) => (await (await request.get(`${base}/messages/${uid}/items/${id}`, { headers: owner })).json()).fields.status.stringValue;

  await login(page, KIM.email);
  const question = page.getByTestId('home-question');
  await expect(question).toContainText('lost 11');
  await page.getByRole('button', { name: 'Don’t record' }).click();
  await expect(question).toContainText('done 40');
  // The screen answers first, the server a moment later
  await expect.poll(() => statusOf('kim-lost')).toBe('undone');

  let said = '';
  page.once('dialog', (d) => { said = d.message(); void d.accept(); });
  await page.getByRole('button', { name: 'Don’t record' }).click();
  await expect(question).toHaveCount(0);
  expect(said).toContain('already saved');
  await expect.poll(() => statusOf('kim-done')).toBe('saved');
  await expect(page.getByTestId('home-recent').getByRole('link', { name: /₪\s40$/ })).toHaveCount(1);
});

test('without a connection nothing locks and nothing is lost', async ({ page, context }) => {
  await page.route('**/api/chat/parse-expense', (route) => route.fulfill({ json: { ok: true, expense: {
    type: 'expense', amount: 27, currency: 'ILS', date: format(new Date(), 'yyyy-MM-dd'), categoryId: 'kim-food', confidence: 0.95,
    needsClarification: false, clarificationQuestion: null, suggestedCategoryName: null, merchant: null, description: 'Tea',
  } } }));
  await login(page, KIM.email);
  const line = page.getByPlaceholder('Add expense…');
  await line.fill('tea 27');
  await line.press('Enter');
  await expect(questionFor(page, '27')).toContainText('Tea');

  await context.setOffline(true);
  await questionFor(page, '27').getByRole('button', { name: 'Food', exact: true }).click();
  const retry = page.getByTestId('home-question').getByRole('button', { name: 'Retry' });
  await expect(retry).toBeEnabled({ timeout: 30_000 });
  await expect(line).toBeEnabled();

  await context.setOffline(false);
  await expect(async () => {
    if (await retry.isVisible() && await retry.isEnabled()) await retry.click();
    await expect(page.getByTestId('home-recent').getByRole('link', { name: /₪\s27$/ })).toHaveCount(1, { timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByTestId('home-question')).toHaveCount(0);
});
