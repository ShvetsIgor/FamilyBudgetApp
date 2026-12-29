'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAppSelector } from '@/store/store';
import { noteFirestoreDown } from '@/shared/utils/firestoreHealth';
import type { SerializableChatMessage } from '@/shared/types/message';
import { subscribeHistory } from '../services/messagesService';
import { MESSAGE_LIMIT } from './useChatMessages';

/** How many more messages one tap brings */
const STEP = 200;

interface Older { userId: string; limit: number; messages: SerializableChatMessage[]; answered: boolean }

export interface ChatHistory {
  messages: readonly SerializableChatMessage[];
  /** How many were asked for; 0 until earlier ones are wanted */
  limit: number;
  /** There may be earlier ones to ask for */
  hasEarlier: boolean;
  /** Asked for, but the server has not answered yet */
  waiting: boolean;
  failed: boolean;
  showEarlier: () => void;
}

/**
 * The newest messages are always in the store; earlier ones are read only when
 * asked for and stay on this screen, since open questions are looked for in the
 * store. One growing window instead of pages: it has no gap when a new message
 * pushes the newest ones along, and deletions reach it too.
 */
export function useChatHistory(initialLimit: number): ChatHistory {
  const userId = useAppSelector((s) => s.auth.user?.id);
  const newest = useAppSelector((s) => s.chat.messages);
  const [limit, setLimit] = useState(initialLimit);
  const [attempt, setAttempt] = useState(0);
  const [older, setOlder] = useState<Older | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!userId || limit === 0) return;
    return subscribeHistory(userId, limit, ({ messages, fromServer }) => {
      setOlder((shown) => {
        const same = shown?.userId === userId ? shown : null;
        // The device's own copy may hold less than what is already on screen
        const fewer = !fromServer && same && messages.length < same.messages.length;
        return {
          userId, limit, messages: fewer ? same.messages : messages,
          // A connection lost later does not take the answer back
          answered: fromServer || (same?.limit === limit && same.answered),
        };
      });
    }, (error) => {
      noteFirestoreDown(error);
      setFailed(true);
    });
  }, [userId, limit, attempt]);

  const showEarlier = useCallback(() => {
    // After a failure the same step again: the listener is gone
    if (failed) setAttempt((n) => n + 1);
    else setLimit((shown) => (shown || MESSAGE_LIMIT) + STEP);
    setFailed(false);
  }, [failed]);

  const mine = older?.userId === userId ? older : null;
  const waiting = limit > 0 && !failed && !(mine?.answered && mine.limit === limit);
  return {
    messages: mine && mine.messages.length >= newest.length ? mine.messages : newest,
    hasEarlier: failed || (mine ? mine.messages.length >= limit : newest.length >= MESSAGE_LIMIT),
    limit, waiting, failed, showEarlier,
  };
}
