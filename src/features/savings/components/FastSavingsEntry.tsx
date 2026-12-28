'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { X, Calendar, MessageSquare, ChevronRight } from 'lucide-react';
import { format, parseISO, isToday, isYesterday } from 'date-fns';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { MiniCalendar, toDateInput } from '@/shared/components/MiniCalendar';
import { useAppSelector, useAppDispatch } from '@/store/store';
import { setGoals, updateGoalItem } from '@/features/savings/store/savingsSlice';
import { prependExpense } from '@/features/expenses/store/expensesSlice';
import { addCategory as addCategoryRedux } from '@/features/categories/store/categoriesSlice';
import { fetchGoals } from '@/features/savings/services/savingsService';
import { getCurrencySymbol, formatAmount, parseLocalDate } from '@/shared/utils/currency';
import { useT } from '@/shared/hooks/useT';
import { applyKey } from '@/features/expenses/hooks/useSplitEditor';
import { addContributionWithExpense } from '@/features/savings/services/savingsExpenseService';
import { entryErrorKey } from '@/features/outbox/entryError';
import { recordSavedCard, buildEntryDateHint } from '@/features/chat/services/savedCardService';
import { GoalIcon } from '@/features/savings/components/GoalIcon';
import { StickerIcon } from '@/features/categories/components/CategoryIcon';
import type { SavingsGoal } from '@/shared/types';

const NUMPAD_KEYS = [1, 2, 3, 4, 5, 6, 7, 8, 9, '.', 0, '⌫'] as const;
type NumKey = (typeof NUMPAD_KEYS)[number];

