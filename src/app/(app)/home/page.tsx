'use client';

import { useCallback, useRef, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { format, isToday, isYesterday, parseISO } from 'date-fns';
import { formatDayMonth } from '@/shared/utils/yearlessDate';
import { getDateFnsLocale } from '@/shared/utils/dateLocale';

import { useAppSelector, useAppDispatch, useAppStore } from '@/store/store';
import { setTyping, removeMessage } from '@/features/chat/store/chatSlice';
import { removeExpense, mergeExpenses, prependExpense, setMonthLoaded } from '@/features/expenses/store/expensesSlice';
import { prependIncome, removeIncome, setIncomeStatus } from '@/features/income/store/incomeSlice';
import { updateRecurringItem } from '@/features/recurring/store/recurringSlice';
import { addNotification } from '@/features/notifications/store/notificationsSlice';

import { useLearnedKeywords } from '@/features/chat/hooks/useLearnedKeywords';
import { extractLearnableKeyword } from '@/features/chat/parser/keywordLearning';
import { learnKeyword } from '@/features/chat/parser/learning';

import { parseChatMessage, ChatSessionChangedError } from '@/features/chat/services/parseChatMessage';
import { fetchExpenseById, fetchMonthExpenses } from '@/features/expenses/services/expensesService';
import { claimWaitingMessage, addListItems, deleteMessage, updateMessage } from '@/features/chat/services/messagesService';
import { removeIncomeEntry, saveExpense } from '@/features/outbox/entries';
import { getItem, pendingExpense, pendingIncome } from '@/features/outbox/outboxStorage';
import { isConnectionError, isOffline, withLimit } from '@/shared/utils/connection';
import { undoSavedExpense } from '@/features/chat/services/undoSavedExpense';
import { fetchIncomeById, fetchMonthIncome } from '@/features/income/services/incomeService';
import { HomeScreen } from '@/features/home/components/HomeScreen';
import { BudgetSummary } from '@/features/home/components/BudgetSummary';
import { BottomSheet } from '@/features/home/components/BottomSheet';
import { QuestionCard } from '@/features/home/components/QuestionCard';
import { cardsUnderTheirItems } from '@/features/chat/services/listOrder';
import { latestNotice, openQuestions, plainText, waitingMessages, type HomeQuestion } from '@/features/home/openQuestions';
import { needsPreviousMonth, recentDays } from '@/features/home/recentDays';
import { HelpSheet } from '@/features/chat/components/HelpSheet';
import { useClock } from '@/shared/hooks/useClock';
import { collectBotContext } from '@/features/chat/bot/context';
import { alreadyDeletedPhrase, respondToUserMessage, saveErrorPhrase, unconfirmedSavePhrase } from '@/features/chat/bot/respond';
import { addMessage } from '@/features/chat/services/messagesService';
import { loadDigestMonths, sendDueDigests } from '@/features/chat/bot/digest';
import { isSlashCommand, handleSlashCommand, slashCommandNeedsExpenses } from '@/features/chat/bot/slash';
import { collectDigestContext } from '@/features/chat/bot/context';
import { computeDailyBudget } from '@/features/budget/utils/dailyBudget';

import { ChatScreen } from '@/features/chat/components/ChatScreen';
import { CategoryFolderPickerSheet } from '@/features/categories/components/CategoryFolderPickerSheet';
import { CategoryEditorSheet } from '@/features/categories/components/CategoryEditorSheet';
import { FolderEditorSheet } from '@/features/categories/components/FolderEditorSheet';
import { addCategory as addCategoryToDb } from '@/features/categories/services/categoriesService';
import { addFolder as addFolderToDb } from '@/features/categories/services/categoryFoldersService';
import { addFolder as addFolderAction } from '@/features/categories/store/categoriesSlice';
import { normalizeNameKey } from '@/shared/utils/normalizeName';
import { PinnedToday } from '@/features/chat/components/PinnedToday';
import { DateChip } from '@/features/chat/components/DateChip';
import { BotBubble, BotCardBubble } from '@/features/chat/components/BotBubble';
import { UserBubble, type UserBubbleStatus } from '@/features/chat/components/UserBubble';
import { answeredMessageIds, chatRecoveryAction, committedChatEntry, isChatOperationCommitted } from '@/features/chat/services/chatSaveRecovery';
import { SavedCard } from '@/features/chat/components/BotCard/SavedCard';
import { ClarifyCard } from '@/features/chat/components/BotCard/ClarifyCard';
import { ReceiptCard } from '@/features/chat/components/BotCard/ReceiptCard';
import { parseReceiptPhoto, readReceiptCard, saveReceipt, type ReceiptCardData } from '@/features/chat/services/receiptChat';
import { compressReceiptPhoto } from '@/features/chat/services/receiptImage';
import type { ReceiptGroup } from '@/features/ai/receiptParser/receipt';
import { isAppManagedSavingsCategory } from '@/features/categories/policy/categoryPolicy';
import { EnvelopesCard } from '@/features/chat/components/BotCard/EnvelopesCard';
import { Typing } from '@/features/chat/components/Typing';
import { useT } from '@/shared/hooks/useT';
import type { EnvelopesCardData } from '@/features/chat/components/BotCard/EnvelopesCard';
import type { Currency, SerializableIncome } from '@/shared/types';
import { formatAmount, getCurrencySymbol } from '@/shared/utils/currency';
import { useIsDesktop } from '@/shared/hooks/useIsDesktop';
import { toLocalDateKey, toLocalMonthKey } from '@/shared/utils/dateKey';
import { splitOwnCurrency } from '@/shared/utils/currencyTotals';
import { monthlyEquivalent } from '@/features/recurring/utils/schedule';
import { groupByCurrency, formatCurrencyTotals } from '@/features/family/utils/familyCurrency';

import type { SerializableChatMessage, StarterCardData } from '@/shared/types/message';
import type { ParseResult } from '@/shared/types/message';
import { addCategoryWithId, fetchCategories } from '@/features/categories/services/categoriesService';
import { fetchFolders } from '@/features/categories/services/categoryFoldersService';
import { addCategory as addCategoryAction } from '@/features/categories/store/categoriesSlice';
import { activateStarterCategories, needsStarterCategories } from '@/features/categories/services/starterCategories';
import { StarterCategoriesCard } from '@/features/chat/components/BotCard/StarterCategoriesCard';
import { readStarterCard } from '@/features/chat/components/BotCard/starterCardData';
import { createStarterFlow } from '@/features/chat/services/starterFlow';
import { recordExpense, recordSplitExpense } from '@/features/expenses/store/suggestionMemorySlice';

/** The entry a message recorded, if it did and the entry still exists. */
async function findBookedEntry(userId: string, userMsgId: string) {
  const operation = await committedChatEntry(userId, userMsgId);
  if (!operation) return null;
  const waiting = getItem(userId, operation.entryId);
  if (waiting) return waiting.kind === 'expense'
    ? { kind: 'expense' as const, entry: pendingExpense(waiting) } : { kind: 'income' as const, entry: pendingIncome(waiting) };
  if (operation.kind === 'income') {
    const entry = await fetchIncomeById(userId, operation.entryId);
    return entry && { kind: 'income' as const, entry };
  }
  const entry = await fetchExpenseById(userId, operation.entryId)
    .catch((err: Error) => { if (err.message === 'expense-not-found') return null; throw err; });
  return entry && { kind: 'expense' as const, entry };
}

/** Long enough to notice a wrong category, short enough not to be in the way */
const UNDO_MS = 15_000;

function msgTime(iso: string): string {
  return format(parseISO(iso), 'HH:mm');
}

function localDateKey(iso: string): string {
  return toLocalDateKey(iso);
}

function groupByDay(messages: SerializableChatMessage[]): { day: string; items: SerializableChatMessage[] }[] {
  const map = new Map<string, SerializableChatMessage[]>();
  for (const m of messages) {
    const key = localDateKey(m.createdAt);
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(m);
  }
  return Array.from(map.entries()).map(([day, items]) => ({ day, items }));
}

export default function HomePage() {
  const dispatch = useAppDispatch();
  const appStore = useAppStore();
  const router = useRouter();
  const t = useT();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const currency = useAppSelector((s) => s.ui.currency) as Currency;
  const messages = useAppSelector((s) => s.chat.messages);
  const typing = useAppSelector((s) => s.chat.typing);
  const categoriesReady = useAppSelector((s) => s.categories.status === 'ready');
  const language = useAppSelector((s) => s.ui.language);

  const dateFnsLocale = getDateFnsLocale(language);

  function dayLabel(iso: string): string {
    const d = parseISO(iso);
    if (isToday(d)) return t('common.today');
    if (isYesterday(d)) return t('common.yesterday');
    return formatDayMonth(d, dateFnsLocale);
  }

  const learned = useLearnedKeywords();

  const budgetMode = useAppSelector((s) => s.ui.budgetMode);
  const budgetDailyLimit = useAppSelector((s) => s.ui.budgetDailyLimit);
  const budgetMonthlyLimit = useAppSelector((s) => s.ui.budgetMonthlyLimit);

  const now = new Date();
  const todayStr = toLocalDateKey(now);
  const monthStr = toLocalMonthKey(now);

  const todaySpent = useAppSelector((s) =>
    splitOwnCurrency(
      s.expenses.list.filter((e) => toLocalDateKey(e.date) === todayStr),
      currency,
    ).ownTotal
  );
  // Budget arithmetic only works inside one currency: a $12 charge is not ₪12,
  // and there is no FX source. Foreign amounts are shown elsewhere, never folded
  // into the allowance.
  const monthSpent = useAppSelector((s) =>
    splitOwnCurrency(s.expenses.list.filter((e) => toLocalMonthKey(e.date) === monthStr), currency).ownTotal
  );
  const monthIncome = useAppSelector((s) =>
    splitOwnCurrency(s.income.list.filter((i) => toLocalMonthKey(i.date) === monthStr), currency).ownTotal
  );

  const dailyBudget = computeDailyBudget({
    mode: budgetMode,
    dailyLimit: budgetDailyLimit,
    monthlyLimit: budgetMonthlyLimit,
    monthSpent,
    monthIncome,
    now,
  });

  // PinnedToday display values
  // daily mode tracks today vs the daily limit;
  // monthly/auto track the month, so spent and total must both be month-scale
  // (auto's effective month budget is monthIncome — same as /budget page)
  const displaySpent = budgetMode === 'daily' ? todaySpent : monthSpent;
  const displayTotal = budgetMode === 'daily' ? dailyBudget
    : budgetMode === 'monthly' ? budgetMonthlyLimit
    : monthIncome;
  const displayLabel = budgetMode === 'daily' ? t('chat.today.budgetLabel') : t('chat.today.monthLabel');

  // Budget threshold alerts (85% / 100%) → bell, once per month per threshold
  useEffect(() => {
    if (!userId) return;
    const effectiveMonthBudget = budgetMode === 'monthly' ? budgetMonthlyLimit
      : budgetMode === 'auto' ? monthIncome
      : 0;
    if (effectiveMonthBudget <= 0) return;
    const pct = (monthSpent / effectiveMonthBudget) * 100;
    const threshold = pct >= 100 ? 100 : pct >= 85 ? 85 : 0;
    if (threshold === 0) return;
    const key = `budget_alert_${userId}_${format(new Date(), 'yyyy-MM')}`;
    try {
      const prev = Number(localStorage.getItem(key) ?? 0);
      if (threshold <= prev) return;
      localStorage.setItem(key, String(threshold));
    } catch { return; }
    dispatch(addNotification({
      kind: 'alert',
      title: t('notifications.budgetTitle'),
      text: threshold >= 100 ? t('notifications.budget100') : t('notifications.budget85'),
      createdAt: new Date().toISOString(),
    }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, monthSpent, monthIncome, budgetMode, budgetMonthlyLimit]);

  // Monthly subscription review → bell, once per calendar month.
  // Pull-based on launch (free plan, no server pushes), same as budget alerts.
  const recurringList = useAppSelector((s) => s.recurring.list);
  useEffect(() => {
    if (!userId) return;
    const subs = recurringList.filter((r) => r.isActive && r.type === 'subscription');
    if (subs.length < 2) return;
    const key = `subs_review_${userId}_${format(new Date(), 'yyyy-MM')}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch { return; }
    const sum = formatCurrencyTotals(
      groupByCurrency(subs.map((r) => ({ amount: monthlyEquivalent(r.amount, r.frequency), currency: r.currency }))),
      { fallback: currency },
    );
    dispatch(addNotification({
      kind: 'subscriptions',
      title: t('notifications.subsReviewTitle'),
      text: t('notifications.subsReviewText', { n: subs.length, sum }),
      createdAt: new Date().toISOString(),
    }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, recurringList]);

  const isDesktop = useIsDesktop();
  const allExpenses = useAppSelector((s) => s.expenses.list);
  const expenseCats = useAppSelector((s) => s.categories.expense);
  // A selector that filters returns a fresh array on every store action and
  // would re-render the whole chat screen; the filter belongs in a memo.
  const allExpenseCats = useMemo(
    () => expenseCats.filter((category) => !category.archived),
    [expenseCats],
  );
  const needsStarter = useMemo(() => needsStarterCategories(expenseCats), [expenseCats]);
  const allIncomes = useAppSelector((s) => s.income.list);
  const allIncomeCats = useAppSelector((s) => s.categories.income);
  // A receipt is split across the user's own categories, never the savings bucket
  const receiptCategories = useMemo(
    () => allExpenseCats.filter((category) => !isAppManagedSavingsCategory(category)),
    [allExpenseCats],
  );
  const expenseFolders = useAppSelector((s) => s.categories.folders.expense);
  const incomeFolders = useAppSelector((s) => s.categories.folders.income);

  // Load current month expenses on home mount so todaySpent is accurate
  const [monthLoadedFor, setMonthLoadedFor] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!userId) return;
    fetchMonthExpenses(userId, monthStr)
      .then((list) => {
        if (appStore.getState().auth.user?.id !== userId) return;
        dispatch(mergeExpenses(list));
        setMonthLoadedFor(userId);
        dispatch(setMonthLoaded(monthStr));
        setLoadFailed(false);
      })
      .catch(() => { if (appStore.getState().auth.user?.id === userId) setLoadFailed(true); });
  }, [userId, monthStr, dispatch, appStore, reload]);

  // Morning greeting / weekly summary, once on the first daily mount — and only
  // once the numbers exist. On a cold start nothing is loaded yet at mount, and
  // a digest sent then reads «₪0 yesterday» and cannot be sent again today.
  const incomeReady = useAppSelector((s) => s.income.status === 'ready');
  const incomeFailed = useAppSelector((s) => s.income.status === 'error');
  // Coming back to Home: the month is in the store, its totals need no waiting
  const monthKnown = useAppSelector((s) => s.expenses.loadedMonths.includes(monthStr));

  // The phone's list goes back past the 1st. Last month's incomes stay here.
  const [previousIncomes, setPreviousIncomes] = useState<SerializableIncome[]>([]);
  const monthEntries = useAppSelector((s) => s.expenses.list.filter((e) => toLocalMonthKey(e.date) === monthStr).length)
    + allIncomes.filter((i) => toLocalMonthKey(i.date) === monthStr).length;
  const wantsPrevious = !isDesktop && monthLoadedFor === userId && incomeReady && needsPreviousMonth(monthEntries, now);
  useEffect(() => {
    if (!userId || !wantsPrevious) return;
    const [year, month] = monthStr.split('-').map(Number);
    const previous = toLocalMonthKey(new Date(year, month - 2, 15));
    Promise.all([fetchMonthExpenses(userId, previous), fetchMonthIncome(userId, previous)])
      .then(([expenses, incomes]) => {
        if (appStore.getState().auth.user?.id !== userId) return;
        dispatch(mergeExpenses(expenses));
        setPreviousIncomes(incomes);
      })
      .catch(() => {}); // the list is just shorter
  }, [userId, wantsPrevious, monthStr, dispatch, appStore]);

  const limitsReady = useAppSelector((s) => s.budget.status === 'ready');
  const digestDataReady = monthLoadedFor === userId && incomeReady && limitsReady;
  const autoSentRef = useRef(false);
  useEffect(() => {
    if (!userId || !digestDataReady || autoSentRef.current) return;
    autoSentRef.current = true;
    sendDueDigests(userId).catch(() => {});
  }, [userId, digestDataReady]);

  const sendingRef = useRef(false);

  // What «Undo» above the line takes back: the entries of the last message, so
  // a list of purchases goes as a whole. It leaves by itself; the entry stays
  // in the list, where it can always be opened and deleted.
  const [savedBatch, setSavedBatch] = useState<{ key: string; ids: string[] } | null>(null);
  const noteSaved = useCallback((userMsg: { id: string; derivedFrom?: string }) => {
    const key = userMsg.derivedFrom ?? userMsg.id;
    setSavedBatch((prev) => ({ key, ids: prev?.key === key ? [...prev.ids.filter((id) => id !== userMsg.id), userMsg.id] : [userMsg.id] }));
  }, []);
  useEffect(() => {
    if (!savedBatch) return;
    const id = setTimeout(() => setSavedBatch(null), UNDO_MS);
    return () => clearTimeout(id);
  }, [savedBatch]);

  type IncomeClarifyContext = {
    botMsgId: string;
    /** Absent on cards written before the save was anchored to the original message */
    userMsgId?: string;
    amount: number;
    parsedDate?: string;
    parsedDateLabel?: string;
    parsedNote?: string;
  };
  type ExpenseClarifyContext = {
    botMsgId: string;
    userMsgId: string;
    amount: number;
    currency?: Currency;
    storeId?: string;
    storeName?: string;
    storeGroup?: string;
    parsedDate?: string;
    parsedDateLabel?: string;
    parsedNote?: string;
  };
  const [incomeCategorySheet, setIncomeCategorySheet] = useState<IncomeClarifyContext | null>(null);
  const [expenseCategorySheet, setExpenseCategorySheet] = useState<ExpenseClarifyContext | null>(null);
  // Inline creation from the clarify picker: without it a merchant whose
  // category does not exist yet is a dead end — the sheet used to offer
  // search over what already existed and nothing else.
  const [clarifyCatEditor, setClarifyCatEditor] = useState<{ type: 'expense' | 'income'; folderId: string | null } | null>(null);
  const [clarifyFolderEditor, setClarifyFolderEditor] = useState<'expense' | 'income' | null>(null);
  const [clarifyCreating, setClarifyCreating] = useState(false);
  // «Create my own category» from the starter card reuses the editor above
  const [starterEditor, setStarterEditor] = useState<{ botMsgId: string; card: StarterCardData } | null>(null);

  const buildEnrichedCtx = useCallback(() => collectDigestContext(appStore.getState()), [appStore]);

  const failureText = useMemo(() => saveErrorPhrase(language), [language]);

  // Parsed message → saved card, clarify chips or Split. The parse itself and
  // the first-expense setup around it live in `createStarterFlow`.
  const replyToParsed = useCallback(async (uid: string, userMsg: SerializableChatMessage, parsed: ParseResult) => {
    await updateMessage(uid, userMsg.id, { parsed });
    // Groq can take several seconds. Re-read categories and check the session
    // instead of replying against a profile captured before the request.
    const currentCtx = buildEnrichedCtx();
    if (!currentCtx || currentCtx.userId !== uid) return;
    const reply = await respondToUserMessage(userMsg, parsed, currentCtx);
    if (reply.saveFailed || reply.alreadyDeleted) {
      await updateMessage(uid, userMsg.id, { status: reply.saveFailed ? 'failed' : 'undone' });
    } else if (!reply.expense && !reply.income) {
      // Answered with a card or a question: waiting on the user, not stuck
      await updateMessage(uid, userMsg.id, { status: 'clarifying' });
    }
    for (const botMsg of reply.messages) {
      if (appStore.getState().auth.user?.id !== uid) return;
      await addMessage(botMsg);
    }
    if (reply.income) dispatch(prependIncome(reply.income));
    if (reply.income || reply.expense) noteSaved(userMsg);

    // Explicit Split requests can still be forwarded by specialized bot flows.
    // Normal merchant + amount input now stays in chat for user classification.
    if (reply.openSplit) {
      const params = new URLSearchParams({
        fromChat: 'true',
        amount: String(reply.openSplit.amount),
        userMsgId: reply.openSplit.userMsgId,
      });
      if (reply.openSplit.storeId) params.set('storeId', reply.openSplit.storeId);
      if (reply.openSplit.storeName) params.set('storeName', reply.openSplit.storeName);
      if (reply.openSplit.storeGroup) params.set('storeGroup', reply.openSplit.storeGroup);
      if (reply.openSplit.date) params.set('date', reply.openSplit.date);
      router.push(`/expenses/new?${params.toString()}`);
    }
  }, [appStore, buildEnrichedCtx, dispatch, router, noteSaved]);

  // The starter card shares the one-chat-operation-at-a-time guard with sends
  const sendLock = useMemo(() => ({
    acquire: () => {
      if (sendingRef.current) return false;
      sendingRef.current = true;
      return true;
    },
    release: () => { sendingRef.current = false; },
  }), []);

  // The queue of messages written without a connection rests until then
  const queuePausedUntilRef = useRef(0);
  const readTriesRef = useRef(new Map<string, number>());
  const claimingRef = useRef(false);
  const droppedRef = useRef(new Set<string>());
  const [readingQueue, setReadingQueue] = useState(false);
  // Built per call, not during render: the flow holds the send lock (a ref)
  const starterBotText = t('chat.starter.botText');
  const starterFlow = useCallback((patient = false) => createStarterFlow({
    currentUserId: () => appStore.getState().auth.user?.id,
    lock: sendLock,
    setTyping: (on) => { dispatch(setTyping(on)); },
    addMessage,
    updateMessage,
    addListItems,
    parse: async (text, uid, referenceDate) => {
      const outcome = await parseChatMessage(text, { learned, userId: uid, language, referenceDate, currency, patient });
      if (outcome.kind === 'offline') queuePausedUntilRef.current = Date.now() + (outcome.retryAfterMs ?? 10_000);
      return outcome;
    },
    reply: replyToParsed,
    expenseCategories: () => appStore.getState().categories.expense,
    messages: () => appStore.getState().chat.messages,
    fetchCategories,
    fetchFolders,
    activateStarterCategories,
    dispatch,
    language,
    botText: starterBotText,
    failureText,
    multiIntro: (count) => t('chat.multi.intro', { n: count }),
  }), [appStore, sendLock, dispatch, learned, language, currency, replyToParsed, starterBotText, failureText, t]);

  const handleSend = useCallback(async (text: string) => {
    if (!userId || !categoriesReady || sendingRef.current) return;
    sendingRef.current = true;

    dispatch(setTyping(true));

    try {
      if (!buildEnrichedCtx()) return;

      // Slash command — save user message, skip expense parsing
      if (isSlashCommand(text)) {
        await addMessage({ userId, senderId: userId, kind: 'user', text, status: 'saved' });
        await new Promise((r) => setTimeout(r, 150));
        // The reports add up what is loaded, and a week can start last month
        if (slashCommandNeedsExpenses(text) && !await loadDigestMonths(userId, new Date())) return;
        const reportCtx = buildEnrichedCtx();
        if (reportCtx) await handleSlashCommand(text, reportCtx);
        return;
      }

      await starterFlow().sendExpense(userId, text);
    } catch (err) {
      if (err instanceof ChatSessionChangedError || appStore.getState().auth.user?.id !== userId) return;
      // A rejected write used to fall straight through `finally`: the typing
      // dots cleared and nothing else happened — the message sat «pending»
      // with no reply and no error, and retyping it could duplicate an expense
      // that had in fact been saved. `failureText` is read before the try: the
      // React Compiler cannot compile a selector read inside a catch block.
      console.error('chat send failed', err);
      void addMessage({ userId, senderId: 'bot', kind: 'bot', status: 'saved', text: failureText });
    } finally {
      if (appStore.getState().auth.user?.id === userId) dispatch(setTyping(false));
      sendingRef.current = false;
    }
  }, [userId, categoriesReady, buildEnrichedCtx, dispatch, failureText, appStore, starterFlow]);

  // ── Receipt photos ───────────────────────────────────────────────────────
  // The photo is compressed on the phone, read by the server, and dropped:
  // only the draft lives on, in the card, until the user saves or discards it.
  const receiptTexts = {
    photo: t('chat.receipt.userText'),
    bot: t('chat.receipt.botText'),
    photoFailed: t('chat.receipt.photoFailed'),
    setupFirst: t('chat.receipt.setupFirst'),
    unconfirmed: t('chat.receipt.unconfirmed'),
    offline: t('chat.receipt.offline'),
  };
  const handlePhoto = useCallback(async (file: File) => {
    if (!userId || !categoriesReady || sendingRef.current) return;
    // The photo is not kept, so it cannot wait like a typed message does
    if (isOffline()) { window.alert(receiptTexts.offline); return; }
    sendingRef.current = true;
    dispatch(setTyping(true));
    const botSays = (text: string) => addMessage({ userId, senderId: 'bot', kind: 'bot', status: 'saved', text });
    try {
      // Setup restarts the ORIGINAL text; a photo is not stored, so ask for setup first
      if (needsStarterCategories(appStore.getState().categories.expense)) { await botSays(receiptTexts.setupFirst); return; }
      let image: string;
      try { image = await compressReceiptPhoto(file); }
      catch { await botSays(receiptTexts.photoFailed); return; }
      const userMsg = await addMessage({ userId, senderId: userId, kind: 'user', text: receiptTexts.photo, status: 'pending', receipt: true });
      const outcome = await parseReceiptPhoto(image, { userId, language });
      if (appStore.getState().auth.user?.id !== userId) return;
      await updateMessage(userId, userMsg.id, { status: 'clarifying' });
      if (appStore.getState().auth.user?.id !== userId) return;
      if (outcome.kind === 'receipt') {
        const data: ReceiptCardData = { ...outcome.receipt, userMsgId: userMsg.id };
        await addMessage({ userId, senderId: 'bot', kind: 'bot', status: 'clarifying', text: receiptTexts.bot, card: { kind: 'receipt', data } });
      } else {
        await botSays(outcome.kind === 'needs_categories' ? receiptTexts.setupFirst : outcome.message);
      }
    } catch (err) {
      if (err instanceof ChatSessionChangedError || appStore.getState().auth.user?.id !== userId) return;
      console.error('chat receipt failed', err);
      void addMessage({ userId, senderId: 'bot', kind: 'bot', status: 'saved', text: failureText });
    } finally {
      if (appStore.getState().auth.user?.id === userId) dispatch(setTyping(false));
      sendingRef.current = false;
    }
  // receiptTexts is rebuilt from `t` each render; `t` is the stable dependency
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, categoriesReady, dispatch, appStore, language, failureText, t]);

  /** Save = one expense with splits under the photo message's operation id; tapping it again is the retry. */
  const handleReceiptSave = useCallback(async (cardMsgId: string, data: ReceiptCardData, groups: ReceiptGroup[]) => {
    if (!userId || sendingRef.current) return;
    sendingRef.current = true;
    dispatch(setTyping(true));
    const unconfirmed = receiptTexts.unconfirmed;
    const deletedText = alreadyDeletedPhrase(language);
    try {
      void updateMessage(userId, data.userMsgId, { status: 'saving' }).catch(() => {});
      const result = await saveReceipt({
        userId, card: data, groups, language, addExpense: saveExpense,
        categories: appStore.getState().categories.expense,
      });
      if (result.status === 'saved') {
        dispatch(prependExpense(result.expense));
        dispatch(recordSplitExpense({
          merchant: data.merchant ?? undefined,
          categoryIds: [...new Set(groups.map((group) => group.categoryId!))],
          date: data.date,
        }));
        await updateMessage(userId, data.userMsgId, { status: 'saved', expenseId: result.expense.id });
        await addMessage(result.card);
        noteSaved({ id: data.userMsgId });
      } else {
        // Not awaited: offline these settle on reconnect, and the card would stay locked
        void updateMessage(userId, data.userMsgId, { status: result.status === 'deleted' ? 'undone' : 'failed' }).catch(() => {});
        void addMessage({ userId, senderId: 'bot', kind: 'bot', status: 'saved', text: result.status === 'deleted' ? deletedText : unconfirmed }).catch(() => {});
      }
      if (result.status !== 'unconfirmed') {
        dispatch(removeMessage(cardMsgId));
        await deleteMessage(userId, cardMsgId).catch(() => {});
      }
    } catch (err) {
      if (appStore.getState().auth.user?.id !== userId) return;
      console.error('chat receipt save failed', err);
      void addMessage({ userId, senderId: 'bot', kind: 'bot', status: 'saved', text: unconfirmed });
    } finally {
      if (appStore.getState().auth.user?.id === userId) dispatch(setTyping(false));
      sendingRef.current = false;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, dispatch, appStore, language, t]);

  /**
   * The form saves under the same operation id and marks the photo message
   * saved, which settles this card; closing the form comes back to it intact.
   * Merged like the save itself; an unassigned amount stays as the form's remainder.
   */
  const handleReceiptEdit = useCallback((data: ReceiptCardData, groups: ReceiptGroup[]) => {
    const assigned = new Map<string, number>();
    for (const group of groups) {
      if (group.categoryId) assigned.set(group.categoryId, Math.round(((assigned.get(group.categoryId) ?? 0) + group.amount) * 100) / 100);
    }
    const params = new URLSearchParams({
      fromChat: 'true', mode: 'split', keep: '1',
      amount: String(data.total), currency: data.currency, date: data.date, userMsgId: data.userMsgId,
    });
    if (data.merchant) params.set('storeName', data.merchant);
    if (assigned.size > 0) params.set('splits', [...assigned].map(([id, amount]) => `${id}:${amount}`).join(','));
    router.push(`/expenses/new?${params.toString()}`);
  }, [router]);

  /**
   * «Don't record». A save whose answer never arrived may have been booked
   * all the same, so the operation receipt is read before anything goes.
   */
  const discard = useCallback(async ({ userMsgId, cardMsgId }: { userMsgId?: string; cardMsgId?: string }) => {
    if (!userId || sendingRef.current) return;
    sendingRef.current = true;
    dispatch(setTyping(true));
    const checkFailed = t('home.dismissFailed');
    const alreadySaved = t('home.alreadySaved');
    const userMsg = appStore.getState().chat.messages.find((m) => m.id === userMsgId);
    const attempted = Boolean(userMsg?.saveAttempt) || userMsg?.status === 'saving' || userMsg?.status === 'failed';
    const dropCard = () => {
      if (!cardMsgId) return;
      dispatch(removeMessage(cardMsgId));
      void deleteMessage(userId, cardMsgId).catch(() => {});
    };
    try {
      const booked = userMsgId ? await withLimit(findBookedEntry(userId, userMsgId), 6_000) : null;
      if (appStore.getState().auth.user?.id !== userId) return;
      if (booked) {
        dispatch(booked.kind === 'expense' ? prependExpense(booked.entry) : prependIncome(booked.entry));
        void updateMessage(userId, userMsgId!, {
          status: 'saved', ...(booked.kind === 'expense' ? { expenseId: booked.entry.id } : { incomeId: booked.entry.id }),
        }).catch(() => {});
        dropCard();
        window.alert(alreadySaved);
        return;
      }
    } catch (err) {
      if (appStore.getState().auth.user?.id !== userId) return;
      console.error('discard check failed', err);
      // Nothing was ever sent for it: offline is no reason to keep asking
      if (attempted) { window.alert(checkFailed); return; }
    } finally {
      if (appStore.getState().auth.user?.id === userId) dispatch(setTyping(false));
      sendingRef.current = false;
    }
    if (userMsgId) void updateMessage(userId, userMsgId, { status: 'undone' }).catch(() => {});
    dropCard();
  }, [userId, dispatch, appStore, t]);

  const handleReceiptCancel = useCallback(
    (cardMsgId: string, data: ReceiptCardData) => discard({ userMsgId: data.userMsgId, cardMsgId }),
    [discard],
  );

  // Same shape and same compiler bail-out as handleExpenseClarifyChip below; deps are complete.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const handleIncomeClarifyChip = useCallback(async (
    context: IncomeClarifyContext,
    chip: { id: string; name: string; icon: string; color: string },
  ) => {
    if (!userId || sendingRef.current) return;
    // The save hangs off the message that asked — the original «+500», or the
    // card itself on cards written before they stored userMsgId — so a second
    // tap or a retry reuses one operation id and can never book twice.
    const anchor = messages.find((message) => message.id === (context.userMsgId ?? context.botMsgId));
    if (!anchor) return;
    sendingRef.current = true;
    dispatch(setTyping(true));
    const failureText = unconfirmedSavePhrase(language);
    const tracked = !!context.userMsgId;
    const markFailed = () => tracked
      ? updateMessage(userId, anchor.id, { status: 'failed' }).catch(() => {})
      : Promise.resolve();
    try {
      const enrichedCtx = buildEnrichedCtx();
      if (!enrichedCtx) return;
      if (tracked) {
        void updateMessage(userId, anchor.id, {
          status: 'saving',
          saveAttempt: { categoryId: chip.id, startedAt: new Date().toISOString() },
        }).catch(() => {});
      }
      const parsed: ParseResult = {
        amount: context.amount,
        categoryId: chip.id,
        confidence: 'high',
        isIncome: true,
        date: context.parsedDate,
        dateLabel: context.parsedDateLabel,
        note: context.parsedNote,
      };
      const reply = await respondToUserMessage(anchor, parsed, enrichedCtx);
      if (reply.saveFailed) await markFailed();
      if (reply.alreadyDeleted && tracked) await updateMessage(userId, anchor.id, { status: 'undone' });
      // Once booked (or known to be deleted) the card must not be tappable again
      if (reply.income || reply.alreadyDeleted) {
        dispatch(removeMessage(context.botMsgId));
        await deleteMessage(userId, context.botMsgId).catch(() => {});
        setIncomeCategorySheet(null);
      }
      if (reply.income) dispatch(prependIncome(reply.income));
      for (const botMsg of reply.messages) await addMessage(botMsg);
      if (reply.income) noteSaved(anchor);
      // Refused without saving, e.g. the category was archived meanwhile: ask again
      else if (tracked && !reply.saveFailed && !reply.alreadyDeleted) void updateMessage(userId, anchor.id, { status: 'clarifying' }).catch(() => {});
    } catch (err) {
      console.error('chat send failed', err);
      void markFailed();
      void addMessage({ userId, senderId: 'bot', kind: 'bot', status: 'saved', text: failureText });
    } finally {
      dispatch(setTyping(false));
      sendingRef.current = false;
    }
  }, [userId, messages, buildEnrichedCtx, dispatch, language, noteSaved]);

  // The deps below are complete; the compiler bails on this one handler once
  // its catch block captures the language, and it is not enabled for the build
  // (no `experimental.reactCompiler` in next.config.mjs), so this useCallback
  // is what actually keeps the identity stable for the clarify cards.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const handleExpenseClarifyChip = useCallback(async (
    context: ExpenseClarifyContext,
    chip: { id: string; name: string; icon: string; color: string },
  ) => {
    if (!userId || sendingRef.current) return;
    const originalMessage = messages.find((message) => message.id === context.userMsgId);
    if (!originalMessage) return;
    sendingRef.current = true;
    dispatch(setTyping(true));
    // Resolved before the try: the React Compiler cannot compile a call to an
    // imported function inside a catch block without losing this useCallback.
    const failureText = unconfirmedSavePhrase(language);
    const markFailed = () => updateMessage(userId, originalMessage.id, { status: 'failed' }).catch(() => {});
    try {
      const enrichedCtx = buildEnrichedCtx();
      if (!enrichedCtx) return;
      // Persisted before the write, not awaited: offline the local snapshot
      // shows «saving» at once, and after a reload the stored category lets
      // the chat finish or check exactly this save.
      void updateMessage(userId, originalMessage.id, {
        status: 'saving',
        saveAttempt: { categoryId: chip.id, startedAt: new Date().toISOString() },
      }).catch(() => {});
      const parsed: ParseResult = {
        amount: context.amount,
        currency: context.currency,
        categoryId: chip.id,
        confidence: 'high',
        confirmed: true,
        storeId: context.storeId,
        storeName: context.storeName,
        storeGroup: context.storeGroup,
        date: context.parsedDate,
        dateLabel: context.parsedDateLabel,
        note: context.parsedNote,
      };
      const reply = await respondToUserMessage(originalMessage, parsed, enrichedCtx);
      if (reply.saveFailed) await markFailed();
      if (reply.alreadyDeleted) {
        await updateMessage(userId, originalMessage.id, { status: 'undone' });
        dispatch(removeMessage(context.botMsgId));
        if (context.botMsgId) await deleteMessage(userId, context.botMsgId).catch(() => {});
      }
      if (reply.expense) {
        // Recorded as soon as the money is booked, before the chat writes, and
        // under the category the entry REALLY has (a retry returns the first one)
        const savedCategoryId = reply.expense.categoryId;
        dispatch(prependExpense(reply.expense));
        dispatch(recordExpense({
          merchant: context.storeName,
          categoryId: savedCategoryId,
          folderId: appStore.getState().categories.expense.find((category) => category.id === savedCategoryId)?.folderId ?? undefined,
          date: context.parsedDate ?? toLocalDateKey(new Date()),
        }));
        // An explicit choice teaches the message's word («Later» files, it does not choose)
        const keyword = originalMessage.parsed?.merchantOnly ? null : extractLearnableKeyword(originalMessage.text);
        if (keyword && savedCategoryId !== 'unsorted') void learnKeyword(userId, keyword, savedCategoryId).catch(() => {});
      }
      for (const botMsg of reply.messages) await addMessage(botMsg);
      if (reply.expense) {
        if (context.botMsgId) {
          dispatch(removeMessage(context.botMsgId));
          await deleteMessage(userId, context.botMsgId).catch(() => {});
        }
        setExpenseCategorySheet(null);
        noteSaved(originalMessage);
      } else if (!reply.saveFailed && !reply.alreadyDeleted) {
        // Refused without saving, e.g. the category was archived meanwhile: ask again
        void updateMessage(userId, originalMessage.id, { status: 'clarifying' }).catch(() => {});
      }
    } catch (err) {
      // A rejected write used to fall straight through `finally`: the typing
      // dots cleared and nothing else happened — the message sat «pending»
      // with no reply and no error, and retyping it could duplicate an expense
      // that had in fact been saved. `failureText` is read before the try: the
      // React Compiler cannot compile a selector read inside a catch block.
      console.error('chat send failed', err);
      void markFailed();
      void addMessage({ userId, senderId: 'bot', kind: 'bot', status: 'saved', text: failureText });
    } finally {
      dispatch(setTyping(false));
      sendingRef.current = false;
    }
  }, [userId, messages, buildEnrichedCtx, dispatch, appStore, language, noteSaved]);

  const handleDeferExpense = useCallback(async (context: ExpenseClarifyContext) => {
    if (!userId || sendingRef.current) return;
    let category = appStore.getState().categories.expense.find((item) => item.id === 'unsorted' && !item.archived);
    if (!category) {
      // The question is locked from the first tap: × meanwhile must not cross the save
      sendingRef.current = true;
      dispatch(setTyping(true));
      const errorText = t('common.error');
      try {
        category = await withLimit(addCategoryWithId(userId, 'unsorted', {
          name: 'Unsorted',
          icon: 'box',
          color: '#475569',
          isPrivate: false,
          order: 999,
          type: 'expense',
        }), 8_000);
      } catch (err) {
        console.error('chat defer failed', err);
        if (appStore.getState().auth.user?.id === userId) window.alert(errorText);
        return;
      } finally {
        if (appStore.getState().auth.user?.id === userId) dispatch(setTyping(false));
        sendingRef.current = false;
      }
      if (appStore.getState().auth.user?.id !== userId) return;
      dispatch(addCategoryAction(category));
    }
    await handleExpenseClarifyChip(context, {
      id: category.id,
      name: category.name,
      icon: category.icon,
      color: category.color,
    });
  }, [userId, appStore, dispatch, handleExpenseClarifyChip, t]);

  // ── Unfinished messages ──────────────────────────────────────────────────
  // A clarify card survives a failed save; once a save committed it may be
  // gone already — the parse stored on the user message is enough then.
  const clarifyContextFor = useCallback((userMsg: SerializableChatMessage): ExpenseClarifyContext | null => {
    const card = messages.find((m) => m.card?.kind === 'clarify'
      && (m.card.data as { userMsgId?: string }).userMsgId === userMsg.id);
    const d = card?.card?.data as Record<string, unknown> | undefined;
    if (card && d && !d.isIncome) {
      return {
        botMsgId: card.id,
        userMsgId: userMsg.id,
        amount: d.amount as number,
        currency: d.currencyCode as Currency | undefined,
        storeId: d.storeId as string | undefined,
        storeName: d.storeName as string | undefined,
        storeGroup: d.storeGroup as string | undefined,
        parsedDate: d.parsedDate as string | undefined,
        parsedDateLabel: d.parsedDateLabel as string | undefined,
        parsedNote: d.parsedNote as string | undefined,
      };
    }
    const p = userMsg.parsed;
    if (!p || !(p.amount > 0) || p.isIncome) return null;
    return {
      botMsgId: '', userMsgId: userMsg.id, amount: p.amount, currency: p.currency,
      storeId: p.storeId, storeName: p.storeName, storeGroup: p.storeGroup,
      parsedDate: p.date, parsedDateLabel: p.dateLabel, parsedNote: p.note,
    };
  }, [messages]);

  /** Repeats the stored save exactly; the operation receipt rules out a second entry. */
  const retrySave = useCallback(async (userMsg: SerializableChatMessage) => {
    if (!userId || !userMsg.saveAttempt) return;
    if (userMsg.parsed?.isIncome || userMsg.text.trimStart().startsWith('+')) {
      const card = messages.find((m) => m.card?.kind === 'clarify'
        && (m.card.data as { userMsgId?: string }).userMsgId === userMsg.id);
      const d = card?.card?.data as Record<string, unknown> | undefined;
      const category = appStore.getState().categories.income.find((c) => c.id === userMsg.saveAttempt!.categoryId && !c.archived);
      if (!card || !d || !category) {
        await updateMessage(userId, userMsg.id, { status: 'clarifying' }).catch(() => {});
        return;
      }
      await handleIncomeClarifyChip({
        botMsgId: card.id, userMsgId: userMsg.id, amount: d.amount as number,
        parsedDate: d.parsedDate as string | undefined,
        parsedDateLabel: d.parsedDateLabel as string | undefined,
        parsedNote: d.parsedNote as string | undefined,
      }, { id: category.id, name: category.name, icon: category.icon, color: category.color });
      return;
    }
    const context = clarifyContextFor(userMsg);
    const category = appStore.getState().categories.expense.find((c) => c.id === userMsg.saveAttempt!.categoryId && !c.archived);
    if (!context || !category) {
      // The chosen category is gone: back to choosing, through the card if it survived
      await updateMessage(userId, userMsg.id, { status: 'clarifying' }).catch(() => {});
      return;
    }
    await handleExpenseClarifyChip(context, { id: category.id, name: category.name, icon: category.icon, color: category.color });
  }, [userId, messages, clarifyContextFor, appStore, handleExpenseClarifyChip, handleIncomeClarifyChip]);

  /** Runs a message that never got a reply through the normal flow again. */
  const retryParse = useCallback(async (userMsg: SerializableChatMessage, queue?: { patient: boolean }) => {
    if (!userId || sendingRef.current) return;
    sendingRef.current = true;
    dispatch(setTyping(true));
    setReadingQueue(!!queue);
    try {
      if (!queue) await updateMessage(userId, userMsg.id, { status: 'pending' });
      const again: SerializableChatMessage = { ...userMsg, status: 'pending' };
      // A purchase from a list was read already, and its short text has lost the date
      if (userMsg.derivedFrom && userMsg.parsed) await replyToParsed(userId, again, userMsg.parsed);
      // The day it was written, so «yesterday» still means that day
      else await starterFlow(queue?.patient).continueMessage(userId, again, userMsg.writtenOn ?? toLocalDateKey(userMsg.createdAt));
    } catch (err) {
      if (err instanceof ChatSessionChangedError || appStore.getState().auth.user?.id !== userId) return;
      console.error('chat retry failed', err);
      void addMessage({ userId, senderId: 'bot', kind: 'bot', status: 'saved', text: failureText });
    } finally {
      if (appStore.getState().auth.user?.id === userId) dispatch(setTyping(false));
      sendingRef.current = false;
      setReadingQueue(false);
    }
  }, [userId, dispatch, starterFlow, replyToParsed, appStore, failureText]);

  // Abandonment is a matter of time, so the chat needs a clock it can render
  // from — reading Date.now() during render would be impure.
  const clock = useClock();

  // A clarify card whose message is already booked (or undone). The card is
  // deleted right after a save, but that delete can be lost — a reload before
  // Firestore acknowledges it drops the pending write — and the card would come
  // back looking unsaved. Hidden at once, cleaned up in the background.
  const settledClarifyIds = useMemo(() => {
    const settled = new Set(messages.filter((m) => m.kind === 'user' && (m.status === 'saved' || m.status === 'undone')).map((m) => m.id));
    return new Set(messages
      .filter((m) => (m.card?.kind === 'clarify' || m.card?.kind === 'receipt')
        && settled.has((m.card.data as { userMsgId?: string }).userMsgId ?? ''))
      .map((m) => m.id));
  }, [messages]);
  const cleanedCardsRef = useRef(new Set<string>());
  useEffect(() => {
    if (!userId) return;
    for (const id of settledClarifyIds) {
      if (cleanedCardsRef.current.has(id)) continue;
      cleanedCardsRef.current.add(id);
      deleteMessage(userId, id).catch(() => { cleanedCardsRef.current.delete(id); });
    }
  }, [userId, settledClarifyIds]);

  // A save that was in flight when the app went away: the receipt says
  // whether it committed. Committed → finish it (the retry returns the saved
  // entry and writes its card); not committed → offer the retry.
  const checkedSavesRef = useRef(new Set<string>());
  useEffect(() => {
    if (!userId || typing || sendingRef.current) return;
    for (const msg of messages) {
      if (checkedSavesRef.current.has(msg.id) || chatRecoveryAction(msg, clock, false, true) !== 'check_save') continue;
      checkedSavesRef.current.add(msg.id);
      isChatOperationCommitted(userId, msg.id)
        .then((committed) => committed
          ? retrySave(msg)
          : updateMessage(userId, msg.id, { status: 'failed' }))
        .catch(() => { checkedSavesRef.current.delete(msg.id); });
    }
  }, [userId, typing, messages, clock, retrySave]);

  // Messages written without a connection: read one after another once there is
  // one. `online` proves little, so a failed try is repeated, but not at once.
  const offline = useAppSelector((s) => s.ui.isOffline);
  const waiting = useMemo(() => waitingMessages(messages, clock), [messages, clock]);
  useEffect(() => { queuePausedUntilRef.current = 0; readTriesRef.current.clear(); }, [offline]);
  useEffect(() => {
    if (offline || typing || !categoriesReady || sendingRef.current) return;
    const next = waiting[0];
    if (!userId || !next || claimingRef.current || Date.now() < queuePausedUntilRef.current) return;
    claimingRef.current = true;
    // Claimed first, so that no other device reads it too, and without locking the input line meanwhile
    void claimWaitingMessage(userId, next.id).catch(() => false).then(async (claimed) => {
      claimingRef.current = false;
      if (appStore.getState().auth.user?.id !== userId) return;
      if (!claimed) { queuePausedUntilRef.current = Date.now() + 10_000; return; }
      // Taken back with × while it was being claimed
      if (droppedRef.current.has(next.id)) await updateMessage(userId, next.id, { status: 'undone' }).catch(() => {});
      // Something else was started meanwhile: back to the queue
      else if (sendingRef.current) await updateMessage(userId, next.id, { status: 'waiting' }).catch(() => {});
      else {
        const tries = (readTriesRef.current.get(next.id) ?? 0) + 1;
        readTriesRef.current.set(next.id, tries);
        // After a few quiet tries the user is told what is wrong, like with any other message
        await retryParse(next, { patient: tries <= 5 });
      }
    });
    // `clock` brings it back after a pause
  }, [userId, appStore, clock, offline, typing, categoriesReady, waiting, retryParse]);

  const dropWaiting = useCallback((id: string) => {
    if (!userId || sendingRef.current) return;
    droppedRef.current.add(id);
    void updateMessage(userId, id, { status: 'undone' }).catch(() => {});
  }, [userId]);

  const handleOpenExpenseSplit = useCallback((context: ExpenseClarifyContext) => {
    if (!userId) return;
    // The card stays until the form saves, which settles it: leaving the form
    // must bring the question back, not lose the purchase
    const params = new URLSearchParams({
      fromChat: 'true',
      mode: 'split',
      keep: '1',
      amount: String(context.amount),
      userMsgId: context.userMsgId,
    });
    if (context.storeId) params.set('storeId', context.storeId);
    if (context.storeName) params.set('storeName', context.storeName);
    if (context.storeGroup) params.set('storeGroup', context.storeGroup);
    if (context.parsedDate) params.set('date', context.parsedDate);
    if (context.currency) params.set('currency', context.currency);
    router.push(`/expenses/new?${params.toString()}`);
  }, [userId, router]);

  const handleUndo = useCallback(async (
    botMsgId: string,
    userMsgId: string,
    expenseId: string,
  ) => {
    if (!userId) return;
    const errorText = t('chat.undoFailed');
    const offlineText = t('common.needsConnection');
    try {
      const recurring = await undoSavedExpense({
        userId, expenseId,
        loaded: appStore.getState().expenses.list.find((e) => e.id === expenseId),
        messageIds: [botMsgId, userMsgId],
      });
      if (appStore.getState().auth.user?.id !== userId) return;
      dispatch(removeExpense(expenseId));
      dispatch(removeMessage(botMsgId));
      dispatch(removeMessage(userMsgId));
      if (recurring) dispatch(updateRecurringItem(recurring));
    } catch (err) {
      console.error('chat undo failed', err);
      window.alert(isConnectionError(err) ? offlineText : errorText);
    }
  }, [userId, appStore, dispatch, t]);

  const groups = groupByDay(cardsUnderTheirItems(messages));
  // Cards written before edits were carried into the chat still hold the old
  // amount; where the entry itself is loaded, its money is the truth.
  const loadedEntries = useMemo(
    () => new Map([...allExpenses, ...allIncomes].map((entry) => [entry.id, entry])),
    [allExpenses, allIncomes],
  );
  const answeredIds = useMemo(() => answeredMessageIds(messages), [messages]);

  // ── The phone's Home ─────────────────────────────────────────────────────
  const questions = useMemo(() => openQuestions(messages, clock), [messages, clock]);
  const days = useMemo(
    () => recentDays(allExpenses, [...allIncomes, ...previousIncomes.filter((p) => !allIncomes.some((i) => i.id === p.id))], new Date(clock)),
    [allExpenses, allIncomes, previousIncomes, clock],
  );
  const [sheetChoice, setSheetChoice] = useState<{ id: string; open: boolean } | null>(null);
  const [prefill, setPrefill] = useState<{ key: number; text: string } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  // What was there when the screen opened is history: its texts are no news,
  // and its receipt waits behind a button instead of covering the screen
  const [knownIds, setKnownIds] = useState<ReadonlySet<string> | null>(null);
  const chatReady = useAppSelector((s) => s.chat.status === 'ready');
  if (chatReady && knownIds === null) setKnownIds(new Set(messages.map((m) => m.id)));

  const undoTargets = useMemo(() => messages.filter((m) => m.card?.kind === 'saved'
    && savedBatch?.ids.includes((m.card.data as { userMsgId?: string }).userMsgId ?? '')), [messages, savedBatch]);

  const handleUndoBatch = useCallback(async () => {
    if (!userId || sendingRef.current) return;
    sendingRef.current = true;
    // The line is off meanwhile: what is sent now would be dropped
    dispatch(setTyping(true));
    const errorText = t('chat.undoFailed');
    const offlineText = t('common.needsConnection');
    setSavedBatch(null);
    // Undoing uncovers older replies; they are no news
    setKnownIds(new Set(messages.map((m) => m.id)));
    try {
      for (const message of undoTargets) {
        const { userMsgId, expenseId, incomeId } = message.card!.data as Record<string, string | undefined>;
        if (expenseId) {
          const recurring = await undoSavedExpense({
            userId, expenseId, loaded: appStore.getState().expenses.list.find((e) => e.id === expenseId),
            messageIds: [message.id, ...(userMsgId ? [userMsgId] : [])],
          });
          if (appStore.getState().auth.user?.id !== userId) return;
          dispatch(removeExpense(expenseId));
          if (recurring) dispatch(updateRecurringItem(recurring));
        } else if (incomeId) {
          const income = appStore.getState().income.list.find((i) => i.id === incomeId) ?? await fetchIncomeById(userId, incomeId);
          if (income) await removeIncomeEntry(userId, income);
          if (appStore.getState().auth.user?.id !== userId) return;
          dispatch(removeIncome(incomeId));
          if (userMsgId) await deleteMessage(userId, userMsgId).catch(() => {});
        }
        dispatch(removeMessage(message.id));
        if (userMsgId) dispatch(removeMessage(userMsgId));
      }
    } catch (err) {
      console.error('home undo failed', err);
      window.alert(isConnectionError(err) ? offlineText : errorText);
    } finally {
      if (appStore.getState().auth.user?.id === userId) dispatch(setTyping(false));
      sendingRef.current = false;
    }
  }, [userId, undoTargets, messages, appStore, dispatch, t]);

  const handleDismiss = useCallback((question: HomeQuestion) => {
    // The reply it was answered with must not come back as a notice
    setKnownIds(new Set(messages.map((m) => m.id)));
    return discard({ userMsgId: question.userMsg?.id, cardMsgId: 'card' in question ? question.id : undefined });
  }, [discard, messages]);

  /** Written again, it is settled for good: a later «Undo» must not uncover the first try. */
  const replaceRefused = useCallback(() => {
    if (!userId || typing || !categoriesReady) return;
    for (const question of questions) {
      if (question.kind === 'refused' && question.reply) void updateMessage(userId, question.id, { status: 'undone' }).catch(() => {});
    }
  }, [userId, typing, categoriesReady, questions]);

  /** Commands were answered with chat cards; on the phone they lead to the screen that has the numbers. */
  const handleHomeSend = useCallback((text: string) => {
    if (isSlashCommand(text)) {
      const command = text.trim().toLowerCase();
      if (['/баланс', '/balance'].includes(command)) router.push('/budget');
      else if (['/неделя', '/week'].includes(command)) router.push('/analytics');
      else setHelpOpen(true);
      return;
    }
    setSavedBatch(null);
    replaceRefused();
    void handleSend(text);
  }, [handleSend, router, replaceRefused]);

  const handleHomePhoto = useCallback((file: File) => {
    setSavedBatch(null);
    replaceRefused();
    void handlePhoto(file);
  }, [handlePhoto, replaceRefused]);

  if (!userId) return null;

  function questionParts(notice?: string) {
    const question = questions[0];
    if (!question) return { card: null, sheet: null };
    const common = { more: questions.length - 1, busy: typing, onDismiss: () => { void handleDismiss(question); } };
    const reopen = () => setSheetChoice({ id: question.id, open: true });
    const closeSheet = () => setSheetChoice({ id: question.id, open: false });
    const sheetOpen = sheetChoice?.id === question.id ? sheetChoice.open : !!knownIds && !knownIds.has(question.id);

    if (question.kind === 'refused') {
      const { userMsg, reply } = question;
      return { sheet: null, card: (
        <QuestionCard key={question.id} {...common} title={userMsg.text} hint={reply ? plainText(reply.text) : t('home.photoNotRead')}
          // A photo is not kept, so there is nothing to correct
          primary={userMsg.receipt ? undefined : {
            label: t('home.fixText'), onClick: () => setPrefill((prev) => ({ key: (prev?.key ?? 0) + 1, text: userMsg.text })),
          }} />
      ) };
    }
    if (question.kind === 'retry') {
      const { userMsg, action } = question;
      return { sheet: null, card: (
        <QuestionCard key={question.id} {...common} failed title={userMsg.text}
          hint={t(action === 'retry_save' ? 'chat.recovery.unconfirmed' : 'chat.recovery.unprocessed')}
          primary={{ label: t('chat.recovery.retry'), onClick: () => { void (action === 'retry_save' ? retrySave(userMsg) : retryParse(userMsg)); } }} />
      ) };
    }
    if (question.kind === 'receipt') {
      const { receipt, card } = question;
      return {
        card: <QuestionCard key={question.id} {...common} hint={t('home.receiptCheck')}
          title={receipt.merchant ?? t('chat.receipt.title')} amount={formatAmount(receipt.total, receipt.currency)}
          primary={{ label: t('home.openReceipt'), onClick: reopen }} />,
        sheet: (
          <BottomSheet label={t('chat.receipt.title')} open={sheetOpen} onClose={closeSheet} notice={notice}>
            <ReceiptCard key={question.id} data={receipt} categories={receiptCategories} folders={expenseFolders} busy={typing}
              onSave={(groups) => handleReceiptSave(card.id, receipt, groups)}
              onEdit={(groups) => handleReceiptEdit(receipt, groups)}
              onCancel={() => { void handleReceiptCancel(card.id, receipt); }} />
          </BottomSheet>
        ),
      };
    }
    if (question.kind === 'starter') {
      const { starter, card } = question;
      return {
        card: <QuestionCard key={question.id} {...common} title={starter.pendingText} hint={t('home.starterHint')}
          primary={{ label: t('home.openStarter'), onClick: reopen }} />,
        sheet: (
          <BottomSheet label={t('chat.starter.title')} open={sheetOpen} onClose={closeSheet} notice={notice}>
            <StarterCategoriesCard key={question.id} pendingText={starter.pendingText}
              hasCategories={!needsStarter && !starter.fromServer} busy={typing}
              onActivate={(ids) => starterFlow().activate(card.id, starter, ids)}
              onContinue={() => starterFlow().continueWithExisting(card.id, starter)}
              onCustom={() => {
                closeSheet();
                setStarterEditor({ botMsgId: card.id, card: starter });
                setClarifyCatEditor({ type: 'expense', folderId: null });
              }} />
          </BottomSheet>
        ),
      };
    }

    const d = question.card.card!.data as Record<string, unknown>;
    // A category archived since the card was written cannot take the expense
    const active = new Set((d.isIncome ? allIncomeCats : allExpenseCats).filter((c) => !c.archived).map((c) => c.id));
    const chips = ((d.chips as { id: string; name: string; icon: string; color: string }[] | undefined) ?? []).filter((chip) => active.has(chip.id));
    const dated = {
      parsedDate: d.parsedDate as string | undefined,
      parsedDateLabel: d.parsedDateLabel as string | undefined,
      parsedNote: d.parsedNote as string | undefined,
    };
    const todayKey = toLocalDateKey(new Date(clock));
    const day = dated.parsedDate && dated.parsedDate !== todayKey ? dayLabel(dated.parsedDate) : null;
    // Another day must be seen before the category is tapped
    const hintOf = (...parts: (string | undefined | false)[]) => [day && `${day}.`, ...parts].filter(Boolean).join(' ');
    if (d.isIncome) {
      const context: IncomeClarifyContext = { botMsgId: question.id, userMsgId: d.userMsgId as string | undefined, amount: d.amount as number, ...dated };
      return { sheet: null, card: (
        <QuestionCard key={question.id} {...common} chips={chips} hint={hintOf(t('home.whereIncome'))}
          title={dated.parsedNote || t('quickadd.tabIncome')} amount={`+${formatAmount(context.amount, currency)}`}
          onChip={(chip) => { void handleIncomeClarifyChip(context, chip); }}
          onCategories={() => setIncomeCategorySheet(context)} />
      ) };
    }
    const context: ExpenseClarifyContext = {
      botMsgId: question.id, userMsgId: d.userMsgId as string, amount: d.amount as number,
      currency: d.currencyCode as Currency | undefined,
      storeId: d.storeId as string | undefined, storeName: d.storeName as string | undefined, storeGroup: d.storeGroup as string | undefined,
      ...dated,
    };
    const word = d.rememberWord as string | undefined;
    return { sheet: null, card: (
      <QuestionCard key={question.id} {...common} chips={chips} splitFirst={Boolean(d.suggestSplit)}
        title={context.storeName || dated.parsedNote || t('home.expense')} amount={formatAmount(context.amount, context.currency ?? currency)}
        hint={d.suggestSplit ? hintOf(t('home.usuallySplit')) : hintOf(t('home.whereExpense'), word && t('chat.clarify.rememberWord', { word }))}
        onChip={(chip) => { void handleExpenseClarifyChip(context, chip); }}
        onCategories={() => setExpenseCategorySheet(context)}
        onSplit={() => handleOpenExpenseSplit(context)}
        onLater={() => { void handleDeferExpense(context); }} />
    ) };
  }

  function homeScreen() {
    const lastUser = messages.findLast((m) => m.kind === 'user');
    // A question that says the same thing makes the notice a repetition
    const latest = latestNotice(messages, knownIds);
    const spoken = questions.some((q) => (q.kind === 'refused' && q.reply?.id === latest?.id)
      || (q.kind === 'retry' && q.action === 'retry_save' && q.id === lastUser?.id));
    const notice = spoken ? null : latest;
    const { card, sheet } = questionParts(notice?.text);
    const failed = (loadFailed && !monthKnown) || incomeFailed;
    // An older question steps aside while the new message is being read
    const reading = typing && lastUser?.status === 'pending';
    const saved = undoTargets.map((m) => m.card!.data as Record<string, unknown>);
    const describeSaved = (d: Record<string, unknown>) => {
      const title = t.cat(d.title as string);
      const category = d.catName ? t.cat(d.catName as string) : null;
      return [`${d.isIncome ? '+' : ''}${d.currency as string}\u202F${(d.amount as number).toLocaleString('en-US')}`, title, category !== title && category, d.hint].filter(Boolean).join(' · ');
    };
    return (
      <>
        <HomeScreen
          summary={<BudgetSummary mode={budgetMode} spent={displayTotal > 0 ? displaySpent : monthSpent} total={displayTotal}
            perDay={budgetMode === 'daily' ? undefined : dailyBudget} currency={currency} now={new Date(clock)}
            compact={!!card} loading={!monthKnown || (budgetMode === 'auto' && !incomeReady)} />}
          days={days} now={new Date(clock)} loaded={monthKnown && incomeReady}
          loadFailed={failed}
          onReload={() => { setReload((n) => n + 1); if (incomeFailed) dispatch(setIncomeStatus('idle')); }}
          question={reading ? null : card}
          progress={typing ? (reading ? t('home.reading', { text: lastUser!.text }) : t('home.working')) : null}
          waiting={waiting} onDropWaiting={dropWaiting}
          notice={notice}
          prefill={prefill}
          undo={savedBatch && saved.length > 0 ? {
            key: savedBatch.key,
            text: saved.length === 1 ? t('home.savedOne', { what: describeSaved(saved[0]) }) : t('home.savedMany', { n: saved.length }),
            onClose: () => setSavedBatch(null),
          } : null}
          onUndo={handleUndoBatch}
          disabled={typing || !categoriesReady} keepTyping={readingQueue && categoriesReady}
          onSend={handleHomeSend}
          onPhoto={handleHomePhoto}
          onPlus={() => router.push('/expenses/new')}
        />
        {sheet}
        {helpOpen && <HelpSheet onClose={() => setHelpOpen(false)} />}
      </>
    );
  }

  return (
    <>
    {!isDesktop ? homeScreen() : <ChatScreen onSend={handleSend} onPhoto={handlePhoto} onPlus={() => router.push('/expenses/new')} disabled={typing || !categoriesReady} keepTyping={readingQueue && categoriesReady}>
      {/* Pinned today hero */}
      <PinnedToday
        spent={displaySpent}
        total={displayTotal}
        currency={currency}
        dayLabel={displayLabel}
        budgetMode={budgetMode}
        dailyHint={budgetMode === 'daily' ? undefined : dailyBudget}
        onSettings={() => router.push('/budget')}
      />

      {/* Empty chat — a first-run user needs to know what to type here */}
      {groups.length === 0 && !typing && (
        <div className="flex flex-col items-center gap-3 px-8 py-14 text-center">
          <p className="text-4xl">💬</p>
          <p className="text-[15px] font-bold">{t('chat.emptyTitle')}</p>
          <p className="text-sm text-muted-foreground">{t('chat.emptyHint')}</p>
          <button
            type="button"
            onClick={() => handleSend(t('chat.emptyExample'))}
            disabled={!categoriesReady}
            className="mt-1 min-h-11 rounded-xl bg-primary/10 px-4 text-sm font-bold text-primary hover:bg-primary/15 transition-colors"
          >
            {t('chat.emptyExample')}
          </button>
        </div>
      )}

      {/* Message groups */}
      {groups.map(({ day, items }) => (
        <div key={day}>
          <DateChip label={dayLabel(day + 'T00:00:00')} />
          {items.map((msg, idx) => {
            const nextSameSender = idx < items.length - 1 && items[idx + 1]?.kind === msg.kind;
            const tail = !nextSameSender;
            const time = msgTime(msg.createdAt);

            if (msg.kind === 'user') {
              const recovery = chatRecoveryAction(msg, clock, typing, answeredIds.has(msg.id));
              const canRetry = recovery === 'retry_save' || recovery === 'retry_parse';
              return (
                <div key={msg.id}>
                  <UserBubble
                    text={msg.text}
                    time={time}
                    derived={!!msg.derivedFrom}
                    status={recovery === 'retry_parse' ? 'failed' : msg.status as UserBubbleStatus}
                    tail={tail}
                  />
                  {msg.status === 'waiting' && (
                    <p role="status" className="px-4 pb-1 text-right text-[12px] text-muted-foreground">{t('home.waitingTitle')}</p>
                  )}
                  {canRetry && (
                    <div className="flex items-center justify-end gap-2 px-4 pb-1 text-[12px]" role="status">
                      <span className="text-muted-foreground">
                        {t(recovery === 'retry_save' ? 'chat.recovery.unconfirmed' : 'chat.recovery.unprocessed')}
                      </span>
                      <button
                        type="button"
                        onClick={() => { void (recovery === 'retry_save' ? retrySave(msg) : retryParse(msg)); }}
                        className="min-h-11 rounded-lg px-2 font-bold text-primary active:opacity-60"
                      >
                        {t('chat.recovery.retry')}
                      </button>
                    </div>
                  )}
                </div>
              );
            }

            if (msg.card?.kind === 'morning' || msg.card?.kind === 'weekly') {
              return null;
            }

            if (msg.card?.kind === 'envelopes') {
              return (
                <BotCardBubble key={msg.id} tail={tail}>
                  <EnvelopesCard data={msg.card.data as EnvelopesCardData} />
                </BotCardBubble>
              );
            }

            if (msg.card?.kind === 'saved') {
              const d = msg.card.data as Record<string, unknown>;
              const groupName = d.groupName as string | null | undefined;
              const catName = d.catName as string | null | undefined;
              const translatedTitle = groupName && catName && catName !== groupName
                ? `${t.cat(groupName)} · ${t.cat(catName)}`
                : groupName ? t.cat(groupName) : catName ? t.cat(catName) : (d.title as string);
              const savedExpenseId = d.expenseId as string | undefined;
              const savedUserMsgId = d.userMsgId as string | undefined;
              const savedIncomeId = d.incomeId as string | undefined;
              const entry = loadedEntries.get(savedExpenseId ?? savedIncomeId ?? '');
              const entryPath = savedExpenseId ? `/expenses/${savedExpenseId}` : savedIncomeId ? `/income/${savedIncomeId}` : null;
              const amount = entry?.amount ?? (d.amount as number);
              const cardCurrency = entry ? getCurrencySymbol(entry.currency) : (d.currency as string);
              const undoHandler = savedExpenseId && savedUserMsgId
                ? () => handleUndo(msg.id, savedUserMsgId, savedExpenseId)
                : undefined;
              return (
                <div key={msg.id}>
                  <BotCardBubble tail={tail}>
                    <SavedCard
                      icon={d.icon as string}
                      color={d.color as string}
                      title={translatedTitle}
                      hint={[d.hint, entry?.pending && t(entry.pending === 'waiting' ? 'outbox.waiting' : 'outbox.notSent')].filter(Boolean).join(' · ') || undefined}
                      amount={amount}
                      currency={cardCurrency}
                      isIncome={(d.isIncome as boolean | undefined) ?? false}
                      edited={d.edited === true || amount !== d.amount}
                      onOpen={entryPath ? () => router.push(entryPath) : undefined}
                    />
                  </BotCardBubble>
                  {undoHandler && (
                    <div className="flex" style={{ paddingLeft: 42, marginTop: 4, marginBottom: 2 }}>
                      <button
                        onClick={undoHandler}
                        className="text-[11.5px] font-bold active:opacity-50 transition-opacity"
                        style={{
                          color: '#9CA3AF',
                          background: 'none',
                          border: 'none',
                          borderBottom: '1.5px dashed #9CA3AF77',
                          cursor: 'pointer',
                          paddingBottom: 1,
                        }}
                      >
                        {t('chat.clarify.undo')}
                      </button>
                    </div>
                  )}
                </div>
              );
            }

            const starterCard = msg.card?.kind === 'starter' ? readStarterCard(msg.card.data) : null;
            if (starterCard) {
              return (
                <BotCardBubble key={msg.id} tail={tail}>
                  <StarterCategoriesCard
                    pendingText={starterCard.pendingText}
                    resolvedCount={starterCard.resolved?.count}
                    hasCategories={!needsStarter && !starterCard.fromServer}
                    busy={typing}
                    onActivate={(ids) => starterFlow().activate(msg.id, starterCard, ids)}
                    onContinue={() => starterFlow().continueWithExisting(msg.id, starterCard)}
                    onCustom={() => {
                      setStarterEditor({ botMsgId: msg.id, card: starterCard });
                      setClarifyCatEditor({ type: 'expense', folderId: null });
                    }}
                  />
                </BotCardBubble>
              );
            }

            if (msg.card?.kind === 'receipt') {
              const receipt = readReceiptCard(msg.card.data);
              if (!receipt || settledClarifyIds.has(msg.id)) return null;
              return (
                <BotCardBubble key={msg.id} tail={tail}>
                  <ReceiptCard
                    data={receipt}
                    categories={receiptCategories}
                    folders={expenseFolders}
                    busy={typing}
                    onSave={(groups) => handleReceiptSave(msg.id, receipt, groups)}
                    onEdit={(groups) => handleReceiptEdit(receipt, groups)}
                    onCancel={() => { void handleReceiptCancel(msg.id, receipt); }}
                  />
                </BotCardBubble>
              );
            }

            if (msg.card?.kind === 'clarify') {
              if (settledClarifyIds.has(msg.id)) return null;
              const d = msg.card.data as Record<string, unknown>;
              const cardIsIncome = !!(d.isIncome as boolean | undefined);
              if (!cardIsIncome) {
                const context: ExpenseClarifyContext = {
                  botMsgId: msg.id,
                  userMsgId: d.userMsgId as string,
                  amount: d.amount as number,
                  currency: d.currencyCode as Currency | undefined,
                  storeId: d.storeId as string | undefined,
                  storeName: d.storeName as string | undefined,
                  storeGroup: d.storeGroup as string | undefined,
                  parsedDate: d.parsedDate as string | undefined,
                  parsedDateLabel: d.parsedDateLabel as string | undefined,
                  parsedNote: d.parsedNote as string | undefined,
                };
                return (
                  <BotCardBubble key={msg.id} tail={tail}>
                    <ClarifyCard
                      amount={context.amount}
                      currency={(d.currency as string | undefined) ?? getCurrencySymbol(currency)}
                      dateLabel={context.parsedDate ? format(parseISO(context.parsedDate), 'd MMM yyyy', { locale: dateFnsLocale }) : undefined}
                      chips={d.chips as { id: string; name: string; icon: string; color: string }[]}
                      unknownNote={context.parsedNote}
                      storeName={context.storeName}
                      isRepeat={Boolean(d.isRepeat)}
                      rememberWord={d.rememberWord as string | undefined}
                      busy={typing}
                      suggestSplit={Boolean(d.suggestSplit)}
                      categories={allExpenseCats}
                      onSelectChip={(chip) => handleExpenseClarifyChip(context, chip)}
                      onAllCategories={() => setExpenseCategorySheet(context)}
                      onSplit={() => handleOpenExpenseSplit(context)}
                      onDefer={() => handleDeferExpense(context)}
                    />
                  </BotCardBubble>
                );
              }
              const incomeContext: IncomeClarifyContext = {
                botMsgId: msg.id,
                userMsgId: d.userMsgId as string | undefined,
                amount: d.amount as number,
                parsedDate: d.parsedDate as string | undefined,
                parsedDateLabel: d.parsedDateLabel as string | undefined,
                parsedNote: d.parsedNote as string | undefined,
              };
              return (
                <BotCardBubble key={msg.id} tail={tail}>
                  <ClarifyCard
                    amount={d.amount as number}
                    currency={(d.currency as string | undefined) ?? '₪'}
                    chips={d.chips as { id: string; name: string; icon: string; color: string }[]}
                    unknownNote={d.parsedNote as string | undefined}
                    categories={allIncomeCats}
                    busy={typing}
                    onSelectChip={(chip) => handleIncomeClarifyChip(incomeContext, chip)}
                    onAllCategories={() => setIncomeCategorySheet(incomeContext)}
                  />
                </BotCardBubble>
              );
            }

            return (
              <BotBubble key={msg.id} text={msg.text} time={time} tail={tail} />
            );
          })}
        </div>
      ))}

      {/* Typing indicator */}
      {typing && <Typing />}
    </ChatScreen>}

    {/* Income categories — the canonical folder-first picker, same as entry forms */}
    <CategoryFolderPickerSheet
      open={!!incomeCategorySheet && !clarifyCatEditor && !clarifyFolderEditor}
      onClose={() => setIncomeCategorySheet(null)}
      title={t('categories.selectCategory')}
      mode="single"
      folders={incomeFolders}
      categories={allIncomeCats.filter((category) => !category.archived)}
      onSelectCategory={(category) => {
        if (!incomeCategorySheet) return;
        handleIncomeClarifyChip(incomeCategorySheet,
          { id: category.id, name: category.name, icon: category.icon, color: category.color });
        setIncomeCategorySheet(null);
      }}
      onCreateCategory={(folderId) => setClarifyCatEditor({ type: 'income', folderId })}
      onCreateFolder={() => setClarifyFolderEditor('income')}
    />

    <CategoryFolderPickerSheet
      open={!!expenseCategorySheet && !clarifyCatEditor && !clarifyFolderEditor}
      onClose={() => setExpenseCategorySheet(null)}
      title={t('categories.selectCategory')}
      mode="single"
      merchantLabel={expenseCategorySheet?.storeName}
      folders={expenseFolders}
      categories={allExpenseCats}
      onSelectCategory={(category) => {
        if (!expenseCategorySheet) return;
        handleExpenseClarifyChip(expenseCategorySheet, {
          id: category.id, name: category.name, icon: category.icon, color: category.color,
        });
      }}
      onCreateCategory={(folderId) => setClarifyCatEditor({ type: 'expense', folderId })}
      onCreateFolder={() => setClarifyFolderEditor('expense')}
    />

    {/* Create a category without leaving the clarify flow, then use it right away */}
    <CategoryEditorSheet
      open={!!clarifyCatEditor}
      onClose={() => { setClarifyCatEditor(null); setStarterEditor(null); }}
      type={clarifyCatEditor?.type ?? 'expense'}
      folderId={clarifyCatEditor?.folderId ?? undefined}
      initial={{ folderId: clarifyCatEditor?.folderId ?? undefined }}
      availableFolders={clarifyCatEditor?.type === 'income' ? incomeFolders : expenseFolders}
      onSave={async (catData) => {
        const name = catData.name?.trim();
        if (!name || !userId || !clarifyCatEditor || clarifyCreating) return;
        setClarifyCreating(true);
        try {
          const type = clarifyCatEditor.type;
          const folderId = catData.folderId ?? clarifyCatEditor.folderId ?? undefined;
          const folder = (type === 'income' ? incomeFolders : expenseFolders).find((f) => f.id === folderId);
          const created = await addCategoryToDb(userId, {
            name,
            icon: catData.icon ?? 'box',
            color: catData.color ?? folder?.color ?? '#94A3B8',
            folderId,
            extraFolderIds: catData.extraFolderIds?.filter((id) => id !== folderId) ?? [],
            isPrivate: catData.isPrivate ?? false,
            order: 99,
            type,
            ...(catData.tags ? { tags: catData.tags } : {}),
          });
          dispatch(addCategoryAction(created));
          setClarifyCatEditor(null);
          const chip = { id: created.id, name: created.name, icon: created.icon, color: created.color };
          if (type === 'income') {
            if (!incomeCategorySheet) return;
            handleIncomeClarifyChip(incomeCategorySheet, chip);
            setIncomeCategorySheet(null);
          } else if (starterEditor) {
            setStarterEditor(null);
            // Not awaited: the sheet is already closing and the parse can take seconds
            void starterFlow().continueAfterCustom(starterEditor.botMsgId, starterEditor.card);
          } else {
            if (!expenseCategorySheet) return;
            await handleExpenseClarifyChip(expenseCategorySheet, chip);
          }
        } finally {
          setClarifyCreating(false);
        }
      }}
    />

    {/* A brand-new folder opens category creation inside it, so the flow never
        dead-ends on an empty folder */}
    <FolderEditorSheet
      open={!!clarifyFolderEditor}
      onClose={() => setClarifyFolderEditor(null)}
      type={clarifyFolderEditor ?? 'expense'}
      onSave={async (data) => {
        if (!userId || !clarifyFolderEditor) return;
        const { id: _id, ...rest } = data;
        const type = clarifyFolderEditor;
        const existing = type === 'income' ? incomeFolders : expenseFolders;
        // Reuse a folder of the same name instead of creating a duplicate
        const duplicate = existing.find((f) => normalizeNameKey(f.name) === normalizeNameKey(rest.name));
        let folderId: string;
        if (duplicate) {
          folderId = duplicate.id;
        } else {
          const created = await addFolderToDb(userId, rest);
          dispatch(addFolderAction(created));
          folderId = created.id;
        }
        setClarifyFolderEditor(null);
        const pool = type === 'income' ? allIncomeCats : allExpenseCats;
        const hasCategories = pool.some(
          (c) => !c.archived && (c.folderId === folderId || c.extraFolderIds?.includes(folderId)),
        );
        if (!hasCategories) setClarifyCatEditor({ type, folderId });
      }}
    />

</>
  );
}
