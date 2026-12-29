'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import { saveBudget } from '@/features/budget/services/budgetService';
import { setBudgetLimit } from '@/features/budget/store/budgetSlice';
import { CategoryIcon } from '@/features/categories/components/CategoryIcon';
import { blockInvalidAmountKeys, formatAmount } from '@/shared/utils/currency';
import type { Currency } from '@/shared/types';

interface Row { catId: string; name: string; amount: number; color: string; icon: string }

/** More than this fold away; the chart keeps as many slices, the last being «everything else». */
export const MAX_SHOWN = 8;

/** Every category of the period, the small ones under one line that names their sum. In a one-month report, tapping one sets its monthly limit. */
export function ReportCategoryList({ rows, total, currency, showLimits }: {
  rows: Row[];
  total: number;
  currency: Currency;
  showLimits: boolean;
}) {
  const t = useT();
  const dispatch = useAppDispatch();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const limits = useAppSelector((s) => s.budget.limits);
  const categories = useAppSelector((s) => s.categories.expense);
  const [editing, setEditing] = useState<{ catId: string; value: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  // A row must not vanish under the finger that has just raised its limit
  const [edited, setEdited] = useState<string[]>([]);
  const isOver = (row: Row) => showLimits && (limits[row.catId] ?? 0) > 0 && row.amount - limits[row.catId] >= 0.005;
  // One folded row would save nothing, and one over its limit must not hide
  const folded = rows.length > MAX_SHOWN ? rows.slice(MAX_SHOWN - 1).filter((row) => !isOver(row) && !edited.includes(row.catId)) : [];
  const shown = open ? rows : rows.filter((row) => !folded.includes(row));

  function save() {
    if (!userId || !editing) return;
    const { catId, value } = editing;
    const previous = limits[catId] ?? 0;
    const limit = Math.max(0, parseFloat(value) || 0);
    setFailed(false);
    setEditing(null);
    setEdited((ids) => [...ids, catId]);
    dispatch(setBudgetLimit({ categoryId: catId, limit }));
    // Not awaited: offline the promise stays pending until the connection
    // returns. A refused write puts the old limit back.
    saveBudget(userId, catId, limit).catch(() => {
      dispatch(setBudgetLimit({ categoryId: catId, limit: previous }));
      setFailed(true);
    });
  }

  return (
    <div className="flex flex-col">
      {showLimits && <p className="mb-1 text-xs text-muted-foreground">{t('stats.editHint')}</p>}
      {failed && <p role="alert" className="mb-1 text-sm text-destructive">{t('budget.saveError')}</p>}
      {shown.map((row) => {
        const limit = showLimits ? (limits[row.catId] ?? 0) : 0;
        const over = isOver(row);
        const share = total > 0 ? (row.amount / total) * 100 : 0;
        const width = Math.min(100, limit > 0 ? (row.amount / limit) * 100 : share);
        // Deleted categories still appear here via monthlyStats (as 'Other');
        // setting a limit on them would only create an orphaned envelope
        const editable = showLimits && categories.some((c) => c.id === row.catId);
        const isEditing = editable && editing?.catId === row.catId;

        const content = (
          <>
            <span className="flex items-center gap-2">
              <CategoryIcon icon={row.icon} color={row.color} size="sm" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{row.name}</span>
              <span className="shrink-0 text-sm font-bold tabular-nums">{formatAmount(row.amount, currency)}</span>
              <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{share.toFixed(0)}%</span>
            </span>
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted">
              <span className="block h-full rounded-full" style={{ width: `${width}%`, background: over ? 'hsl(var(--destructive))' : row.color }} />
            </span>
            {limit > 0 && (
              <span className={`mt-1 block text-xs font-semibold ${over ? 'text-destructive' : 'text-muted-foreground'}`}>
                {over
                  ? t('stats.overLimit', { amount: formatAmount(row.amount - limit, currency), limit: formatAmount(limit, currency) })
                  : t('stats.ofLimit', { limit: formatAmount(limit, currency) })}
              </span>
            )}
          </>
        );

        return (
          <div key={row.catId} className="border-b border-border/40 py-2.5 last:border-0">
            {editable ? (
              <button
                type="button"
                aria-expanded={isEditing}
                className="block min-h-11 w-full text-left"
                onClick={() => {
                  setFailed(false);
                  setEditing(isEditing ? null : { catId: row.catId, value: limit > 0 ? String(limit) : '' });
                }}
              >
                {content}
              </button>
            ) : content}
            {isEditing && (
              <form className="mt-2 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
                <input
                  autoFocus
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  aria-label={t('stats.limitPlaceholder')}
                  placeholder={t('stats.limitPlaceholder')}
                  value={editing.value}
                  onChange={(e) => setEditing({ catId: row.catId, value: e.target.value })}
                  onKeyDown={blockInvalidAmountKeys}
                  className="min-h-11 min-w-0 basis-full rounded-xl border border-border bg-background px-3 text-base outline-hidden focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
                <button type="submit" className="min-h-11 flex-1 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground">
                  {t('stats.save')}
                </button>
                <button type="button" onClick={() => setEditing(null)} className="min-h-11 flex-1 rounded-xl border border-border px-3 text-sm font-semibold text-muted-foreground">
                  {t('common.cancel')}
                </button>
              </form>
            )}
          </div>
        );
      })}
      {folded.length > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => { setOpen(!open); if (open) setEdited([]); }}
          className="flex min-h-12 w-full items-center gap-2 pt-1 text-left text-sm font-bold text-primary"
        >
          <span className="min-w-0 flex-1 truncate">{open ? t('stats.collapse') : t('stats.moreCategories', { n: folded.length })}</span>
          {!open && <span className="shrink-0 tabular-nums">{formatAmount(folded.reduce((sum, row) => sum + row.amount, 0), currency)}</span>}
          <ChevronDown size={18} strokeWidth={2.4} className={open ? 'rotate-180' : ''} aria-hidden />
        </button>
      )}
    </div>
  );
}
