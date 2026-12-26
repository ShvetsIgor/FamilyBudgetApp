import path from 'node:path';
import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { format } from 'date-fns';
import { ALICE, AUTH_EMULATOR, E2E_PROJECT_ID, FIRESTORE_EMULATOR_HOST, FIRESTORE_EMULATOR_PORT, PASSWORD } from './constants';
import { login, questionFor } from './helpers';

// Real auth, chat and Firestore writes; only the Groq-backed parse responses are stubbed.
const base = `http://${FIRESTORE_EMULATOR_HOST}:${FIRESTORE_EMULATOR_PORT}/v1/projects/${E2E_PROJECT_ID}/databases/(default)/documents`;
const owner = { Authorization: 'Bearer owner' };
const today = format(new Date(), 'yyyy-MM-dd');
const draft = (over: Record<string, unknown>) => ({
  type: 'expense', currency: 'ILS', date: today, confidence: 0.95, needsClarification: false,
  clarificationQuestion: null, suggestedCategoryName: null, merchant: null, ...over,
});

async function send(page: Page, text: string) {
  const composer = page.getByPlaceholder('Add expense…').filter({ visible: true });
  await composer.fill(text);
  await composer.press('Enter');
}
async function aliceUid(request: APIRequestContext) {
  const res = await request.post(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    { data: { email: ALICE.email, password: PASSWORD, returnSecureToken: true } });
  return (await res.json()).localId as string;
}
async function expenses(request: APIRequestContext, uid: string) {
  return ((await (await request.get(`${base}/expenses/${uid}/items?pageSize=200`, { headers: owner })).json()).documents ?? []) as
    { fields: Record<string, { stringValue?: string; integerValue?: string; doubleValue?: number; arrayValue?: { values?: { mapValue: { fields: Record<string, { stringValue?: string; doubleValue?: number; integerValue?: string }> } }[] } }> }[];
}
const amountOf = (field?: { integerValue?: string; doubleValue?: number }) => Number(field?.integerValue ?? field?.doubleValue);

test('one message with two purchases becomes two confirmable expenses', async ({ page, request }) => {
  const uid = await aliceUid(request);
  const before = (await expenses(request, uid)).length;
  let calls = 0;
  await page.route('**/api/chat/parse-expense', async (route) => {
    calls += 1;
    await route.fulfill({ json: { ok: true, expenses: [
      draft({ amount: 12, description: 'Bread', categoryId: 'cat-groceries' }),
      draft({ amount: 18, description: 'Massage', categoryId: 'cat-therapy' }),
    ] } });
  });
  await login(page, ALICE.email);
  await send(page, 'bread 12, massage 18');
  // Asked one by one, in the order they were written
  await expect(questionFor(page, '12')).toContainText('Bread');
  await expect(questionFor(page, '12')).toContainText('1 more');
  expect(calls).toBe(1);
  expect((await expenses(request, uid)).length).toBe(before); // nothing saved before confirmation

  await questionFor(page, '12').getByRole('button', { name: 'Groceries', exact: true }).click();
  await expect.poll(async () => (await expenses(request, uid)).length).toBe(before + 1);
  await questionFor(page, '18').getByRole('button', { name: 'Therapy', exact: true }).click();
  await expect.poll(async () => (await expenses(request, uid)).length).toBe(before + 2);
  const recorded = (await expenses(request, uid)).map((e) => [amountOf(e.fields.amount), e.fields.categoryId.stringValue]);
  expect(recorded).toEqual(expect.arrayContaining([[12, 'cat-groceries'], [18, 'cat-therapy']]));

  // One message, one Undo: both go
  await expect(page.getByText('Recorded: 2')).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await expenses(request, uid)).length).toBe(before);
});

test('choosing a category teaches the word, and the next message offers it first', async ({ page, request }) => {
  const uid = await aliceUid(request);
  await page.route('**/api/chat/parse-expense', (route) => route.fulfill({ json: { ok: true, expense:
    draft({ amount: Number(route.request().postDataJSON().text.match(/\d+/)[0]), description: 'Shmulik', categoryId: 'cat-groceries' }) } }));
  await login(page, ALICE.email);
  await send(page, 'Шмулик 50');
  await expect(page.getByText(/I’ll remember “шмулик” for next time/)).toBeVisible();
  await page.getByRole('button', { name: 'Category', exact: true }).filter({ visible: true }).last().click();
  await page.getByRole('button', { name: 'Without folder' }).filter({ visible: true }).click();
  await page.getByText('Therapy', { exact: true }).filter({ visible: true }).last().click();
  await expect.poll(async () => (await (await request.get(`${base}/users/${uid}/learnedKeywords/шмулик`, { headers: owner })).json())
    .fields?.categoryId?.stringValue).toBe('cat-therapy');

  await send(page, 'шмулик 70');
  await expect(questionFor(page, '70')).toBeVisible();
  const chips = questionFor(page, '70').getByRole('button', { name: /^(Therapy|Groceries)$/ });
  await expect(chips).toHaveText(['Therapy', 'Groceries']); // the taught category leads the model's guess
  await chips.first().click();
  await expect(questionFor(page, '70')).toHaveCount(0);
});

