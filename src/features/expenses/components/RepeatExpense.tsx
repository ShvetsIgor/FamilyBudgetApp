'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, RotateCw } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { newOperationId, removeExpenseEntry, saveExpense } from '@/features/outbox/entries';
import { entryErrorKey } from '@/features/outbox/entryError';
import { prependExpense, removeExpense } from '@/features/expenses/store/expensesSlice';
import { recordExpense, recordSplitExpense } from '@/features/expenses/store/suggestionMemorySlice';
import { canRepeatExpense, repeatedExpenseInput } from '@/features/expenses/utils/repeatExpense';
import { recordSavedCard } from '@/features/chat/services/savedCardService';
import { splitCountLabel } from '@/features/chat/services/savedCardSync';
import { formatAmount, getCurrencySymbol } from '@/shared/utils/currency';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import { haptic } from '@/shared/utils/haptics';
import { useT } from '@/shared/hooks/useT';
import type { SerializableExpense } from '@/shared/types';

/** The same coffee again: one tap records the purchase with today's date. */
export function RepeatExpense({ expense }: { expense: SerializableExpense }) {
  const t = useT();
  const dispatch = useAppDispatch();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const language = useAppSelector((s) => s.ui.language);
  const categories = useAppSelector((s) => s.categories.expense);
  const [busy, setBusy] = useState(false);
  // Kept until it is saved: a second try after an error finds what the first one booked
  const [operationId, setOperationId] = useState(newOperationId);
  const [savedId, setSavedId] = useState<string | null>(null);
  // From the list: opened and deleted there, it is not «recorded» any more
  const saved = useAppSelector((s) => (savedId ? s.expenses.list.find((e) => e.id === savedId) : undefined));

  if (!userId || !canRepeatExpense(expense, categories)) return null;

  async function repeat() {
    if (!userId || busy) return;
    setBusy(true);
    try {
      const entry = await saveExpense({ ...repeatedExpenseInput(expense, categories, userId, new Date()), operationId });
      dispatch(prependExpense(entry));
      haptic('success');
      const date = toLocalDateKey(entry.date);
      const category = categories.find((c) => c.id === entry.categoryId);
      dispatch(recordExpense({ merchant: entry.store, categoryId: entry.categoryId, folderId: category?.folderId ?? undefined, date }));
      if (entry.splits.length > 0) {
        const ids = [...new Set([entry.categoryId, ...entry.splits.map((split) => split.categoryId)])];
        dispatch(recordSplitExpense({
          merchant: entry.store, categoryIds: ids, folderIds: ids.map((id) => categories.find((c) => c.id === id)?.folderId ?? undefined), date,
        }));
      }
      const divided = entry.splits.reduce((sum, split) => sum + split.amount, 0);
      const parts = entry.splits.length + (entry.amount - divided > 0.009 ? 1 : 0);
      // Waited for, so that «Undo» right after finds the card it has to remove
      await recordSavedCard({
        userId,
        text: `${t('home.saved')}${entry.store ? ` · ${entry.store}` : ''} · ${formatAmount(entry.amount, entry.currency)}`,
        icon: category?.icon ?? 'box',
        color: category?.color ?? '#E07A5F',
        title: entry.store ?? t.cat(category?.name ?? ''),
        hint: parts > 1 ? `${t('expense.split2')} · ${splitCountLabel(parts, language)}` : undefined,
        amount: entry.amount,
        currencySymbol: getCurrencySymbol(entry.currency),
        expenseId: entry.id,
      }).catch((error) => console.error('chat card write failed (expense already saved)', error));
      setSavedId(entry.id);
      setOperationId(newOperationId());
    } catch (error) {
      window.alert(t(entryErrorKey(error)));
    }
    setBusy(false);
  }

  async function undo() {
    if (!userId || !saved || busy) return;
    setBusy(true);
    try {
      await removeExpenseEntry(userId, saved);
      dispatch(removeExpense(saved.id));
      setSavedId(null);
    } catch (error) {
      window.alert(t(entryErrorKey(error)));
    }
    setBusy(false);
  }

  if (saved) {
    return (
      <div role="status" className="flex min-h-14 items-center rounded-2xl border border-border bg-card pl-4 text-sm">
        <Check size={18} className="mr-2 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 py-2 font-semibold">{t('expense.repeated', { amount: formatAmount(saved.amount, saved.currency) })}</span>
        <button type="button" onClick={undo} disabled={busy} className="min-h-11 px-3 font-bold text-muted-foreground disabled:opacity-50">{t('chat.clarify.undo')}</button>
        <Link href={`/expenses/${saved.id}`} className="flex min-h-11 items-center px-3 font-bold text-primary">{t('outbox.open')}</Link>
      </div>
    );
  }
  return (
    <button type="button" onClick={repeat} disabled={busy}
      className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-border bg-card text-sm font-semibold text-primary transition-colors hover:bg-muted disabled:opacity-50">
      <RotateCw size={17} className={busy ? 'animate-spin' : undefined} />
      {t('expense.repeatToday')}
    </button>
  );
}
