'use client';

import { useMemo } from 'react';
import { useAppSelector } from '@/store/store';
import { useClock } from '@/shared/hooks/useClock';
import { openQuestions } from '../openQuestions';

export function useOpenQuestionCount(): number {
  const messages = useAppSelector((s) => s.chat.messages);
  const clock = useClock();
  return useMemo(() => openQuestions(messages, clock).length, [messages, clock]);
}
