'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReadSource } from '@/shared/services/readSource';

/**
 * Reads a month once per visit; `load` puts it in the store. What only this
 * device holds is shown too, but as «not loaded»: it may lack entries. The
 * outcome is kept per month, so replies may arrive in any order.
 */
export function useMonthLoad(
  userId: string | undefined,
  month: string | null,
  load: (userId: string, month: string, source: ReadSource) => Promise<void>,
) {
  const [outcome, setOutcome] = useState<Record<string, 'ready' | 'failed' | undefined>>({});
  const [attempt, setAttempt] = useState(0);
  const requested = useRef(new Set<string>());
  const key = userId && month ? `${userId}|${month}` : null;

  useEffect(() => {
    if (!key || !userId || !month || requested.current.has(key)) return;
    requested.current.add(key);
    load(userId, month, 'server')
      .then(() => setOutcome((all) => ({ ...all, [key]: 'ready' })))
      .catch(async () => {
        await load(userId, month, 'cache').catch(() => {});
        requested.current.delete(key);
        // What an earlier read brought is still worth showing
        setOutcome((all) => ({ ...all, [key]: all[key] === 'ready' ? 'ready' : 'failed' }));
      });
  }, [key, userId, month, load, attempt]);

  // Read without a connection, a month holds only what this device had seen
  useEffect(() => {
    const onOnline = () => { requested.current.clear(); setAttempt((n) => n + 1); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  const retry = useCallback(() => {
    if (key) setOutcome((all) => ({ ...all, [key]: undefined }));
    setAttempt((n) => n + 1);
  }, [key]);

  return { loading: !!key && !outcome[key], failed: !!key && outcome[key] === 'failed', retry };
}