export function FastSavingsEntry() {
  const router = useRouter();
  // Direct URL entry has no history to go back to — fall back to /savings
  const goBack = () => { if (window.history.length > 1) router.back(); else router.replace('/savings'); };
  const searchParams = useSearchParams();
  const preselectedGoalId = searchParams.get('goalId');
  const dispatch = useAppDispatch();
  const user = useAppSelector((s) => s.auth.user);
  const currency = useAppSelector((s) => s.ui.currency);
  const { list: goals, status } = useAppSelector((s) => s.savings);
  const expenseCategories = useAppSelector((s) => s.categories.expense);
  const t = useT();
  const dfLocale = useDateFnsLocale();
  const symbol = getCurrencySymbol(currency);

  const [amount, setAmount] = useState('0');
  // Only an explicit pick is stored; the default falls out of the loaded list
  // during render, so goals arriving later need no effect to catch up.
  const [pickedGoalId, setPickedGoalId] = useState<string | null>(preselectedGoalId);
  const [saving, setSaving] = useState(false);
  const [comment, setComment] = useState('');
  const [showComment, setShowComment] = useState(false);
  const [dateStr, setDateStr] = useState(toDateInput(new Date()));
  const [showDate, setShowDate] = useState(false);
  const [showGoalPicker, setShowGoalPicker] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    dispatch(setGoals(await fetchGoals(user.id)));
  }, [user, dispatch]);

  useEffect(() => {
    if (status === 'idle') load();
  }, [status, load]);

  const selectedGoalId = pickedGoalId ?? goals[0]?.id ?? null;
  const selectedGoal = goals.find((g) => g.id === selectedGoalId);
  const amountNum = parseFloat(amount) || 0;
  const goalColor = selectedGoal?.color ?? '#E8442A';

  function tap(key: NumKey) {
    setAmount((cur) => applyKey(cur, String(key)));
  }

  async function handleSave() {
    if (!user || amountNum <= 0 || !selectedGoal || saving) return;
    setSaving(true);
    try {
      // Contribution + expense land in one atomic WriteBatch
      const { goal: updated, expense: exp, createdCategory } = await addContributionWithExpense({
        userId: user.id, goal: selectedGoal, amount: amountNum, date: parseLocalDate(dateStr),
        label: t('savings.expenseLabel'), note: comment.trim() || undefined,
        expenseCategories,
      });
      dispatch(updateGoalItem(updated));
      if (createdCategory) dispatch(addCategoryRedux(createdCategory));
      dispatch(prependExpense(exp));

      // Secondary chat-history write — must not undo the saved contribution
      // or block navigation (a retry would duplicate it).
      try {
        const sym = getCurrencySymbol(selectedGoal.currency);
        await recordSavedCard({
          userId: user.id,
          text: `${t('savings.chatLabel')} · ${selectedGoal.name} · ${sym} ${amountNum}`,
          icon: 'coin',
          color: goalColor,
          title: selectedGoal.name,
          hint: buildEntryDateHint(dateStr, t, dfLocale),
          amount: amountNum,
          currencySymbol: sym,
          expenseId: exp.id,
        });
      } catch (err) {
        console.error('chat card write failed (contribution already saved)', err);
      }

      goBack();
    } catch (error) {
      // Only the FINANCIAL write reaches here — re-enable retry.
      window.alert(t(entryErrorKey(error)));
      setSaving(false);
    }
  }

  if (!user) return null;

  return (
    <div className="fb-sheet-enter fixed inset-0 z-50 flex items-end lg:items-center justify-center lg:bg-black/50 lg:backdrop-blur-xs">
    <div className="flex flex-col bg-background w-full lg:max-w-[440px] lg:rounded-2xl lg:shadow-2xl overflow-hidden" style={{ height: '100dvh', maxHeight: '100dvh' }}>

      {/* ── Top bar ── */}
      <div className="flex items-center gap-2 px-4 pt-1 pb-0.5 shrink-0">
        <button type="button" onClick={goBack} className="fb-touch-target flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-muted transition-colors" aria-label={t('common.close')}>
          <X className="h-4 w-4" />
        </button>
        <div className="flex-1 text-center text-[11px] font-extrabold text-muted-foreground uppercase tracking-[.08em]">
          {t('savings.addContribution')}
        </div>
        <div className="w-8" />
      </div>

      {/* ── Amount display ── */}
      <div
        className="mx-4 px-4 py-1.5 rounded-[18px] flex items-baseline justify-between shrink-0 border-[1.5px]"
        style={{ background: goalColor + '14', borderColor: goalColor + '55' }}
      >
        <span className="text-[11px] font-extrabold text-muted-foreground uppercase tracking-wider">
          {t('savings.amount')}
        </span>
        <div className="flex items-baseline gap-1">
          <span className="text-base font-bold text-muted-foreground">{symbol}</span>
          <span className="text-[32px] font-black text-foreground tracking-[-0.03em] leading-none tabular-nums">
            {amount}
          </span>
        </div>
      </div>

      {/* ── Goal picker — same compact trigger → sheet pattern as categories ── */}
      <div className="flex-1 overflow-y-auto px-4 py-2 flex flex-col gap-1.5 min-h-0 scrollbar-none">
        {goals.length === 0 ? (
          <div className="flex flex-col items-center justify-center flex-1 gap-2 text-muted-foreground text-sm">
            <StickerIcon icon="piggy" color="hsl(var(--muted-foreground))" className="h-10 w-10" />
            <span>{t('savings.noGoals')}</span>
          </div>
        ) : selectedGoal && (
          <button
            type="button"
            onClick={() => setShowGoalPicker(true)}
            className="flex w-full shrink-0 items-center gap-3 rounded-[16px] bg-card p-3 text-left"
            style={{ boxShadow: '0 1px 3px rgba(61,44,31,.06)' }}
          >
            <GoalIcon icon={selectedGoal.icon} color={selectedGoal.color} size="md" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-extrabold text-foreground">{selectedGoal.name}</div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(100, (selectedGoal.currentAmount / selectedGoal.targetAmount) * 100)}%`,
                    background: selectedGoal.color,
                  }}
                />
              </div>
              <div className="mt-0.5 text-[10px] font-semibold text-muted-foreground">
                {formatAmount(selectedGoal.currentAmount, selectedGoal.currency)} / {formatAmount(selectedGoal.targetAmount, selectedGoal.currency)}
              </div>
            </div>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
        )}

        {/* Date row */}
        <div className="rounded-[14px] overflow-hidden shrink-0" style={{ boxShadow: '0 1px 3px rgba(61,44,31,.06)' }}>
          <button
            onClick={() => { setShowDate((v) => !v); setShowComment(false); }}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 transition-all"
            style={{ background: showDate ? goalColor + '14' : 'hsl(var(--card))' }}
          >
            <div className="h-8 w-8 rounded-[10px] flex items-center justify-center shrink-0" style={{ background: goalColor + '20' }}>
              <Calendar className="h-4 w-4" style={{ color: goalColor }} />
            </div>
            <span className="flex-1 text-left text-[13px] font-bold text-foreground">
              {(() => {
                const d = parseISO(dateStr);
                if (isToday(d)) return t('common.today');
                if (isYesterday(d)) return t('common.yesterday');
                return format(d, 'd MMMM yyyy', { locale: dfLocale });
              })()}
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
          {showDate && (
            <div style={{ borderTop: `1px solid ${goalColor}22` }}>
              <MiniCalendar value={dateStr} onChange={(d) => { setDateStr(d); setShowDate(false); }} color={goalColor} />
            </div>
          )}
        </div>

        {/* Comment row */}
        <div className="rounded-[14px] overflow-hidden shrink-0" style={{ boxShadow: '0 1px 3px rgba(61,44,31,.06)' }}>
          <button
            onClick={() => { setShowComment((v) => !v); setShowDate(false); }}
            className="w-full flex items-center gap-3 px-3.5 py-2.5 transition-all"
            style={{ background: (showComment || comment) ? goalColor + '14' : 'hsl(var(--card))' }}
          >
            <div className="h-8 w-8 rounded-[10px] flex items-center justify-center shrink-0" style={{ background: goalColor + '20' }}>
              <MessageSquare className="h-4 w-4" style={{ color: goalColor }} />
            </div>
            <span className="flex-1 text-left text-[13px] font-bold" style={{ color: comment ? 'hsl(var(--foreground))' : 'hsl(var(--muted-foreground))' }}>
              {comment || t('expense.notePlaceholder')}
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
          {showComment && (
            <div className="px-3.5 pb-3" style={{ borderTop: `1px solid ${goalColor}22` }}>
              <input
                type="text"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder={t('expense.notePlaceholder')}
                autoFocus
                className="mt-2 block w-full px-3 py-2 rounded-xl text-sm bg-background border border-border outline-hidden focus:border-primary transition-colors"
              />
            </div>
          )}
        </div>
      </div>

      {/* ── Numpad ── */}
      <div className="px-3 pt-0.5 grid grid-cols-3 shrink-0" style={{ gridAutoRows: '44px', gap: '4px' }}>
        {NUMPAD_KEYS.map((k) => (
          <button
            key={String(k)}
            onClick={() => tap(k)}
            className="bg-card rounded-xl font-extrabold transition-colors active:bg-muted border-0"
            style={{
              fontSize: typeof k === 'number' ? 20 : 16,
              color: k === '⌫' ? 'hsl(var(--muted-foreground))' : 'hsl(var(--foreground))',
              boxShadow: '0 1px 2px rgba(61,44,31,.05)',
            }}
          >
            {k}
          </button>
        ))}
      </div>

      {/* ── Save button ── */}
      <div className="px-4 pt-1.5 shrink-0" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 12px)' }}>
        <button
          onClick={handleSave}
          disabled={saving || amountNum <= 0 || !selectedGoal}
          className="w-full py-[14px] rounded-[16px] flex items-center justify-center gap-2 text-[15px] font-black text-white transition-opacity disabled:opacity-40 border-0"
          style={{ background: saving ? '#18A957' : goalColor }}
        >
          {saving ? (
            <span>✓ {t('common.saving')}</span>
          ) : selectedGoal ? (
            <span>{symbol} {amount} → {selectedGoal.name}</span>
          ) : (
            <span>{t('savings.selectGoal')}</span>
          )}
        </button>
      </div>

    </div>

    {showGoalPicker && (
      <div className="fixed inset-0 z-70 flex items-end bg-black/45" onClick={() => setShowGoalPicker(false)}>
        <div
          className="max-h-[72dvh] w-full overflow-hidden rounded-t-[24px] bg-background shadow-2xl"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex min-h-14 items-center justify-between border-b border-border px-4">
            <h2 className="text-sm font-bold">{t('savings.selectGoal')}</h2>
            <button
              type="button"
              onClick={() => setShowGoalPicker(false)}
              className="fb-touch-target flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground"
              aria-label={t('common.close')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="max-h-[calc(72dvh-56px)] overflow-y-auto p-4">
            <div className="flex flex-col gap-2">
              {goals.map((goal) => {
                const selected = goal.id === selectedGoalId;
                return (
                  <button
                    key={goal.id}
                    type="button"
                    onClick={() => {
                      setPickedGoalId(goal.id);
                      setShowGoalPicker(false);
                    }}
                    className="flex min-h-14 items-center gap-3 rounded-2xl border p-3 text-left"
                    style={{
                      borderColor: selected ? goal.color : 'hsl(var(--border))',
                      background: selected ? `${goal.color}12` : 'hsl(var(--card))',
                    }}
                  >
                    <GoalIcon icon={goal.icon} color={goal.color} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{goal.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatAmount(goal.currentAmount, goal.currency)} / {formatAmount(goal.targetAmount, goal.currency)}
                      </p>
                    </div>
                    {selected && <span className="h-2.5 w-2.5 rounded-full" style={{ background: goal.color }} />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    )}
    </div>
  );
}
