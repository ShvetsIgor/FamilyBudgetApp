'use client';

import { useState, useEffect, useRef } from 'react';
import { format } from 'date-fns';
import { ChevronDown } from 'lucide-react';
import { useAppSelector, useAppDispatch } from '@/store/store';
import { closeQuickAdd } from '@/features/quickadd/store/quickAddSlice';
import { prependIncome } from '@/features/income/store/incomeSlice';
import { newOperationId, saveIncome } from '@/features/outbox/entries';
import { entryErrorKey } from '@/features/outbox/entryError';
import { StickerIcon } from '@/features/categories/components/CategoryIcon';
import { getCurrencySymbol, parseLocalDate } from '@/shared/utils/currency';
import { MiniCalendar, toDateInput } from '@/shared/components/MiniCalendar';
import { useT } from '@/shared/hooks/useT';
import { paymentMethodIcon } from '@/shared/config/domainIcons';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { recordSavedCard, buildEntryDateHint } from '@/features/chat/services/savedCardService';
import { normalizeName } from '@/shared/utils/normalizeName';
import { selectAllActiveCategories } from '@/features/categories/store/selectors';

const INCOME_METHODS = [
  { value: 'bank'  as const, label: 'income.bank' },
  { value: 'card'  as const, label: 'expense.card' },
  { value: 'cash'  as const, label: 'expense.cash' },
  { value: 'other' as const, label: 'expense.other' },
];

const AMOUNT_PRESETS = [10000, 25000, 50000, 100000];

