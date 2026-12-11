import { effect, type ReadonlySignal } from '@preact/signals';
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

interface Before {
  /** Each item on screen: where it was, and its place in `items`. */
  spots: Map<string, { top: number; at: number }>;
  keys: Set<string>;
  scrollTop: number;
}

/** Moved this many places at most (a new heading and a row above it), an item counts as staying. */
const STAYED = 2;

/**
 * When `source` changes, the page stays where it was: the first item on screen (`items(root)`, by
 * key) that moved at most STAYED places keeps its place, so a row moving far (a song played again,
 * to the top of Recently played) just leaves, and the rows after it close the gap. The browser's
 * scroll anchoring is off for that change only: it scrolled after the moved row (Preact moves a row
 * with moveBefore, which keeps the tapped button focused, and the browser keeps the focused one in
 * view). Otherwise it stays on, for rows drawn at last at their real height (content-visibility).
 * At the very top it stays at the top, so what's new there shows.
 */
export function useKeepPlace(
  root: RefObject<HTMLElement | null>,
  source: ReadonlySignal<unknown>,
  items: (root: HTMLElement) => { el: HTMLElement; key: string }[],
): void {
  const before = useRef<Before | null>(null);
  const scroller = () => root.current?.closest<HTMLElement>('.screen') ?? null;
  // Read before the list renders anew: a plain effect runs as the signal changes, the render
  // (and useSignalEffect) later.
  useEffect(() => {
    const s = scroller();
    let first = true;
    const stop = effect(() => {
      void source.value;
      // Its first run is now, not a change.
      if (first) return void (first = false);
      const r = root.current;
      const list = r ? items(r) : [];
      before.current = r && s ? { spots: spots(list), keys: new Set(list.map((it) => it.key)), scrollTop: s.scrollTop } : null;
      s?.style.setProperty('overflow-anchor', 'none');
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
    const now = items(r);
    // A new item off screen isn't drawn yet (content-visibility), so it would have an estimated
    // height until it is: drawn now, its real height counts. It keeps it after (`auto` sizes).
    const added = now.filter((it) => !was.keys.has(it.key)).map((it) => it.el);
    for (const el of added) el.style.contentVisibility = 'visible';
    // On again once the browser has laid out this change (its anchoring runs with the frame).
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        s.style.removeProperty('overflow-anchor');
        for (const el of added) el.style.removeProperty('content-visibility');
      }),
    );
    s.scrollTop = was.scrollTop;
    // At the very top, what's new on top shows.
    if (was.scrollTop <= 0) return;
    for (let at = 0; at < now.length; at++) {
      const old = was.spots.get(now[at].key);
      if (old === undefined || Math.abs(at - old.at) > STAYED) continue;
      s.scrollTop += now[at].el.getBoundingClientRect().top - old.top;
      return;
    }
  });
}

/** Each item on screen, by key (a hidden page's are all 0 wide: none). */
function spots(list: { el: HTMLElement; key: string }[]): Before['spots'] {
  const m: Before['spots'] = new Map();
  list.forEach((it, at) => {
    const r = it.el.getBoundingClientRect();
    if (r.width > 0 && r.bottom > 0 && r.top < innerHeight) m.set(it.key, { top: r.top, at });
  });
  return m;
}
