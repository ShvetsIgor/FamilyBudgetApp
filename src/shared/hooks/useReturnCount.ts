import { useEffect, useRef, useState } from 'react';

/** Switching between two apps should not read everything again each time. */
const MIN_INTERVAL_MS = 15_000;

/**
 * Grows when the person comes back to the app or the connection returns: put
 * it among an effect's dependencies to read again what others may have changed.
 */
export function useReturnCount(active: boolean): number {
  const [count, setCount] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    if (!active) return;
    last.current = Date.now();
    const again = () => { last.current = Date.now(); setCount((n) => n + 1); };
    const onReturn = () => {
      if (document.visibilityState === 'visible' && Date.now() - last.current > MIN_INTERVAL_MS) again();
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('pageshow', onReturn);
    window.addEventListener('online', again);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('pageshow', onReturn);
      window.removeEventListener('online', again);
    };
  }, [active]);
  return count;
}