test('a receipt photo becomes one expense split across confirmed categories', async ({ page, request }) => {
  const uid = await aliceUid(request);
  let received = '';
  await page.route('**/api/chat/parse-receipt', async (route) => {
    received = route.request().postDataJSON().image;
    await route.fulfill({ json: { ok: true, receipt: {
      merchant: 'Shufersal Deal', date: today, currency: 'ILS', total: 76.1,
      groups: [
        { categoryId: 'cat-groceries', amount: 29.2, names: ['Milk', 'Bread', 'Bananas'] },
        { categoryId: null, amount: 46.9, names: ['Dish soap', 'Coffee'] },
      ],
    } } });
  });
  await login(page, ALICE.email);
  // A person cannot tap the camera while categories load; a test can, so wait
  await expect(page.getByPlaceholder('Add expense…').filter({ visible: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByTestId('receipt-photo-input').first().setInputFiles(path.join(__dirname, '../ai-evals/fixtures/receipt-shufersal.jpg'));

  await expect(page.getByRole('dialog').getByText('Shufersal Deal')).toBeVisible();
  expect(received).toMatch(/^data:image\/jpeg;base64,/); // compressed on the device, sent as JPEG
  const save = page.getByRole('button', { name: /^Save ₪/ }).filter({ visible: true });
  await expect(save).toBeDisabled();

  await page.getByRole('button', { name: 'Choose a category' }).filter({ visible: true }).click();
  await page.getByRole('button', { name: 'Without folder' }).filter({ visible: true }).click();
  await page.getByText('Therapy', { exact: true }).filter({ visible: true }).last().click();
  await expect(save).toBeEnabled();
  // Putting the sheet away keeps the choice
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Check the receipt' }).click();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByTestId('home-recent').getByRole('link', { name: /Shufersal Deal/ })).toBeVisible();

  const saved = (await expenses(request, uid)).find((e) => e.fields.store?.stringValue === 'Shufersal Deal');
  expect(saved).toBeTruthy();
  expect(amountOf(saved!.fields.amount)).toBe(76.1);
  expect(saved!.fields.categoryId.stringValue).toBe('cat-therapy'); // the largest group leads
  const splits = saved!.fields.splits.arrayValue?.values?.map((v) => [v.mapValue.fields.categoryId.stringValue, amountOf(v.mapValue.fields.amount)]);
  expect(splits).toEqual([['cat-groceries', 29.2]]);

  await page.reload();
  await expect(page.getByTestId('home-recent').getByRole('link', { name: /Shufersal Deal/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Save ₪/ })).toHaveCount(0);
});

test('a misread receipt is corrected in the form: closing keeps the card, saving settles it', async ({ page, request }) => {
  const uid = await aliceUid(request);
  await page.route('**/api/chat/parse-receipt', (route) => route.fulfill({ json: { ok: true, receipt: {
    merchant: 'Misread Market', date: today, currency: 'ILS', total: 60,
    groups: [
      { categoryId: 'cat-groceries', amount: 40, names: ['Milk'] },
      { categoryId: 'cat-therapy', amount: 20, names: ['Tea'] },
    ],
  } } }));
  await login(page, ALICE.email);
  // A person cannot tap the camera while categories load; a test can, so wait
  await expect(page.getByPlaceholder('Add expense…').filter({ visible: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByTestId('receipt-photo-input').first().setInputFiles(path.join(__dirname, '../ai-evals/fixtures/receipt-shufersal.jpg'));
  const edit = page.getByRole('button', { name: 'Fix in the form' }).filter({ visible: true });
  await expect(edit).toBeVisible();

  await edit.click();
  await page.waitForURL(/\/expenses\/new\?.*keep=1/);
  expect(page.url()).toContain('splits=');
  await expect(page.getByText('Misread Market').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(/Groceries/).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(/Therapy/).filter({ visible: true }).first()).toBeVisible();

  // Closing the form comes back to the untouched card and photo message
  await page.goBack();
  await page.getByRole('button', { name: 'Check the receipt' }).click(); // it waits, it does not cover the screen again
  await expect(edit).toBeVisible();

  // Saving from the form books one expense and the card is gone, also after a reload
  await edit.click();
  await page.waitForURL(/\/expenses\/new\?.*keep=1/);
  await page.getByRole('button', { name: /^Save receipt/ }).filter({ visible: true }).click();
  await page.waitForURL('**/home');
  await expect(edit).toHaveCount(0);
  const saved = (await expenses(request, uid)).filter((e) => e.fields.store?.stringValue === 'Misread Market');
  expect(saved).toHaveLength(1);
  expect(amountOf(saved[0].fields.amount)).toBe(60);
  await page.reload();
  await expect(page.getByText('Misread Market').filter({ visible: true }).first()).toBeVisible();
  await expect(edit).toHaveCount(0);
});
