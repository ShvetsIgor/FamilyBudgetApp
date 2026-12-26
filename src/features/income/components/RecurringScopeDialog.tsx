'use client';

import { useCallback, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { fetchIncomeTemplate } from '@/features/income/services/recurringIncomeService';
import { formatAmount } from '@/shared/utils/currency';
import { useT } from '@/shared/hooks/useT';
import type { Currency, SerializableIncome } from '@/shared/types';

/** `futureTemplateId` is set when the monthly template must change with the entry. */
export interface IncomeEditScope { futureTemplateId?: string }

interface Question {
  templateId: string;
  oldAmount: number;
  newAmount: number;
  currency: Currency;
  answer: (scope: IncomeEditScope | null) => void;
}

/**
 * Asks «only this one / this and future ones» when the amount of a monthly
 * income changes. `askScope` answers at once when there is nothing to ask and
 * returns null when the user closed the question, which cancels the save.
 */
export function useRecurringScope() {
  const t = useT();
  const [question, setQuestion] = useState<Question | null>(null);

  const askScope = useCallback(async (income: SerializableIncome, newAmount: number): Promise<IncomeEditScope | null> => {
    if (newAmount === income.amount) return {};
    const template = await fetchIncomeTemplate(income.userId, income);
    if (!template?.isActive || template.currency !== income.currency || template.amount === newAmount) return {};
    return new Promise((resolve) => {
      setQuestion({
        templateId: template.id, oldAmount: template.amount, newAmount, currency: template.currency, answer: resolve,
      });
    });
  }, []);

  function close(scope: IncomeEditScope | null) {
    question?.answer(scope);
    setQuestion(null);
  }

  const scopeDialog = (
    <Dialog.Root open={!!question} onOpenChange={(open) => { if (!open) close(null); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-60 bg-black/40" />
        <Dialog.Content className="fixed inset-x-0 bottom-0 z-65 mx-auto flex w-full max-w-[440px] flex-col gap-2 rounded-t-3xl bg-background p-6 pb-[max(env(safe-area-inset-bottom),24px)] lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2 lg:rounded-3xl">
          <Dialog.Title className="text-lg font-bold">{t('income.scopeTitle')}</Dialog.Title>
          <Dialog.Description className="mb-2 text-sm text-muted-foreground">
            {question && t('income.scopeText', {
              old: formatAmount(question.oldAmount, question.currency),
              new: formatAmount(question.newAmount, question.currency),
            })}
          </Dialog.Description>
          <button
            type="button"
            onClick={() => close({ futureTemplateId: question?.templateId })}
            className="min-h-12 rounded-2xl bg-primary px-4 text-sm font-bold text-primary-foreground"
          >
            {t('income.scopeFuture')}
          </button>
          <button
            type="button"
            onClick={() => close({})}
            className="min-h-12 rounded-2xl border border-border bg-card px-4 text-sm font-bold"
          >
            {t('income.scopeOne')}
          </button>
          <button type="button" onClick={() => close(null)} className="min-h-11 text-sm font-medium text-muted-foreground">
            {t('common.cancel')}
          </button>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );

  return { askScope, scopeDialog };
}
