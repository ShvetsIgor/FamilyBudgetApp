'use client';

import { useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { format, isToday, isYesterday, parseISO } from 'date-fns';
import { formatDayMonth } from '@/shared/utils/yearlessDate';
import { useAppSelector } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { toLocalDateKey } from '@/shared/utils/dateKey';
import { DateChip } from '@/features/chat/components/DateChip';
import { BotBubble, BotCardBubble } from '@/features/chat/components/BotBubble';
import { UserBubble } from '@/features/chat/components/UserBubble';
import { cardsUnderTheirItems } from '@/features/chat/services/listOrder';
import { useCardCatalog } from '@/features/chat/hooks/useCardCatalog';
import { liveCardData } from '@/features/chat/services/liveCard';
import { SavedCard } from '@/features/chat/components/BotCard/SavedCard';
import type { SerializableChatMessage } from '@/shared/types/message';

/** The conversation as it was, to read. Questions are answered on Home. */
export default function ChatHistoryPage() {
  const t = useT();
  const locale = useDateFnsLocale();
  const router = useRouter();
  const messages = useAppSelector((s) => s.chat.messages);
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

  if (days.length === 0) {
    return <p className="px-8 py-14 text-center text-sm text-muted-foreground">{status === 'ready' ? t('home.historyEmpty') : t('common.loading')}</p>;
  }

  return (
    <div className="pb-8">
      <p className="px-4 pt-3 text-center text-xs text-muted-foreground">{t('home.historyHint')}</p>
      {days.map(([day, items]) => (
        <div key={day}>
          <DateChip label={dayLabel(day)} />
          {items.map((message) => {
            const time = format(parseISO(message.createdAt), 'HH:mm');
            if (message.kind === 'user') {
              return <UserBubble key={message.id} text={message.text} time={time} derived={!!message.derivedFrom} />;
            }
            if (message.card?.kind === 'saved') {
              const d = liveCardData(message.card.data as Record<string, unknown>, catalog, message.updatedAt);
              const category = d.catName as string | null | undefined;
              const title = d.title as string;
              const path = d.expenseId ? `/expenses/${d.expenseId as string}` : d.incomeId ? `/income/${d.incomeId as string}` : null;
              return (
                <BotCardBubble key={message.id}>
                  <SavedCard
                    icon={d.icon as string} color={d.color as string}
                    title={category && category !== title ? `${title} · ${t.cat(category)}` : t.cat(title)}
                    hint={d.hint as string | undefined}
                    amount={d.amount as number} currency={d.currency as string}
                    isIncome={d.isIncome === true} edited={d.edited === true}
                    onOpen={path ? () => router.push(path) : undefined}
                  />
                </BotCardBubble>
              );
            }
            return <BotBubble key={message.id} text={message.text} time={time} />;
          })}
        </div>
      ))}
    </div>
  );
}
