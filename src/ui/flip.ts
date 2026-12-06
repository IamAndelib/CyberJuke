import { effect, type ReadonlySignal } from '@preact/signals';
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';

const FLIP_MS = 300;
const EASE_OUT = 'cubic-bezier(0.2, 0, 0, 1)';
const ALIAS = '\u0000';

/** An item on screen: its key, and what it shares with others of the same thing (a song's id), if any. */
export interface FlipItem {
  el: HTMLElement;
  key: string;
  alias?: string;
}

interface Before {
  tops: Map<string, number>;
  scrollTop: number;
}

/**
 * FLIP (First, Last, Invert, Play): when `source` changes, the items `items(root)` lists glide
 * from where they showed to where they land (FLIP_MS, easing out), as if dragged, instead of
 * jumping. A new item glides from where an item with its `alias` showed. One bound for a place
 * above what shows goes up under the top bar and is gone. Only items on screen move, and none
 * with reduced motion.
 *
 * The screen stays where it was: the first item on screen that moved at most one place keeps its
 * place. The browser's scroll anchoring is off for the page: it would follow the moved item to
 * the top (Preact moves a row with moveBefore, which keeps the tapped button focused, and the
 * browser keeps the focused one in view).
 */
export function useFlip(root: RefObject<HTMLElement | null>, source: ReadonlySignal<unknown>, items: (root: HTMLElement) => FlipItem[]): void {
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
    const now = items(r);
    const anchor = now.find((it) => {
      const old = was.tops.get(it.key);
      return old !== undefined && Math.abs(it.el.getBoundingClientRect().top - old) <= it.el.offsetHeight;
    });
    if (anchor) s.scrollTop += anchor.el.getBoundingClientRect().top - was.tops.get(anchor.key)!;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // What shows starts under the page's top bar.
    const shown = s.querySelector(':scope > .topbar')?.getBoundingClientRect().bottom ?? s.getBoundingClientRect().top;
    for (const it of now) {
      for (const a of it.el.getAnimations()) if (a.id === 'flip') a.cancel();
      const old = was.tops.get(it.key) ?? (it.alias === undefined ? undefined : was.tops.get(ALIAS + it.alias));
      const rect = it.el.getBoundingClientRect();
      if (old === undefined || old === rect.top || !onScreen(rect.top, rect.bottom, old)) continue;
      // The one coming up passes over the rows making room for it. Bound for a place above what
      // shows, it goes only as far as under the top bar (a long flight would flash by).
      const z = old > rect.top ? 1 : 0;
      const end = rect.bottom <= shown && old >= shown ? shown - rect.bottom : 0;
      // Off screen a row's content isn't drawn (content-visibility): drawn while it moves.
      it.el.style.contentVisibility = 'visible';
      const anim = it.el.animate([{ transform: `translateY(${old - rect.top}px)`, zIndex: z }, { transform: end ? `translateY(${end}px)` : 'none', zIndex: z }], { duration: FLIP_MS, easing: EASE_OUT, id: 'flip' });
      void anim.finished
        .catch(() => undefined)
        .finally(() => it.el.getAnimations().some((a) => a.id === 'flip') || it.el.style.removeProperty('content-visibility'));
    }
  });
}

/** Where each item on screen is, by key and by alias (its first; a hidden page's are all 0 wide: none). */
function tops(list: FlipItem[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of list) {
    const r = it.el.getBoundingClientRect();
    if (r.width === 0 || !onScreen(r.top, r.bottom)) continue;
    m.set(it.key, r.top);
    if (it.alias !== undefined && !m.has(ALIAS + it.alias)) m.set(ALIAS + it.alias, r.top);
  }
  return m;
}

function onScreen(top: number, bottom: number, from = top): boolean {
  return Math.max(bottom, from + bottom - top) > 0 && Math.min(top, from) < innerHeight;
}
