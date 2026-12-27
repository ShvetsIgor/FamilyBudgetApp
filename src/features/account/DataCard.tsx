'use client';

import { useState } from 'react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import { RestoreCard } from './RestoreCard';
import { useClearChat } from '@/features/chat/hooks/useClearChat';
import { resetUserDataExceptCategories } from '@/features/debug/services/resetUserDataService';
import { setExpenses } from '@/features/expenses/store/expensesSlice';
import { setIncome } from '@/features/income/store/incomeSlice';
import { setGoals } from '@/features/savings/store/savingsSlice';
import { setRecurring } from '@/features/recurring/store/recurringSlice';
import { setMessages } from '@/features/chat/store/chatSlice';
import { isOffline, NeedsConnectionError } from '@/shared/utils/connection';
import { doc, getDocFromServer } from 'firebase/firestore';
import { getDb } from '@/shared/lib/firebase';
import { outboxIdle } from '@/features/outbox/flushOutbox';
import { clearOutbox } from '@/features/outbox/outboxStorage';
import { clearMemory } from '@/features/expenses/store/suggestionMemorySlice';

/**
 * Clearing the chat, and wiping every entry. The wipe takes years of records
 * with it, so it opens in place and asks for a typed word, like deleting the
 * account does — a single tap on «OK» is too easy to give by mistake.
 */
export function DataCard() {
  const t = useT();
  const dispatch = useAppDispatch();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const clearChat = useClearChat();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [wipes, setWipes] = useState(0);
  const [message, setMessage] = useState<{ text: string; failed?: boolean } | null>(null);

  const word = t('account.delete.confirmWord');
  const confirmed = typed.trim().toLocaleUpperCase() === word.toLocaleUpperCase();

  async function handleClearChat() {
    setMessage(null);
    if (await clearChat()) setMessage({ text: t('account.data.chatCleared') });
  }

  async function handleDeleteAll() {
    if (!userId || !confirmed || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      // Before anything is lost: the wipe itself needs the server
      if (isOffline()) throw new NeedsConnectionError();
      await getDocFromServer(doc(getDb(), 'users', userId));
      // What waits on this device must not be sent behind the wipe's back
      clearOutbox(userId);
      await outboxIdle();
      await resetUserDataExceptCategories(userId);
      // Again, for a save that was given up on but still got through; costs next to nothing when all is gone
      clearOutbox(userId);
      await resetUserDataExceptCategories(userId);
      dispatch(setExpenses([]));
      dispatch(setIncome([]));
      dispatch(setGoals([]));
      dispatch(setRecurring([]));
      dispatch(setMessages([]));
      dispatch(clearMemory());
      setWipes((n) => n + 1);
      setOpen(false);
      setTyped('');
      setMessage({ text: t('account.data.deleted') });
    } catch {
      // The wipe runs collection by collection; repeating it is safe
      setMessage({ text: t('account.data.failed'), failed: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
      {/* A new one after a wipe: what an open comparison says is no longer true */}
      <RestoreCard key={`${userId}-${wipes}`} disabled={busy} />

      <button onClick={() => void handleClearChat()} disabled={busy}
        className="min-h-11 rounded-xl border border-border text-sm font-semibold text-foreground transition-colors hover:bg-muted/50 disabled:opacity-50">
        {t('chat.clearChat')}
      </button>

      {!open ? (
        <button onClick={() => { setOpen(true); setMessage(null); }}
          className="min-h-11 rounded-xl border border-destructive/40 bg-destructive/5 text-sm font-semibold text-destructive transition-colors hover:bg-destructive/10">
          {t('account.data.deleteAll')}
        </button>
      ) : (
        <div className="flex flex-col gap-3 rounded-xl border border-destructive/40 p-3 text-sm">
          <p>{t('account.data.what')}</p>
          <p className="font-semibold">{t('account.data.exportHint', { button: t('export.allJson') })}</p>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-bold text-muted-foreground">{t('account.delete.typeWord', { word })}</span>
            <input
              type="text" value={typed} onChange={(e) => setTyped(e.target.value)}
              autoCapitalize="characters" autoComplete="off" disabled={busy}
              className="min-h-11 rounded-xl border border-border bg-background px-3 text-base font-semibold outline-hidden focus:border-destructive"
            />
          </label>
          <div className="flex gap-2">
            <button onClick={() => void handleDeleteAll()} disabled={!confirmed || busy}
              className="min-h-11 flex-1 rounded-xl bg-destructive text-sm font-bold text-white disabled:opacity-40">
              {busy ? t('account.delete.deleting') : t('account.delete.submit')}
            </button>
            <button onClick={() => { setOpen(false); setTyped(''); }} disabled={busy}
              className="min-h-11 rounded-xl border border-border px-4 text-sm text-muted-foreground disabled:opacity-50">
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      {message && (
        <p role={message.failed ? 'alert' : 'status'}
          className={message.failed ? 'text-sm font-semibold text-destructive' : 'text-sm text-emerald-700 dark:text-emerald-400'}>
          {message.text}
        </p>
      )}
    </div>
  );
}
