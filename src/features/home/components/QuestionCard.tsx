'use client';

import { useId } from 'react';
import { Clock, LayoutGrid, Scissors, X } from 'lucide-react';
import { StickerIcon } from '@/features/categories/components/CategoryIcon';
import { useT } from '@/shared/hooks/useT';
import { haptic } from '@/shared/utils/haptics';
import { cn } from '@/shared/utils/cn';

export interface QuestionChip { id: string; name: string; icon: string; color: string }

interface QuestionCardProps {
  title: string;
  /** Apart from the title, so a long name never cuts it off */
  amount?: string;
  hint: string;
  failed?: boolean;
  /** Questions waiting behind this one */
  more: number;
  busy: boolean;
  chips?: QuestionChip[];
  /** This merchant is usually split, so that is the answer to offer first */
  splitFirst?: boolean;
  /** The single thing to do: retry, or open the receipt */
  primary?: { label: string; onClick: () => void };
  onChip?: (chip: QuestionChip) => void;
  onCategories?: () => void;
  onSplit?: () => void;
  onLater?: () => void;
  onDismiss: () => void;
}

const QUIET = 'inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-muted-foreground active:opacity-60';
const DOOR = 'flex min-h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-2xl border px-2 text-sm font-bold active:opacity-70';

/** One question at a time, right above the keyboard; it goes away once answered. */
export function QuestionCard({
  title, amount, hint, failed, more, busy, chips = [], splitFirst, primary,
  onChip, onCategories, onSplit, onLater, onDismiss,
}: QuestionCardProps) {
  const t = useT();
  const titleId = useId();
  const splitButton = (className: string) => onSplit && (
    <button type="button" className={className} onClick={onSplit}><Scissors size={16} />{t('chat.clarify.split')}</button>
  );
  const categoryButton = (className: string) => onCategories && (
    <button type="button" className={className} onClick={onCategories}><LayoutGrid size={16} />{t('chat.clarify.all')}</button>
  );
  const laterButton = onLater && (
    <button type="button" className={QUIET} onClick={onLater}><Clock size={15} />{t('chat.clarify.defer')}</button>
  );

  return (
    <section aria-labelledby={titleId} data-testid="home-question"
      className="fb-sheet-enter mx-3 mt-2 shrink-0 rounded-2xl border border-primary bg-card px-3.5 pb-1">
      {/* Disabled as a whole: while a save runs, a tap would be ignored */}
      <fieldset disabled={busy} aria-busy={busy} className={cn('m-0 min-w-0 border-0 p-0 transition-opacity', busy && 'opacity-55')}>
        <div className="-mr-2.5 flex items-center gap-2">
          <p id={titleId} className="flex min-w-0 flex-1 gap-2 pt-1 text-base font-bold">
            <span className="truncate">{title}</span>
            {amount && <span className="shrink-0 tabular-nums">{amount}</span>}
          </p>
          {more > 0 && <span className="shrink-0 text-xs text-muted-foreground">{t('home.more', { n: more })}</span>}
          <button type="button" onClick={onDismiss} aria-label={t('home.dismiss')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground active:opacity-60">
            <X size={19} />
          </button>
        </div>
        <p role={failed ? 'alert' : undefined} className={cn('-mt-1 mb-2.5 whitespace-pre-line text-[13px]', failed ? 'font-semibold text-destructive' : 'text-muted-foreground')}>{hint}</p>

        {primary ? (
          <button type="button" onClick={primary.onClick}
            className="mb-2.5 min-h-12 w-full rounded-2xl bg-primary px-4 text-sm font-bold text-primary-foreground active:opacity-80">
            {primary.label}
          </button>
        ) : chips.length > 0 ? (
          <>
            <div className="flex flex-wrap gap-2">
              {chips.map((chip) => (
                <button key={chip.id} type="button" onClick={() => { haptic('tap'); onChip?.(chip); }}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-background py-1 pl-2.5 pr-3.5 text-sm font-bold active:opacity-70">
                  <StickerIcon icon={chip.icon} color={chip.color} className="h-5 w-5" />
                  {t.cat(chip.name)}
                </button>
              ))}
            </div>
            <div className="-mx-2 mt-1 flex flex-wrap">{categoryButton(QUIET)}{splitButton(QUIET)}{laterButton}</div>
          </>
        ) : (
          <>
            <div className="flex gap-2">
              {splitFirst && splitButton(cn(DOOR, 'border-primary bg-primary/10 text-primary'))}
              {categoryButton(cn(DOOR, 'border-border bg-background'))}
              {!splitFirst && splitButton(cn(DOOR, 'border-border bg-background'))}
            </div>
            <div className={cn('flex justify-center', !laterButton && 'h-2.5')}>{laterButton}</div>
          </>
        )}
      </fieldset>
    </section>
  );
}
