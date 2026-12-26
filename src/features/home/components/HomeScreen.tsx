'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { Composer } from '@/features/chat/components/Composer';
import { useT } from '@/shared/hooks/useT';
import type { RecentDay } from '../recentDays';
import { RecentList } from './RecentList';

interface HomeScreenProps {
  summary: React.ReactNode;
  days: RecentDay[];
  now: Date;
  /** The entries are in, so an empty list really means «nothing yet» */
  loaded: boolean;
  loadFailed: boolean;
  onReload: () => void;
  /** The question waiting for an answer, already built */
  question: React.ReactNode;
  /** What is being read or saved right now */
  progress: string | null;
  notice: { id: string; text: string } | null;
  /** Text to put back into the line; a new key replaces what is there */
  prefill: { key: number; text: string } | null;
  undo: { key: string; text: string; onClose: () => void } | null;
  onUndo: () => void;
  disabled: boolean;
  onSend: (text: string) => void;
  onPhoto: (file: File) => void;
  onPlus: () => void;
}

/**
 * The phone's main screen: what is left, what was recorded, a line to type in.
 * The bot has no screen of its own — it asks right above that line and leaves.
 */
export function HomeScreen({
  summary, days, now, loaded, loadFailed, onReload, question, progress, notice, prefill, undo, onUndo,
  disabled, onSend, onPhoto, onPlus,
}: HomeScreenProps) {
  const t = useT();
  const [closedNotice, setClosedNotice] = useState<string | null>(null);
  const shownNotice = notice && notice.id !== closedNotice && !progress ? notice : null;
  const example = t('chat.emptyExample');

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground">
      {summary}
      <div className="min-h-0 flex-1 overflow-y-auto pb-2">
        {loadFailed && (
          <div role="alert" className="flex items-center justify-between gap-2 px-4 text-sm">
            <span>{t('home.loadFailed')}</span>
            <button type="button" onClick={onReload} className="min-h-11 shrink-0 px-2 font-bold text-primary">{t('chat.recovery.retry')}</button>
          </div>
        )}
        {days.length > 0 ? <RecentList days={days} now={now} /> : loaded && !question && (
          <div className="px-8 py-9 text-center">
            <p className="text-base font-bold">{t('chat.emptyTitle')}</p>
            <p className="mb-3.5 mt-1.5 text-sm text-muted-foreground">{t('chat.emptyHint')}</p>
            <button type="button" disabled={disabled} onClick={() => onSend(example)}
              className="min-h-11 rounded-full border border-border bg-card px-4 text-sm font-bold active:opacity-70 disabled:opacity-50">
              {example}
            </button>
          </div>
        )}
      </div>

      {shownNotice && (
        <div role="status" className="mx-3 mt-2 shrink-0 rounded-2xl border border-border bg-card pl-3.5">
          <div className="flex items-start">
            <p className="min-w-0 flex-1 whitespace-pre-line py-3 text-sm">{shownNotice.text}</p>
            <button type="button" onClick={() => setClosedNotice(shownNotice.id)} aria-label={t('common.close')}
              className="flex h-11 w-11 shrink-0 items-center justify-center text-muted-foreground"><X size={18} /></button>
          </div>
        </div>
      )}
      {/* With a question waiting too: a wrong tap must not lose its way back */}
      {undo && !progress && (
        <div role="status" className="mx-3 mt-2 flex min-h-12 shrink-0 items-center rounded-2xl bg-foreground pl-4 text-sm text-background">
          <span className="line-clamp-2 min-w-0 flex-1 py-1.5">{undo.text}</span>
          <button type="button" onClick={onUndo} className="min-h-11 shrink-0 px-3 font-bold">{t('chat.clarify.undo')}</button>
          <button type="button" onClick={undo.onClose} aria-label={t('common.close')} className="flex h-11 w-10 shrink-0 items-center justify-center opacity-70"><X size={17} /></button>
        </div>
      )}
      {question}
      {progress && !question && (
        <p role="status" className="mx-4 mt-2 flex min-h-9 shrink-0 items-center gap-2 text-sm text-muted-foreground">
          <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span className="truncate">{progress}</span>
        </p>
      )}
      <Composer
        key={prefill?.key ?? 0}
        initialValue={prefill?.text}
        examples={question || undo ? undefined : [example, t('chat.help.tip12.example')]}
        onSend={onSend} onPhoto={onPhoto} onPlus={onPlus} disabled={disabled}
      />
    </div>
  );
}
