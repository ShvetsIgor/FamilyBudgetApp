'use client';

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

const offsetIn = (root: HTMLElement, el: Element) => el.getBoundingClientRect().top - root.getBoundingClientRect().top;

/** The first message not scrolled out above; they lie in order, so half of the rest is skipped at a time. */
function firstVisible(root: HTMLElement, scroller: HTMLElement): HTMLElement | undefined {
  const all = root.querySelectorAll<HTMLElement>('[data-message]');
  const top = scroller.getBoundingClientRect().top;
  let from = 0;
  let to = all.length;
  while (from < to) {
    const middle = (from + to) >> 1;
    if (all[middle].getBoundingClientRect().bottom > top) to = middle;
    else from = middle + 1;
  }
  return all[from];
}

/**
 * Keeps the message being read where it is when the list above it changes:
 * Safari has no scroll anchoring, and no browser anchors at the very top, where
 * earlier messages are asked for. Positions are kept within the list, so a
 * scroll under way is not disturbed. Starts at `startAt` once it is shown, or at
 * `otherwise` when `settled` says that it will not come any more.
 */
export function useKeptPlace(rootRef: RefObject<HTMLElement | null>, startAt: string | null, otherwise: string | null, settled: boolean) {
  const place = useRef<{ id: string; offset: number; scrolled: number } | null>(null);
  const start = useRef(startAt);

  // On every render: any of them may have changed the list
  useLayoutEffect(() => {
    const root = rootRef.current;
    const scroller = root?.closest('main');
    if (!root || !scroller) return;
    const find = (id: string) => root.querySelector(`[data-message="${CSS.escape(id)}"]`);
    const wanted = start.current && (find(start.current) ?? (settled && otherwise ? find(otherwise) : null));
    if (wanted) {
      const box = wanted.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      scroller.scrollTop += box.top - view.top - (view.height - box.height) / 2;
    } else if (place.current) {
      const same = find(place.current.id);
      const moved = same ? offsetIn(root, same) - place.current.offset : 0;
      // A list that got shorter near its end was already pulled back by the browser
      const atEnd = scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1;
      const pulled = atEnd ? Math.max(0, place.current.scrolled - scroller.scrollTop) : 0;
      if (moved !== 0) scroller.scrollTop += moved + pulled;
    }
    if (wanted || settled) start.current = null;
    const first = firstVisible(root, scroller);
    place.current = first ? { id: first.dataset.message!, offset: offsetIn(root, first), scrolled: scroller.scrollTop } : null;
  });

  useEffect(() => {
    const scroller = rootRef.current?.closest('main');
    if (!scroller) return;
    const onScroll = () => {
      const root = rootRef.current;
      const first = root && firstVisible(root, scroller);
      if (first) place.current = { id: first.dataset.message!, offset: offsetIn(root, first), scrolled: scroller.scrollTop };
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  });
}
