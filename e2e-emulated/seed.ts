/**
 * Seeds the Auth + Firestore emulators for the authenticated E2E suite.
 *
 * Auth users are created through the Auth emulator REST endpoint (returns the
 * generated uid); Firestore documents are written with security rules
 * DISABLED via @firebase/rules-unit-testing, so a two-member family with its
 * private goals and secret expenses can be set up directly without replaying
 * the whole invite flow.
 */
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, Timestamp } from 'firebase/firestore';
import {
  E2E_PROJECT_ID, AUTH_EMULATOR, FIRESTORE_EMULATOR_HOST, FIRESTORE_EMULATOR_PORT,
  PASSWORD, ALICE, BOB, CAROL, DAVE, ERIN, FRANK, GRACE, HEIDI, IVY, JUDY, KIM, LEO, MIA, NINA, OLGA, PAVEL, RITA, SARA, TARA, UMA, LEO_DECEMBER,
} from './constants';

async function createAuthUser(email: string, password: string): Promise<string> {
  const res = await fetch(
    `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  if (!res.ok) throw new Error(`auth seed failed for ${email}: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { localId: string };
  return data.localId;
}

export interface SeededUsers {
  aliceUid: string;
  bobUid: string;
  carolUid: string;
  daveUid: string;
  erinUid: string;
  frankUid: string;
  graceUid: string;
  heidiUid: string;
  ivyUid: string;
  judyUid: string;
  kimUid: string;
  leoUid: string;
  miaUid: string;
}

function profile(uid: string, name: string, email: string, extra: Record<string, unknown> = {}) {
  return {
    id: uid, name, email,
    currency: 'ILS', language: 'en', theme: 'mist', darkMode: false,
    accountType: 'personal', onboarded: true,
    createdAt: Timestamp.now(),
    ...extra,
  };
}

export async function seedEmulators(): Promise<SeededUsers> {
  const aliceUid = await createAuthUser(ALICE.email, PASSWORD);
  const bobUid = await createAuthUser(BOB.email, PASSWORD);
  const carolUid = await createAuthUser(CAROL.email, PASSWORD);
  const daveUid = await createAuthUser(DAVE.email, PASSWORD);
  const erinUid = await createAuthUser(ERIN.email, PASSWORD);
  const frankUid = await createAuthUser(FRANK.email, PASSWORD);
  const graceUid = await createAuthUser(GRACE.email, PASSWORD);
  const heidiUid = await createAuthUser(HEIDI.email, PASSWORD);
  const ivyUid = await createAuthUser(IVY.email, PASSWORD);
  const judyUid = await createAuthUser(JUDY.email, PASSWORD);
  const kimUid = await createAuthUser(KIM.email, PASSWORD);
  const leoUid = await createAuthUser(LEO.email, PASSWORD);
  const miaUid = await createAuthUser(MIA.email, PASSWORD);
  const ninaUid = await createAuthUser(NINA.email, PASSWORD);
  const olgaUid = await createAuthUser(OLGA.email, PASSWORD);
  const pavelUid = await createAuthUser(PAVEL.email, PASSWORD);
  const ritaUid = await createAuthUser(RITA.email, PASSWORD);
  const saraUid = await createAuthUser(SARA.email, PASSWORD);
  const taraUid = await createAuthUser(TARA.email, PASSWORD);
  const umaUid = await createAuthUser(UMA.email, PASSWORD);

  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: E2E_PROJECT_ID,
    firestore: { host: FIRESTORE_EMULATOR_HOST, port: FIRESTORE_EMULATOR_PORT },
  });

  const familyId = 'e2e-family';

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();

    // Family: alice (owner) + bob
    await setDoc(doc(db, 'families', familyId), {
      name: 'E2E Family', ownerId: aliceUid, memberIds: [aliceUid, bobUid],
      createdAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'users', aliceUid), profile(aliceUid, ALICE.name, ALICE.email, { familyId, accountType: 'family' }));
    await setDoc(doc(db, 'users', bobUid), profile(bobUid, BOB.name, BOB.email, { familyId, accountType: 'family' }));

    // Alice's expense categories (one private)
    await setDoc(doc(db, 'categories', aliceUid, 'expense', 'cat-groceries'), {
      id: 'cat-groceries', userId: aliceUid, name: 'Groceries', icon: 'cart', color: '#E07A5F',
      type: 'expense', order: 0, isPrivate: false,
    });
    await setDoc(doc(db, 'categories', aliceUid, 'expense', 'cat-therapy'), {
      id: 'cat-therapy', userId: aliceUid, name: 'Therapy', icon: 'heart', color: '#A48BC9',
      type: 'expense', order: 1, isPrivate: true,
    });

    // A shared (regular) expense and a secret one, this month
    const now = Timestamp.now();
    await setDoc(doc(db, 'expenses', aliceUid, 'items', 'exp-shared'), {
      userId: aliceUid, amount: 120, currency: 'ILS', categoryId: 'cat-groceries',
      date: now, paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
      isRecurring: false, store: 'Shufersal', createdAt: now, updatedAt: now,
    });
    await setDoc(doc(db, 'expenses', aliceUid, 'items', 'exp-secret'), {
      userId: aliceUid, amount: 400, currency: 'ILS', categoryId: 'cat-therapy',
      date: now, paymentMethod: 'card', tags: [], privacy: 'secret', splits: [],
      isRecurring: false, store: 'PrivateClinic', createdAt: now, updatedAt: now,
    });

    // A shared goal and a private one
    await setDoc(doc(db, 'savingsGoals', aliceUid, 'goals', 'goal-shared'), {
      userId: aliceUid, name: 'Family Trip', targetAmount: 5000, currentAmount: 1000,
      currency: 'ILS', isPrivate: false, contributions: {}, createdAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'savingsGoals', aliceUid, 'goals', 'goal-private'), {
      userId: aliceUid, name: 'Surprise Gift', targetAmount: 2000, currentAmount: 500,
      currency: 'ILS', isPrivate: true, contributions: {}, createdAt: Timestamp.now(),
    });

    // Bob needs an income category so his own screens aren't empty
    await setDoc(doc(db, 'categories', bobUid, 'income', 'inc-salary'), {
      id: 'inc-salary', userId: bobUid, name: 'Salary', icon: 'cash', color: '#10b981',
      type: 'income', order: 0, isPrivate: false,
    });

    // Bob: an expense category the user created, with no folder — the edit-save regression
    await setDoc(doc(db, 'categories', bobUid, 'expense', 'cat-hobby'), {
      userId: bobUid, name: 'Hobby', icon: 'box', color: '#8AA9D6',
      type: 'expense', order: 0, isPrivate: false,
    });

    // Carol: a brand-new library-first account — no expense categories yet
    await setDoc(doc(db, 'users', carolUid), profile(carolUid, CAROL.name, CAROL.email, { expenseLibraryMode: true }));

    // Erin: ten categories this month, ₪10…₪100, ₪550 in total
    await setDoc(doc(db, 'users', erinUid), profile(erinUid, ERIN.name, ERIN.email));
    for (let i = 1; i <= 10; i += 1) {
      await setDoc(doc(db, 'categories', erinUid, 'expense', `erin-cat-${i}`), {
        userId: erinUid, name: `Erin ${i}`, icon: 'box', color: '#8AA9D6', type: 'expense', order: i, isPrivate: false,
      });
      await setDoc(doc(db, 'expenses', erinUid, 'items', `erin-exp-${i}`), {
        userId: erinUid, amount: i * 10, currency: 'ILS', categoryId: `erin-cat-${i}`,
        date: Timestamp.now(), paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
        isRecurring: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
      });
    }

    // Judy: coffee three times, then books once and later; «Art» comes first in the list
    await setDoc(doc(db, 'users', judyUid), profile(judyUid, JUDY.name, JUDY.email));
    for (const [order, name] of ['Art', 'Books', 'Coffee'].entries()) {
      await setDoc(doc(db, 'categories', judyUid, 'expense', `judy-${name}`), {
        userId: judyUid, name, icon: 'box', color: '#8AA9D6', type: 'expense', order, isPrivate: false,
      });
    }
    for (const [i, name] of ['Coffee', 'Coffee', 'Coffee', 'Books'].entries()) {
      const at = Timestamp.fromMillis(Date.now() - (4 - i) * 1000);
      await setDoc(doc(db, 'expenses', judyUid, 'items', `judy-${i}`), {
        userId: judyUid, amount: 10, currency: 'ILS', categoryId: `judy-${name}`,
        date: at, paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
        isRecurring: false, createdAt: at, updatedAt: at,
      });
    }

    // Kim: one category, one purchase today
    await setDoc(doc(db, 'users', kimUid), profile(kimUid, KIM.name, KIM.email));
    await setDoc(doc(db, 'categories', kimUid, 'expense', 'kim-food'), {
      userId: kimUid, name: 'Food', icon: 'box', color: '#8AA9D6', type: 'expense', order: 0, isPrivate: false,
    });
    await setDoc(doc(db, 'expenses', kimUid, 'items', 'kim-1'), {
      userId: kimUid, amount: 40, currency: 'ILS', categoryId: 'kim-food', store: 'Corner shop',
      date: Timestamp.now(), paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
      isRecurring: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });

    // Leo: the last days of the year
    await setDoc(doc(db, 'users', leoUid), profile(leoUid, LEO.name, LEO.email));
    await setDoc(doc(db, 'categories', leoUid, 'expense', 'leo-food'), {
      userId: leoUid, name: 'Food', icon: 'box', color: '#8AA9D6', type: 'expense', order: 0, isPrivate: false,
    });
    await setDoc(doc(db, 'categories', leoUid, 'income', 'leo-salary'), {
      userId: leoUid, name: 'Salary', icon: 'coin', color: '#18A957', type: 'income', order: 0, isPrivate: false,
    });
    const leoDay = Timestamp.fromDate(LEO_DECEMBER);
    for (const [id, store, amount] of [['leo-1', 'December shop', 61], ['leo-3', 'Mistaken shop', 17]] as const) {
      await setDoc(doc(db, 'expenses', leoUid, 'items', id), {
        userId: leoUid, amount, currency: 'ILS', categoryId: 'leo-food', store,
        date: leoDay, paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
        isRecurring: false, createdAt: leoDay, updatedAt: leoDay,
      });
    }
    await setDoc(doc(db, 'incomes', leoUid, 'items', 'leo-2'), {
      userId: leoUid, amount: 7000, currency: 'ILS', categoryId: 'leo-salary', date: leoDay,
      tags: [], privacy: 'regular', createdAt: leoDay, updatedAt: leoDay,
    });

    // Mia: the same shop two years ago and today, another one in between
    await setDoc(doc(db, 'users', miaUid), profile(miaUid, MIA.name, MIA.email));
    await setDoc(doc(db, 'categories', miaUid, 'expense', 'mia-food'), {
      userId: miaUid, name: 'Food', icon: 'box', color: '#8AA9D6', type: 'expense', order: 0, isPrivate: false,
    });
    await setDoc(doc(db, 'categories', miaUid, 'income', 'mia-pay'), {
      userId: miaUid, name: 'Pay', icon: 'coin', color: '#18A957', type: 'income', order: 0, isPrivate: false,
    });
    const today = new Date();
    const twoYearsAgo = Timestamp.fromDate(new Date(today.getFullYear() - 2, today.getMonth(), 10, 12));
    const monthsAgo = Timestamp.fromDate(new Date(today.getFullYear(), today.getMonth() - 3, 10, 12));
    for (const [id, store, amount, date] of [
      ['mia-old', 'Bike workshop', 412.5, twoYearsAgo], ['mia-mid', 'Book corner', 64, monthsAgo], ['mia-now', 'Bike rental', 30, Timestamp.now()],
    ] as const) {
      await setDoc(doc(db, 'expenses', miaUid, 'items', id), {
        userId: miaUid, amount, currency: 'ILS', categoryId: 'mia-food', store,
        date, paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
        isRecurring: false, createdAt: date, updatedAt: date,
      });
    }
    for (const [id, comment, amount, date] of [['mia-inc', 'Sold my bike', 700, twoYearsAgo], ['mia-inc-2', 'Bike refund', 90, monthsAgo]] as const) {
      await setDoc(doc(db, 'incomes', miaUid, 'items', id), {
        userId: miaUid, amount, currency: 'ILS', categoryId: 'mia-pay', comment, date,
        tags: [], privacy: 'regular', createdAt: date, updatedAt: date,
      });
    }

    // Nina: two categories, everything else is recorded by the offline spec
    await setDoc(doc(db, 'users', ninaUid), profile(ninaUid, NINA.name, NINA.email));
    for (const [id, name] of [['nina-food', 'Food'], ['nina-books', 'Books']] as const) {
      await setDoc(doc(db, 'categories', ninaUid, 'expense', id), {
        userId: ninaUid, name, icon: 'box', color: '#8AA9D6', type: 'expense', order: 0, isPrivate: false,
      });
    }

    // Ivy: eight bills due today, a goal and today's purchase
    await setDoc(doc(db, 'users', ivyUid), profile(ivyUid, IVY.name, IVY.email));
    await setDoc(doc(db, 'categories', ivyUid, 'expense', 'ivy-cat'), {
      userId: ivyUid, name: 'Ivy things', icon: 'box', color: '#8AA9D6', type: 'expense', order: 0, isPrivate: false,
    });
    await setDoc(doc(db, 'expenses', ivyUid, 'items', 'ivy-exp'), {
      userId: ivyUid, amount: 33, currency: 'ILS', categoryId: 'ivy-cat', comment: 'Ivy lunch',
      date: Timestamp.now(), paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
      isRecurring: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'savingsGoals', ivyUid, 'goals', 'ivy-goal'), {
      userId: ivyUid, name: 'Bike', icon: 'star', color: '#6366F1', targetAmount: 1000, currentAmount: 100,
      currency: 'ILS', contributions: {}, isPrivate: false, createdAt: Timestamp.now(),
    });
    for (let i = 1; i <= 8; i += 1) {
      await setDoc(doc(db, 'recurringPayments', ivyUid, 'items', `ivy-bill-${i}`), {
        userId: ivyUid, name: `Bill ${i}`, amount: 100, currency: 'ILS', categoryId: 'ivy-cat', frequency: 'monthly',
        startDate: Timestamp.now(), nextDueDate: Timestamp.now(), type: 'subscription', reminderDays: 3, isActive: true,
      });
    }

    // Frank: one purchase yesterday, which on the 1st is in the previous month
    await setDoc(doc(db, 'users', frankUid), profile(frankUid, FRANK.name, FRANK.email));
    await setDoc(doc(db, 'categories', frankUid, 'expense', 'cat-food'), {
      userId: frankUid, name: 'Food', icon: 'box', color: '#8AA9D6', type: 'expense', order: 0, isPrivate: false,
    });
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(12, 0, 0, 0);
    await setDoc(doc(db, 'expenses', frankUid, 'items', 'frank-yesterday'), {
      userId: frankUid, amount: 137, currency: 'ILS', categoryId: 'cat-food',
      date: Timestamp.fromDate(yesterday), paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
      isRecurring: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });

    // Grace: one entry of each kind plus a chat message, for the wipe in Settings
    await setDoc(doc(db, 'users', graceUid), profile(graceUid, GRACE.name, GRACE.email));
    for (const [type, id] of [['expense', 'cat-food'], ['income', 'cat-pay']] as const) {
      await setDoc(doc(db, 'categories', graceUid, type, id), {
        userId: graceUid, name: type === 'expense' ? 'Food' : 'Pay', icon: 'box', color: '#8AA9D6', type, order: 0, isPrivate: false,
      });
    }
    await setDoc(doc(db, 'expenses', graceUid, 'items', 'grace-exp'), {
      userId: graceUid, amount: 71, currency: 'ILS', categoryId: 'cat-food',
      date: Timestamp.now(), paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
      isRecurring: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'incomes', graceUid, 'items', 'grace-inc'), {
      userId: graceUid, amount: 900, currency: 'ILS', categoryId: 'cat-pay', date: Timestamp.now(),
      tags: [], privacy: 'regular', isRecurring: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'messages', graceUid, 'items', 'grace-msg'), {
      kind: 'user', text: 'lunch 71', status: 'saved', createdAt: Timestamp.now(),
    });

    // Pavel and Rita: shared expenses of both and one the family must not count
    const limitFamily = 'limit-family';
    await setDoc(doc(db, 'families', limitFamily), {
      name: 'Limit Family', ownerId: pavelUid, memberIds: [pavelUid, ritaUid], createdAt: Timestamp.now(),
    });
    for (const [uid, person] of [[pavelUid, PAVEL], [ritaUid, RITA]] as const) {
      await setDoc(doc(db, 'users', uid), profile(uid, person.name, person.email, { familyId: limitFamily, accountType: 'family' }));
      await setDoc(doc(db, 'categories', uid, 'expense', 'cat-food'), {
        userId: uid, name: 'Food', icon: 'box', color: '#8AA9D6', type: 'expense', order: 0, isPrivate: false,
      });
    }
    for (const [uid, id, amount, privacy] of [[pavelUid, 'p1', 300, 'regular'], [ritaUid, 'r1', 120, 'regular'], [ritaUid, 'r2', 400, 'secret']] as const) {
      await setDoc(doc(db, 'expenses', uid, 'items', id), {
        userId: uid, amount, currency: 'ILS', categoryId: 'cat-food', date: Timestamp.now(), paymentMethod: 'card',
        tags: [], privacy, splits: [], isRecurring: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
      });
    }

    // Sara: December cost more than the months before it, and January's cafe limit is nearly used up
    await setDoc(doc(db, 'users', saraUid), profile(saraUid, SARA.name, SARA.email));
    for (const [type, id, name] of [['expense', 'cat-cafe', 'Corner cafe'], ['expense', 'cat-food', 'Food'], ['income', 'cat-pay', 'Pay']] as const) {
      await setDoc(doc(db, 'categories', saraUid, type, id), {
        userId: saraUid, name, icon: 'box', color: '#8AA9D6', type, order: 0, isPrivate: false,
      });
    }
    await setDoc(doc(db, 'budgets', saraUid), { limits: { 'cat-cafe': 600 } });
    const saraYear = LEO_DECEMBER.getFullYear();
    for (const [id, category, amount, date, store] of [
      ['s-sep', 'cat-food', 1000, new Date(saraYear, 8, 10, 12), 'Market'], ['s-oct', 'cat-food', 1000, new Date(saraYear, 9, 10, 12), 'Market'],
      ['s-nov', 'cat-food', 1000, new Date(saraYear, 10, 10, 12), 'Market'], ['s-dec', 'cat-food', 1000, new Date(saraYear, 11, 10, 12), 'Market'],
      ['s-dec2', 'cat-cafe', 500, new Date(saraYear, 11, 12, 12), 'Bakery'],
      ['s-jan', 'cat-cafe', 440, new Date(saraYear + 1, 0, 1, 12), 'Birthday'], ['s-jan2', 'cat-cafe', 60, new Date(saraYear + 1, 0, 1, 13), 'Aroma'],
    ] as const) {
      await setDoc(doc(db, 'expenses', saraUid, 'items', id), {
        userId: saraUid, amount, currency: 'ILS', categoryId: category, store, date: Timestamp.fromDate(date), paymentMethod: 'card',
        tags: [], privacy: 'regular', splits: [], isRecurring: false, createdAt: Timestamp.fromDate(date), updatedAt: Timestamp.fromDate(date),
      });
    }
    const saraPay = Timestamp.fromDate(new Date(saraYear, 11, 1, 12));
    await setDoc(doc(db, 'incomes', saraUid, 'items', 's-pay'), {
      userId: saraUid, amount: 4000, currency: 'ILS', categoryId: 'cat-pay', date: saraPay,
      tags: [], privacy: 'regular', createdAt: saraPay, updatedAt: saraPay,
    });

    // Olga: one entry of each kind, for the copy that brings them back
    await setDoc(doc(db, 'users', olgaUid), profile(olgaUid, OLGA.name, OLGA.email));
    for (const [type, id] of [['expense', 'cat-food'], ['income', 'cat-pay']] as const) {
      await setDoc(doc(db, 'categories', olgaUid, type, id), {
        userId: olgaUid, name: type === 'expense' ? 'Food' : 'Pay', icon: 'box', color: '#8AA9D6', type, order: 0, isPrivate: false,
      });
    }
    await setDoc(doc(db, 'expenses', olgaUid, 'items', 'olga-exp'), {
      userId: olgaUid, amount: 62, currency: 'ILS', categoryId: 'cat-food',
      date: Timestamp.now(), paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
      isRecurring: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'incomes', olgaUid, 'items', 'olga-inc'), {
      userId: olgaUid, amount: 800, currency: 'ILS', categoryId: 'cat-pay', date: Timestamp.now(),
      tags: [], privacy: 'regular', isRecurring: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });

    // Heidi: an expense from three months ago whose card is still in the chat
    await setDoc(doc(db, 'users', heidiUid), profile(heidiUid, HEIDI.name, HEIDI.email));
    for (const [type, id, name] of [['expense', 'cat-food', 'Food'], ['expense', 'cat-books', 'Books'], ['income', 'cat-pay', 'Pay']] as const) {
      await setDoc(doc(db, 'categories', heidiUid, type, id), {
        userId: heidiUid, name, icon: 'box', color: '#8AA9D6', type, order: 0, isPrivate: false,
      });
    }
    const threeMonthsAgo = new Date(new Date().getFullYear(), new Date().getMonth() - 3, 15, 12);
    await setDoc(doc(db, 'expenses', heidiUid, 'items', 'heidi-old'), {
      userId: heidiUid, amount: 83, currency: 'ILS', categoryId: 'cat-food',
      date: Timestamp.fromDate(threeMonthsAgo), paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
      isRecurring: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'messages', heidiUid, 'items', 'heidi-text'), {
      userId: heidiUid, senderId: heidiUid, kind: 'user', text: 'old lunch 83', status: 'saved', expenseId: 'heidi-old', createdAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'messages', heidiUid, 'items', 'heidi-card'), {
      userId: heidiUid, senderId: 'bot', kind: 'bot', text: 'Saved', status: 'saved', expenseId: 'heidi-old', createdAt: Timestamp.now(),
      card: { kind: 'saved', data: { icon: 'box', color: '#8AA9D6', title: 'Food', catName: null, groupName: null,
        amount: 83, currency: '₪', expenseId: 'heidi-old', userMsgId: 'heidi-text' } },
    });

    // Uma: a long conversation, a message an hour
    await setDoc(doc(db, 'users', umaUid), profile(umaUid, UMA.name, UMA.email));
    await Promise.all(Array.from({ length: 320 }, (_, i) => setDoc(doc(db, 'messages', umaUid, 'items', `note-${i + 1}`), {
      userId: umaUid, senderId: umaUid, kind: 'user', text: `note ${i + 1}`, status: 'saved',
      createdAt: Timestamp.fromMillis(Date.now() - (320 - i) * 3_600_000),
    })));

    // …and the card of an old purchase among them, after note 40
    await setDoc(doc(db, 'categories', umaUid, 'expense', 'cat-food'), {
      userId: umaUid, name: 'Food', icon: 'box', color: '#8AA9D6', type: 'expense', order: 0, isPrivate: false,
    });
    const afterNote40 = Timestamp.fromMillis(Date.now() - 279.5 * 3_600_000);
    await setDoc(doc(db, 'expenses', umaUid, 'items', 'uma-old'), {
      userId: umaUid, amount: 64, currency: 'ILS', categoryId: 'cat-food', date: afterNote40, paymentMethod: 'card', tags: [],
      privacy: 'regular', splits: [], isRecurring: false, createdAt: afterNote40, updatedAt: afterNote40,
    });
    await setDoc(doc(db, 'messages', umaUid, 'items', 'uma-card'), {
      userId: umaUid, senderId: 'bot', kind: 'bot', text: 'Saved', status: 'saved', expenseId: 'uma-old', createdAt: afterNote40,
      card: { kind: 'saved', data: { icon: 'box', color: '#8AA9D6', title: 'Food', catName: null, groupName: null, amount: 64, currency: '₪', expenseId: 'uma-old' } },
    });

    // Tara: a standard category and one of her own, used three months ago
    await setDoc(doc(db, 'users', taraUid), profile(taraUid, TARA.name, TARA.email));
    for (const [id, name] of [['coffee', 'Coffee'], ['cat-dog', 'Dog']]) {
      await setDoc(doc(db, 'categories', taraUid, 'expense', id), {
        userId: taraUid, name, icon: 'box', color: '#8AA9D6', type: 'expense', order: 0, isPrivate: false,
      });
    }
    // The savings category under a name of her own, with a purchase filed there
    await setDoc(doc(db, 'categories', taraUid, 'expense', 'cat-nest'), {
      userId: taraUid, name: 'Nest egg', role: 'savings', icon: 'coin', color: '#8AA9D6', type: 'expense', order: 1, isPrivate: false,
    });
    await setDoc(doc(db, 'expenses', taraUid, 'items', 'tara-nest'), {
      userId: taraUid, amount: 55, currency: 'ILS', categoryId: 'cat-nest', date: Timestamp.fromDate(threeMonthsAgo),
      paymentMethod: 'card', tags: [], privacy: 'regular', splits: [], isRecurring: false,
      createdAt: Timestamp.fromDate(threeMonthsAgo), updatedAt: Timestamp.fromDate(threeMonthsAgo),
    });
    await setDoc(doc(db, 'categoryFolders', taraUid, 'expense', 'dining'), {
      userId: taraUid, name: 'Dining Out', icon: 'plate', color: '#E07A5F', type: 'expense', order: 0,
    });
    // A salary booked by the app: it copied the category's name into the comment
    await setDoc(doc(db, 'categories', taraUid, 'income', 'cat-pay'), {
      userId: taraUid, name: 'Pay', icon: 'cash', color: '#10b981', type: 'income', order: 0, isPrivate: false,
    });
    await setDoc(doc(db, 'recurringIncome', taraUid, 'items', 'tara-pay'), {
      userId: taraUid, name: 'Pay', amount: 5000, currency: 'ILS', categoryId: 'cat-pay', dayOfMonth: 1,
      nextDueDate: '2099-01-01', isActive: true, createdAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'incomes', taraUid, 'items', 'recurring-tara-pay-now'), {
      userId: taraUid, amount: 5000, currency: 'ILS', categoryId: 'cat-pay', date: Timestamp.now(), comment: 'Pay',
      tags: ['recurring'], recurringIncomeId: 'tara-pay', privacy: 'regular', createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
    for (const [id, amount, categoryId, store, card] of [
      ['tara-coffee', 21, 'coffee', 'Aroma', { title: 'Aroma', catName: 'Coffee' }],
      ['tara-dog', 34, 'cat-dog', null, { title: 'Dog', catName: null }],
    ] as const) {
      await setDoc(doc(db, 'expenses', taraUid, 'items', id), {
        userId: taraUid, amount, currency: 'ILS', categoryId, ...(store ? { store } : {}),
        date: Timestamp.fromDate(threeMonthsAgo), paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
        isRecurring: false, createdAt: Timestamp.fromDate(threeMonthsAgo), updatedAt: Timestamp.fromDate(threeMonthsAgo),
      });
      await setDoc(doc(db, 'messages', taraUid, 'items', `${id}-card`), {
        userId: taraUid, senderId: 'bot', kind: 'bot', text: 'Saved', status: 'saved', expenseId: id, createdAt: Timestamp.fromDate(threeMonthsAgo),
        card: { kind: 'saved', data: { icon: 'box', color: '#8AA9D6', ...card, groupName: null, amount, currency: '₪', expenseId: id } },
      });
    }

    // Dave: a little of everything the deletion must remove
    await setDoc(doc(db, 'users', daveUid), profile(daveUid, DAVE.name, DAVE.email));
    await setDoc(doc(db, 'categories', daveUid, 'expense', 'cat-food'), {
      id: 'cat-food', userId: daveUid, name: 'Food', icon: 'cart', color: '#E07A5F',
      type: 'expense', order: 0, isPrivate: false,
    });
    await setDoc(doc(db, 'expenses', daveUid, 'items', 'dave-exp'), {
      userId: daveUid, amount: 33, currency: 'ILS', categoryId: 'cat-food',
      date: Timestamp.now(), paymentMethod: 'card', tags: [], privacy: 'regular', splits: [],
      isRecurring: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
    await setDoc(doc(db, 'budgets', daveUid), { limits: { 'cat-food': 500 } });
    await setDoc(doc(db, 'users', daveUid, 'shortcutTokens', 'tok1'), { name: 'iPhone', tokenHash: 'f'.repeat(64), createdAt: Timestamp.now() });
  });

  await testEnv.cleanup();
  return { aliceUid, bobUid, carolUid, daveUid, erinUid, frankUid, graceUid, heidiUid, ivyUid, judyUid, kimUid, leoUid, miaUid };
}
