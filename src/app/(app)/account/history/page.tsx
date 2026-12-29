'use client';

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { format, isToday, isYesterday, parseISO } from 'date-fns';
import { formatDayMonth } from '@/shared/utils/yearlessDate';
import { useAppSelector } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { cn } from '@/shared/utils/cn';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import { DateChip } from '@/features/chat/components/DateChip';
import { BotBubble, BotCardBubble } from '@/features/chat/components/BotBubble';
import { UserBubble } from '@/features/chat/components/UserBubble';
import { MESSAGE_LIMIT } from '@/features/chat/hooks/useChatMessages';
import { cardsUnderTheirItems } from '@/features/chat/services/listOrder';
import { useChatHistory } from '@/features/chat/hooks/useChatHistory';
import { useKeptPlace } from '@/features/chat/hooks/useKeptPlace';
import { useCardCatalog } from '@/features/chat/hooks/useCardCatalog';
import { liveCardData } from '@/features/chat/services/liveCard';
import { SavedCard } from '@/features/chat/components/BotCard/SavedCard';
import type { SerializableChatMessage } from '@/shared/types/message';

const entryOf = (message: SerializableChatMessage) => message.expenseId ?? message.incomeId;

/**
 * Where the reader was when a card was opened: how many messages were shown,
 * which one was tapped, and one next to it, since the entry may be deleted there.
 */
function leftAt(): { limit: number; id: string | null; near: string | null } {
  if (typeof window === 'undefined') return { limit: 0, id: null, near: null };
  const query = new URLSearchParams(window.location.search);
  const limit = Number(query.get('show'));
  return { limit: Number.isInteger(limit) && limit > MESSAGE_LIMIT && limit <= 10_000 ? limit : 0, id: query.get('at'), near: query.get('near') };
}

/** The conversation as it was, to read. Questions are answered on Home. */
export default function ChatHistoryPage() {
  const t = useT();
  const locale = useDateFnsLocale();
  const router = useRouter();
  const isOffline = useAppSelector((s) => s.ui.isOffline);
  const [start] = useState(leftAt);
  const { messages, limit, hasEarlier, waiting, failed, showEarlier } = useChatHistory(start.limit);
  const rootRef = useRef<HTMLDivElement>(null);
  useKeptPlace(rootRef, start.id, start.near, !waiting);
  const status = useAppSelector((s) => s.chat.status);
  const catalog = useCardCatalog(messages, true);

  const days = useMemo(() => {
    const map = new Map<string, SerializableChatMessage[]>();
    for (const message of cardsUnderTheirItems(messages)) {
      if (message.card?.kind === 'morning' || message.card?.kind === 'weekly') continue;
      const day = toLocalDateKey(message.createdAt);
      map.set(day, [...(map.get(day) ?? []), message]);
    }
    return [...map];
  }, [messages]);

  function dayLabel(day: string) {
    const date = parseISO(day);
    return isToday(date) ? t('common.today') : isYesterday(date) ? t('common.yesterday') : formatDayMonth(date, locale);
  }

  function open(path: string, card: SerializableChatMessage) {
    // Deleting an entry takes its card and the message it was typed in along
    const shown = days.flatMap(([, items]) => items);
    const index = shown.indexOf(card);
    const other = (message: SerializableChatMessage) => entryOf(message) !== entryOf(card);
    const near = shown.slice(index + 1).find(other) ?? shown.slice(0, index).findLast(other);
    // In the address, so that only the way back finds it, a reload included
    window.history.replaceState(null, '', `/account/history?${new URLSearchParams({ show: String(limit), at: card.id, near: near?.id ?? '' })}`);
    router.push(path);
  }

  if (days.length === 0 && !hasEarlier && !waiting) {
    return <p className="px-8 py-14 text-center text-sm text-muted-foreground">{status === 'ready' ? t('home.historyEmpty') : t('common.loading')}</p>;
  }

  return (
    // `useKeptPlace` does the anchoring; Chrome would do it a second time
    <div ref={rootRef} className="pb-8 [overflow-anchor:none]">
      <p className="px-4 pt-3 text-center text-xs text-muted-foreground">{t('home.historyHint')}</p>
      {(hasEarlier || waiting) && (
        <div className="flex flex-col items-center px-4 pt-2 text-center" aria-live="polite">
          {failed && <p className="text-[13px] text-destructive">{t('home.earlierFailed')}</p>}
          {waiting && isOffline && <p className="text-[13px] text-muted-foreground">{t('home.earlierOffline')}</p>}
          {/* One button all along: replacing it would drop the keyboard focus */}
          <button
            type="button" aria-disabled={waiting} onClick={waiting ? undefined : showEarlier}
            className={cn('min-h-11 rounded-full px-5 text-sm font-semibold', waiting ? 'text-muted-foreground' : 'text-primary active:opacity-70')}
          >
            {t(failed ? 'common.retry' : waiting && !isOffline ? 'common.loading' : 'home.showEarlier')}
          </button>
        </div>
      )}
      {days.map(([day, items]) => (
        <div key={day}>
          <DateChip label={dayLabel(day)} />
          {items.map((message) => {
            const time = format(parseISO(message.createdAt), 'HH:mm');
            if (message.kind === 'user') {
              return <div key={message.id} data-message={message.id}><UserBubble text={message.text} time={time} derived={!!message.derivedFrom} /></div>;
            }
            if (message.card?.kind === 'saved') {
              const d = liveCardData(message.card.data as Record<string, unknown>, catalog, message.updatedAt);
              const category = d.catName as string | null | undefined;
              const title = d.title as string;
              const path = d.expenseId ? `/expenses/${d.expenseId as string}` : d.incomeId ? `/income/${d.incomeId as string}` : null;
              return (
                <div key={message.id} data-message={message.id}><BotCardBubble>
                  <SavedCard
                    icon={d.icon as string} color={d.color as string}
                    title={category && category !== title ? `${title} · ${t.cat(category)}` : t.cat(title)}
                    hint={d.hint as string | undefined}
                    amount={d.amount as number} currency={d.currency as string}
                    isIncome={d.isIncome === true} edited={d.edited === true}
                    onOpen={path ? () => open(path, message) : undefined}
                  />
                </BotCardBubble></div>
              );
            }
            return <div key={message.id} data-message={message.id}><BotBubble text={message.text} time={time} /></div>;
          })}
        </div>
      ))}
    </div>
  );
}
