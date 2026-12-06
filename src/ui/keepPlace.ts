import { effect, type ReadonlySignal } from '@preact/signals';
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

interface Before {
  tops: Map<string, number>;
  scrollTop: number;
}

/**
 * When `source` changes, the page stays where it was: the first item on screen (`items(root)`, by
 * key) that moved at most one place keeps its place, so a row moving far (a song played again,
 * to the top of Recently played) just leaves, and the rows after it close the gap. The browser's
 * scroll anchoring is off for the page: it scrolled after the moved row (Preact moves a row with
 * moveBefore, which keeps the tapped button focused, and the browser keeps the focused one in view).
 */
export function useKeepPlace(root: RefObject<HTMLElement | null>, source: ReadonlySignal<unknown>, items: (root: HTMLElement) => { el: HTMLElement; key: string }[]): void {
  const before = useRef<Before | null>(null);
  const scroller = () => root.current?.closest<HTMLElement>('.screen') ?? null;
  // Read before the list renders anew: a plain effect runs as the signal changes, the render
  // (and useSignalEffect) later.
  useEffect(() => {
    const s = scroller();
    s?.style.setProperty('overflow-anchor', 'none');
    const stop = effect(() => {
      void source.value;
      const r = root.current;
      before.current = r && s ? { tops: tops(items(r)), scrollTop: s.scrollTop } : null;
    });
    return () => {
      stop();
      s?.style.removeProperty('overflow-anchor');
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `items` is a module function; the signal and ref are for good
  }, []);
  useLayoutEffect(() => {
    const was = before.current;
    const r = root.current;
    const s = scroller();
    before.current = null;
    if (!was || !r || !s) return;
    s.scrollTop = was.scrollTop;
    for (const it of items(r)) {
      const old = was.tops.get(it.key);
      const top = it.el.getBoundingClientRect().top;
      if (old === undefined || Math.abs(top - old) > it.el.offsetHeight) continue;
      s.scrollTop += top - old;
      return;
    }
  });
}

/** Where each item on screen is, by key (a hidden page's are all 0 wide: none). */
function tops(list: { el: HTMLElement; key: string }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of list) {
    const r = it.el.getBoundingClientRect();
    if (r.width > 0 && r.bottom > 0 && r.top < innerHeight) m.set(it.key, r.top);
  }
  return m;
}