export function IncomeDrawerForm({ accent }: { accent: string }) {
  const dispatch = useAppDispatch();
  const t = useT();
  const user = useAppSelector((s) => s.auth.user);
  const currency = useAppSelector((s) => s.ui.currency);
  // Selectable tiles are real income CATEGORIES — folders are UI grouping
  // only and their ids must never end up in income.categoryId.
  const activeCats = useAppSelector((s) => selectAllActiveCategories(s, 'income'));
  const symbol = getCurrencySymbol(currency);
  const dfLocale = useDateFnsLocale();

  const [amount, setAmount] = useState('');
  // Categories may load after mount: store only an explicit pick and derive the
  // default during render, so the first category needs no catch-up effect.
  const [pickedCategoryId, setPickedCategoryId] = useState('');
  const categoryId = pickedCategoryId || (activeCats[0]?.id ?? '');
  const [method, setMethod] = useState<'cash' | 'card' | 'bank' | 'other'>('bank');
  const [comment, setComment] = useState('');
  const [dateStr, setDateStr] = useState(toDateInput(new Date()));
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [saving, setSaving] = useState(false);
  // One per entry: saving again after an error finds what the first try booked
  const [operationId, setOperationId] = useState(newOperationId);

  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => { amountRef.current?.focus(); }, []);

  const selectedCat = activeCats.find((c) => c.id === categoryId);
  const catColor = selectedCat?.color ?? accent;
  const amountNum = parseFloat(amount) || 0;

  async function handleSave() {
    // A real active category is mandatory — never save a folder/blank id
    if (!user || amountNum <= 0 || saving || !selectedCat) return;
    setSaving(true);
    try {
      const inc = await saveIncome({
        operationId, userId: user.id, currency, date: parseLocalDate(dateStr),
        method, privacy: 'regular',
        comment: normalizeName(comment) || undefined,
        amount: amountNum, categoryId,
      });
      dispatch(prependIncome(inc));
      setOperationId(newOperationId());
      // Secondary chat-history write — must not undo the saved income or
      // block closing the drawer (a retry would duplicate the income).
      try {
        await recordSavedCard({
          userId: user.id,
          text: `${t('income.chatLabel')} · ${t.cat(selectedCat?.name ?? '')} · +${symbol} ${amountNum}`,
          icon: selectedCat?.icon ?? 'cash',
          color: catColor,
          title: t.cat(selectedCat?.name ?? t('income.title')),
          hint: buildEntryDateHint(dateStr, t, dfLocale),
          amount: amountNum,
          currencySymbol: symbol,
          isIncome: true,
          incomeId: inc.id,
        });
      } catch (err) {
        console.error('chat card write failed (income already saved)', err);
      }
      dispatch(closeQuickAdd());
    } catch (error) {
      // Only the FINANCIAL write reaches here — re-enable retry.
      window.alert(t(entryErrorKey(error)));
      setSaving(false);
    }
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); handleSave(); }
      if (e.key === 'd' || e.key === 'D') {
        if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
          e.preventDefault(); setShowDatePicker((v) => !v);
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });


  const today = toDateInput(new Date());
  const dateLabel = dateStr === today ? t('common.today') : format(parseLocalDate(dateStr), 'd MMM yyyy');

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-3 scrollbar-none">

        {/* ── Category grid ── */}
        <div>
          <div className="flex items-center justify-between mb-1.5 px-0.5">
            <span className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-widest">{t('quickadd.source')}</span>
            <span className="text-[11px] font-bold" style={{ color: catColor }}>{selectedCat ? t.cat(selectedCat.name) : ''}</span>
          </div>
          <div className="grid gap-1.5" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
            {activeCats.map((cat) => {
              const sel = cat.id === categoryId;
              const c = cat.color ?? '#10b981';
              return (
                <button
                  key={cat.id}
                  onClick={() => setPickedCategoryId(cat.id)}
                  className="h-[68px] rounded-[12px] flex flex-col items-center justify-center gap-1 transition-all border-0 relative"
                  style={{
                    background: sel ? c : 'hsl(var(--card))',
                    boxShadow: sel ? `0 3px 10px ${c}55` : '0 1px 3px rgba(61,44,31,.06)',
                  }}
                >
                  <StickerIcon icon={cat.icon ?? 'cash'} color={sel ? '#fff' : c} className="h-5 w-5" />
                  <span className="text-[11px] font-extrabold leading-tight text-center px-1 line-clamp-1"
                    style={{ color: sel ? '#fff' : 'hsl(var(--foreground))' }}>
                    {t.cat(cat.name)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ── Amount input ── */}
        <div
          className="bg-card rounded-[14px] px-4 py-3 flex items-center gap-3 border-2 transition-all"
          style={{ borderColor: catColor }}
          onClick={() => amountRef.current?.focus()}
        >
          <span className="text-xl font-bold text-muted-foreground">{symbol}</span>
          <input
            ref={amountRef}
            type="number"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0"
            className="flex-1 bg-transparent text-[32px] font-black text-foreground outline-hidden tabular-nums placeholder:text-muted-foreground/30 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          />
          <span className="text-xs font-bold text-muted-foreground/50 uppercase">{currency}</span>
        </div>

        {/* ── Amount presets ── */}
        <div className="flex gap-2">
          {AMOUNT_PRESETS.map((p) => (
            <button
              key={p}
              onClick={() => setAmount(String(p))}
              className="flex-1 py-2 rounded-xl text-[11px] font-extrabold transition-all border"
              style={{
                background: amount === String(p) ? catColor + '18' : 'hsl(var(--card))',
                borderColor: amount === String(p) ? catColor : 'hsl(var(--border))',
                color: amount === String(p) ? catColor : 'hsl(var(--muted-foreground))',
              }}
            >
              {p >= 1000 ? `${p / 1000}${t('common.thousandSuffix')}` : p}
            </button>
          ))}
        </div>

        {/* ── Impact preview ── */}
        {amountNum > 0 && (
          <div
            className="rounded-[14px] px-4 py-3 flex items-center gap-3"
            style={{ background: catColor + '12', border: `1px solid ${catColor}30` }}
          >
            <span className="text-lg">💰</span>
            <div className="flex-1">
              <div className="text-xs font-extrabold text-foreground">
                + {symbol}{amountNum.toLocaleString()}
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">
                {t('quickadd.willAddToBalance')}
              </div>
            </div>
            <span className="text-sm font-black" style={{ color: catColor }}>
              {selectedCat ? t.cat(selectedCat.name) : ''}
            </span>
          </div>
        )}

        {/* ── Form rows ── */}
        <div className="bg-card rounded-[14px] overflow-hidden divide-y divide-border" style={{ boxShadow: '0 1px 4px rgba(61,44,31,.06)' }}>
          {/* Date */}
          <div className="flex items-center gap-3 px-4 py-3 cursor-pointer" onClick={() => setShowDatePicker(!showDatePicker)}>
            <span className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-widest w-[72px] shrink-0">{t('quickadd.date')}</span>
            <span className="flex-1 text-sm font-bold text-foreground">{dateLabel}</span>
            <kbd className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground text-[9px] font-mono">D</kbd>
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          </div>
          {showDatePicker && (
            <div className="px-4 py-3">
              <MiniCalendar value={dateStr} onChange={(d) => { setDateStr(d); setShowDatePicker(false); }} color={catColor} />
            </div>
          )}

          {/* Method */}
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-widest w-[72px] shrink-0">{t('quickadd.account')}</span>
            <div className="flex gap-1.5 flex-wrap flex-1">
              {INCOME_METHODS.map((m) => {
                const sel = method === m.value;
                return (
                  <button
                    key={m.value}
                    onClick={() => setMethod(m.value)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all border"
                    style={{
                      background: sel ? catColor + '18' : 'transparent',
                      borderColor: sel ? catColor : 'hsl(var(--border))',
                      color: sel ? catColor : 'hsl(var(--muted-foreground))',
                    }}
                  >
                    <StickerIcon icon={paymentMethodIcon(m.value)} color="currentColor" className="h-4 w-4" /><span>{t(m.label)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Note */}
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="text-[10px] font-extrabold text-muted-foreground uppercase tracking-widest w-[72px] shrink-0">{t('quickadd.note')}</span>
            <input
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder={t('quickadd.optionalPlaceholder')}
              className="flex-1 bg-transparent text-sm text-foreground outline-hidden placeholder:text-muted-foreground/40"
            />
          </div>
        </div>
      </div>

      {/* ── Save bar ── */}
      <div className="shrink-0 border-t border-border px-5 py-4 flex items-center gap-3 bg-background">
        <button
          onClick={() => dispatch(closeQuickAdd())}
          className="px-4 py-2.5 rounded-xl text-sm font-semibold text-muted-foreground hover:bg-muted transition-colors border border-border"
        >
          {t('income.numpadCancel')} <kbd className="ml-1 text-[9px] font-mono opacity-50">Esc</kbd>
        </button>
        <button
          onClick={handleSave}
          disabled={saving || amountNum <= 0}
          className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-black text-white transition-all disabled:opacity-50"
          style={{ background: catColor, boxShadow: `0 8px 20px ${catColor}55` }}
        >
          <StickerIcon icon={selectedCat?.icon ?? 'wallet'} color="#fff" className="h-4 w-4" />
          <span>{saving ? t('income.numpadSaving') : t('income.numpadSave', { symbol, total: amount || '0' })}</span>
          <kbd className="ml-1 px-1.5 py-0.5 rounded bg-white/20 text-[9px] font-mono">⌘↵</kbd>
        </button>
      </div>
    </div>
  );
}
