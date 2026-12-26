'use client';

import { useEffect, useState } from 'react';

/** The current time as state: reading Date.now() during render would be impure. */
export function useClock(intervalMs = 15_000): number {
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setClock(Date.now());
    const id = setInterval(tick, intervalMs);
    // Timers sleep with the phone; the day may have changed since
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [intervalMs]);
  return clock;
}
