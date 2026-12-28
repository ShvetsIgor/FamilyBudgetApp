import { useEffect } from 'react';

/** Where the iPhone starts its own «back» gesture. */
const EDGE_PX = 20;

/**
 * While a sheet lies over a form, the iPhone's swipe from the left edge would
 * not close the sheet: it leaves the whole form, with everything typed into it.
 * The sheet has its own way back, so the gesture is held off meanwhile.
 */
export function useHoldBackSwipe(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const hold = (event: TouchEvent) => {
      if (event.touches.length === 1 && event.touches[0].clientX < EDGE_PX && event.cancelable) event.preventDefault();
    };
    document.addEventListener('touchstart', hold, { passive: false });
    return () => document.removeEventListener('touchstart', hold);
  }, [active]);
}
