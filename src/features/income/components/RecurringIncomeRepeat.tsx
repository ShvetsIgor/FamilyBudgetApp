'use client';

import { useEffect, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { useAppSelector } from '@/store/store';
import {
  fetchIncomeTemplate, fetchRecurringIncome, setRecurringIncomeActive, setRecurringIncomeAmount,
  type RecurringIncomeItem,
} from '@/features/income/services/recurringIncomeService';
import { formatAmount } from '@/shared/utils/currency';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { useT } from '@/shared/hooks/useT';
import type { SerializableIncome } from '@/shared/types';

interface RowProps {
  title: string;
  template: RecurringIncomeItem;
  /** Offered to future months when the template still holds another amount. */
  entryAmount?: number;
  onChange: (template: RecurringIncomeItem) => void;
}

function RepeatRow({ title, template, entryAmount, onChange }: RowProps) {
  const t = useT();
  const locale = useDateFnsLocale();
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<RecurringIncomeItem>) {
    if (busy) return;
    setBusy(true);
    try { onChange(await action()); } catch { window.alert(t('common.error')); }
    setBusy(false);
  }

  const useAmount = template.isActive && entryAmount !== undefined && entryAmount !== template.amount ? entryAmount : null;

  return (
    <div className="flex flex-col gap-1 px-4 py-3">
      <p className="text-sm font-bold">{title}</p>
      <p className="text-sm text-muted-foreground">
        {template.isActive
          ? t('income.repeatNext', {
              date: format(parseISO(template.nextDueDate), 'd MMMM', { locale }),
              amount: formatAmount(template.amount, template.currency),
            })
          : t('income.repeatOff')}
      </p>
      <div className="flex flex-wrap gap-x-5">
        {useAmount !== null && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(async () => {
              await setRecurringIncomeAmount(template.userId, template.id, useAmount);
              return { ...template, amount: useAmount };
            })}
            className="min-h-11 text-sm font-bold text-primary disabled:opacity-50"
          >
            {t('income.repeatUseAmount', { amount: formatAmount(useAmount, template.currency) })}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => run(() => setRecurringIncomeActive(template.userId, template, !template.isActive))}
          className={`min-h-11 text-sm font-bold disabled:opacity-50 ${template.isActive ? 'text-destructive' : 'text-primary'}`}
        >
          {t(template.isActive ? 'income.repeatStop' : 'income.repeatStart')}
        </button>
      </div>
    </div>
  );
}

/** On an entry: what will be added next month, and the way to change or stop it. */
export function RecurringIncomeRepeat({ income }: { income: SerializableIncome }) {
  const t = useT();
  const [template, setTemplate] = useState<RecurringIncomeItem | null>(null);

  useEffect(() => {
    let active = true;
    fetchIncomeTemplate(income.userId, income)
      .then((found) => { if (active) setTemplate(found); })
      .catch(() => {});
    return () => { active = false; };
  }, [income]);

  if (!template) return null;
  return (
    <div className="rounded-2xl border border-border bg-card">
      <RepeatRow
        title={t('income.repeatsMonthly')}
        template={template}
        entryAmount={template.currency === income.currency ? income.amount : undefined}
        onChange={setTemplate}
      />
    </div>
  );
}

/**
 * On the income list: every active repeat, including one whose entry was
 * deleted or has not been added yet — those have no entry to open. A repeat
 * stopped here stays until the screen is left, so it can be switched back on.
 */
export function RecurringIncomeSection() {
  const t = useT();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const categories = useAppSelector((s) => s.categories.income);
  const [templates, setTemplates] = useState<RecurringIncomeItem[]>([]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    fetchRecurringIncome(userId)
      .then((list) => { if (active) setTemplates(list.filter((item) => item.isActive)); })
      .catch(() => {});
    return () => { active = false; };
  }, [userId]);

  if (templates.length === 0) return null;
  return (
    <section className="px-4 pb-4 pt-2 lg:px-0">
      <h2 className="mb-2 text-xs font-bold text-muted-foreground">{t('income.repeatSection')}</h2>
      <div className="divide-y divide-border rounded-2xl border border-border bg-card">
        {templates.map((template) => (
          <RepeatRow
            key={template.id}
            title={t.cat(categories.find((category) => category.id === template.categoryId)?.name ?? template.name)}
            template={template}
            onChange={(next) => setTemplates((list) => list.map((item) => (item.id === next.id ? next : item)))}
          />
        ))}
      </div>
    </section>
  );
}
