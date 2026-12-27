'use client';

import { useMemo } from 'react';
import { useAppSelector } from '@/store/store';
import { useClock } from '@/shared/hooks/useClock';
import { openQuestions, waitingMessages } from '../openQuestions';

export function useOpenQuestionCount(): number {
  const messages = useAppSelector((s) => s.chat.messages);
  const offline = useAppSelector((s) => s.ui.isOffline);
  const clock = useClock();
  // With a connection they are read as soon as Home opens, and then something is asked
  return useMemo(() => openQuestions(messages, clock).length + (offline ? 0 : waitingMessages(messages, clock).length),
    [messages, clock, offline]);
}
