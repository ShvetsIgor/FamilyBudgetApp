'use client';

import { useEffect, useRef, useState } from 'react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import { blockInvalidAmountKeys, getCurrencySymbol } from '@/shared/utils/currency';
import { toLocalMonthKey } from '@/shared/utils/dateKey';
import { useReturnCount } from '@/shared/hooks/useReturnCount';
import { useFreshFamily } from '../hooks/useFreshFamily';
import { fetchFamilySpending, type FamilySpending } from '../services/familyBudgetService';
import { saveFamilyBudget } from '../services/familyService';
import { setFamilyBudget } from '../store/familySlice';
import { isLimitSet } from '../utils/familyLimit';
import { FamilyLimitView } from './FamilyLimitView';
import { FamilyLoadNotice } from './FamilyLoadNotice';
import type { FamilyBudget, FamilyBudgetMode } from '@/shared/types';

const MODES: readonly FamilyBudgetMode[] = ['shared', 'perMember'];

/** The family's limit on /budget: everyone sees it, the family's owner sets it. */
export function FamilyLimitSection() {
  const t = useT();
  const dispatch = useAppDispatch();
  const uid = useAppSelector((s) => s.auth.user?.id);
  const family = useAppSelector((s) => s.family.family);
  const members = useAppSelector((s) => s.family.members);
  const currency = useAppSelector((s) => s.ui.currency);
  const available = !!family && members.length > 1;
  const budget = family?.budget ?? null;
  const dropRefresh = useFreshFamily();
  const month = toLocalMonthKey(new Date());

  const [loaded, setLoaded] = useState<{ month: string; data: FamilySpending } | null>(null);
  // Left open over the turn of the month, it must not show the old month's spending
  const spending = loaded?.month === month ? loaded.data : null;
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState<{ mode: FamilyBudgetMode; amount: string; members: Record<string, string> } | null>(null);
  const [saveError, setSaveError] = useState(false);
  const attempts = useRef(0);

  const hasBudget = budget !== null;
  const returns = useReturnCount(available && hasBudget);
  useEffect(() => {
    if (!available || !hasBudget) return;
    let cancelled = false;
    fetchFamilySpending(members, month).then((data) => { if (!cancelled) setLoaded({ month, data }); });
    return () => { cancelled = true; };
  }, [available, hasBudget, members, month, reload, returns]);

  if (!family || !available) return null;
  const isOwner = family.ownerId === uid;
  const ownerName = members.find((m) => m.id === family.ownerId)?.name ?? '—';

  function openForm() {
    // Amounts set in another currency mean something else now
    const known = budget?.currency === currency ? budget : null;
    setSaveError(false);
    setForm({
      mode: budget?.mode ?? 'shared',
      amount: known && known.amount > 0 ? String(known.amount) : '',
      members: Object.fromEntries(members.map((m) => [m.id, known?.members[m.id] ? String(known.members[m.id]) : ''])),
    });
  }

  const toAmount = (text: string) => Math.max(0, Number(text) || 0);
  const next: FamilyBudget | null = form && {
    mode: form.mode, currency, amount: toAmount(form.amount),
    members: {
      // Someone who joined and is not loaded here yet keeps the limit set on another device
      ...Object.fromEntries(Object.entries(budget?.currency === currency ? budget.members : {})
        .filter(([id]) => family.memberIds.includes(id) && !members.some((m) => m.id === id))),
      ...Object.fromEntries(members.map((m) => [m.id, toAmount(form.members[m.id] ?? '')] as const).filter(([, limit]) => limit > 0)),
    },
  };

  function save(value: FamilyBudget | null) {
    if (!family) return;
    const familyId = family.id;
    const previous = budget;
    dropRefresh();
    setSaveError(false);
    setForm(null);
    dispatch(setFamilyBudget({ familyId, budget: value }));
    // Not awaited: without a connection the write waits for it and would lock the form
    const attempt = ++attempts.current;
    saveFamilyBudget(familyId, value).catch(() => {
      if (attempt !== attempts.current) return;
      dispatch(setFamilyBudget({ familyId, budget: previous }));
      setSaveError(true);
    });
  }

  const input = 'min-h-11 w-28 shrink-0 rounded-xl border border-border bg-background px-3 text-right font-bold tabular-nums';

  return (
    <section id="family" className="scroll-mt-4 border-b border-border/30 pb-4" aria-label={t('familyLimit.title')}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-bold">{t('familyLimit.title')}</h2>
        {isOwner && (budget || form) && (
          <button type="button" aria-expanded={form !== null} onClick={() => (form ? setForm(null) : openForm())}
            className="min-h-11 shrink-0 rounded-xl px-3 text-sm font-bold text-primary hover:bg-primary/10">
            {t(form ? 'common.cancel' : 'budget.changeMode')}
          </button>
        )}
      </div>

      {saveError && <p role="alert" className="text-sm text-destructive">{t('budget.saveError')}</p>}

      {!form && budget && spending && (
        <div className="flex flex-col gap-2">
          <FamilyLimitView budget={budget} members={members} {...spending} />
          <FamilyLoadNotice failedMemberIds={spending.failedMemberIds} members={members} onRetry={() => setReload((n) => n + 1)} />
          <p className="text-xs text-muted-foreground">{t('familyLimit.what')}{!isOwner && ` ${t('familyLimit.setBy', { name: ownerName })}`}</p>
        </div>
      )}
      {!form && budget && !spending && <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>}
      {!form && !budget && (isOwner ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-muted-foreground">{t('familyLimit.empty')}</p>
          <button type="button" onClick={openForm} className="min-h-11 rounded-xl bg-primary/10 px-4 text-sm font-bold text-primary hover:bg-primary/15">{t('familyLimit.set')}</button>
        </div>
      ) : <p className="text-sm text-muted-foreground">{t('familyLimit.emptyMember', { name: ownerName })}</p>)}

      {form && next && (
        <form className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3" onSubmit={(e) => { e.preventDefault(); if (isLimitSet(next)) save(next); }}>
          <div className="flex gap-2" role="radiogroup" aria-label={t('familyLimit.title')}>
            {MODES.map((mode) => (
              <button key={mode} type="button" role="radio" aria-checked={form.mode === mode} onClick={() => setForm({ ...form, mode })}
                className={`min-h-11 flex-1 rounded-xl border px-3 py-2 text-sm font-semibold ${form.mode === mode ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground'}`}>
                {t(`familyLimit.${mode}`)}
              </button>
            ))}
          </div>
          {form.mode === 'shared' ? (
            <label className="flex items-center justify-between gap-3 text-sm font-semibold">
              {t('familyLimit.perMonth')} ({getCurrencySymbol(currency)})
              <input type="number" min="0" step="any" inputMode="decimal" placeholder="0" value={form.amount} onKeyDown={blockInvalidAmountKeys}
                onChange={(e) => setForm({ ...form, amount: e.target.value })} className={input} />
            </label>
          ) : (
            <>
              {members.map((m) => (
                <label key={m.id} className="flex items-center justify-between gap-3 text-sm font-semibold">
                  <span className="min-w-0 truncate">{m.name} ({getCurrencySymbol(currency)})</span>
                  <input type="number" min="0" step="any" inputMode="decimal" placeholder="0" value={form.members[m.id] ?? ''} onKeyDown={blockInvalidAmountKeys}
                    onChange={(e) => setForm({ ...form, members: { ...form.members, [m.id]: e.target.value } })} className={input} />
                </label>
              ))}
              <p className="text-xs text-muted-foreground">{t('familyLimit.perMemberHint')}</p>
            </>
          )}
          <button type="submit" disabled={!isLimitSet(next)} className="min-h-12 rounded-2xl bg-primary text-[15px] font-bold text-primary-foreground disabled:opacity-50">{t('familyLimit.save')}</button>
          {budget && <button type="button" onClick={() => save(null)} className="min-h-11 text-sm font-semibold text-destructive">{t('familyLimit.remove')}</button>}
        </form>
      )}
    </section>
  );
}
