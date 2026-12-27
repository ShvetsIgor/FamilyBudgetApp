'use client';

import { useT } from '@/shared/hooks/useT';
import { formatAmount } from '@/shared/utils/currency';
import { formatCurrencyTotals } from '@/shared/utils/currencyTotals';
import { familyLimitRows } from '../utils/familyLimit';
import { buildMemberColorMap } from '../utils/memberColors';
import type { Currency, FamilyBudget, UserProfile } from '@/shared/types';

interface FamilyLimitViewProps {
  budget: FamilyBudget;
  members: UserProfile[];
  expenses: { memberId: string; amount: number; currency: Currency }[];
  /** Their spending is unknown, which is not the same as zero */
  failedMemberIds: string[];
}

/** This month's shared spending against the family limit: one bar, or one per member. */
export function FamilyLimitView({ budget, members, expenses, failedMemberIds }: FamilyLimitViewProps) {
  const t = useT();
  const { rows, others } = familyLimitRows(budget, members.map((m) => m.id), expenses);
  const colors = buildMemberColorMap(members);
  const money = (amount: number) => formatAmount(amount, budget.currency);

  return (
    <div className="flex flex-col gap-3" data-testid="family-limit">
      {rows.map(({ memberId, spent, limit }) => {
        const name = memberId ? members.find((m) => m.id === memberId)?.name ?? '—' : t('familyLimit.shared');
        const unknown = memberId ? failedMemberIds.includes(memberId) : failedMemberIds.length > 0;
        const left = limit - spent;
        const pct = limit > 0 ? Math.min(100, Math.round((spent / limit) * 100)) : 0;
        return (
          <div key={memberId ?? 'shared'}>
            <div className="flex items-center gap-2 text-sm">
              {memberId && <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colors[memberId] }} />}
              <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
              <span className="shrink-0 font-bold tabular-nums">
                {limit > 0 ? t('familyLimit.of', { spent: unknown ? '—' : money(spent), limit: money(limit) }) : unknown ? '—' : money(spent)}
              </span>
            </div>
            {!unknown && limit > 0 && (
              <>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={name}
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                  <div className="h-full rounded-full" style={{ width: `${pct}%`, background: pct > 85 ? 'hsl(var(--destructive))' : 'hsl(var(--foreground))' }} />
                </div>
                <p className={`mt-1 text-xs ${left < 0 ? 'font-semibold text-destructive' : 'text-muted-foreground'}`}>
                  {t(left < 0 ? 'budget.overspent' : 'budget.left')} {money(Math.abs(left))}
                </p>
              </>
            )}
            {limit === 0 && <p className="text-xs text-muted-foreground">{t('familyLimit.none')}</p>}
          </div>
        );
      })}
      {others.length > 0 && (
        <p className="text-xs text-muted-foreground">{t('familyLimit.otherCurrencies')} {formatCurrencyTotals(others, { fallback: budget.currency })}</p>
      )}
    </div>
  );
}
