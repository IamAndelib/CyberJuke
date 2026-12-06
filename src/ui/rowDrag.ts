/**
 * A row's drag handle (⋮⋮: Up next's, a playlist's Edit tracks'): held still a moment, the row is picked up; then it
 * follows the finger within its run (the rows under one heading), the rows it passes step aside, and letting go moves it
 * there. Pointer events, with `touch-action: pan-y` on the handle: until the pick-up a swipe from it
 * scrolls the list as anywhere else (the browser's scroll cancels the pointer, and with it the hold).
 * Once picked up, the handle captures the pointer and its non-passive touchmove listener (holdStill)
 * keeps the list still under the finger, so Now Playing's sheet doesn't swipe closed either; near the visible
 * top (under a page's top bar or the sheet's header) or bottom of its scroller, the list scrolls along. The pattern of Android's ItemTouchHelper (a long press
 * starts the drag) and dnd-kit's TouchSensor with a delay constraint, without the animation: the rows
 * move with the finger and nothing else animates.
 */

import type { HapticKind } from './haptics';

/**
 * A finger or a pen picks the row up once held this long on the handle within HOLD_SLOP_PX of where it
 * went down, so a brush over the handle moves nothing, and a swipe scrolls. Lifted sooner, unmoved, it is
 * a tap: the handle's click (the row's menu), and so is one held, picked up and lifted without having gone
 * further (a slow tap). Moved further before the hold, it is neither. A mouse picks the row up as soon as
 * it has moved further than HOLD_SLOP_PX with its button down.
 */
export const HOLD_MS = 300;
const HOLD_SLOP_PX = 8;
/** Within this of the scroller's visible top or bottom, the list scrolls, faster nearer the edge. */
const EDGE_PX = 56;
const MAX_SPEED_PX = 14;
/** Rows keyed by their place (Up next) are new elements once the list shows the move; if it never does (refused), they settle back. */
const SETTLE_MS = 1000;

/**
 * The handle's touchmove, registered with the handle (non-passive): once its row is picked up, the list
 * stays still under the finger. There from the start, it has Chrome treat the touch's moves as cancelable
 * from its touchstart on, whatever else listens around it (the sheet's swipe to close).
 */
export function holdStill(t: TouchEvent): void {
  if ((t.currentTarget as Element).closest('li')?.classList.contains('dragging')) t.preventDefault();
}

/** A dragged row passes another once it covers this much of the smaller of the two: halfway (ItemTouchHelper's move threshold). */
const PASS = 0.5;

/**
 * Where a dragged row lands in its run (the rows' boxes, the dragged one at `from`) when its top is at
 * `top`: past a row once it covers PASS of the smaller of the two, so held at either end of the run it
 * lands there, whatever their heights (a taller row can't cover a shorter one's centre with its own).
 */
export function dropPlace(rows: readonly { top: number; height: number }[], from: number, top: number): number {
  const h = rows[from].height;
  return rows.filter((r, k) => {
    const need = PASS * Math.min(h, r.height);
    return k < from ? r.top + r.height - top < need : k > from && top + h - r.top >= need;
  }).length;
}

/** The rows of `li`'s run: it and its neighbours of the same kind, up to the headings around them. */
function runOf(li: HTMLElement): HTMLElement[] {
  const same = (el: Element | null): el is HTMLElement => el instanceof HTMLElement && el.dataset.section === li.dataset.section;
  const run = [li];
  for (let el = li.previousElementSibling; same(el); el = el.previousElementSibling) run.unshift(el);
  for (let el = li.nextElementSibling; same(el); el = el.nextElementSibling) run.push(el);
  return run;
}

/**
 * From a pointerdown on a row's handle: once held (HOLD_MS), drags the row within its run, and calls `drop`
 * with its new place in the run when let go somewhere else, and `cue` (the phone's touch cue, ui/haptics,
 * as ItemTouchHelper's drags have) as the row is picked up and dropped. A drag, or a move before the hold, swallows the
 * click it would end in. One finger drags (the first); a drag cut short (the pointer cancelled or its
 * capture lost, or the row gone from its list, as when its song starts playing in Up next) ends where it
 * started. Returns a cancel for the caller (its list changing under it: Up next moving on, a playlist's Undo; also
 * during the hold), which does nothing once the drag is over.
 */
export function dragRow(e: PointerEvent, drop: (to: number) => void, cue: (kind: HapticKind) => void): () => void {
  const none = () => {};
  if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return none;
  const handle = e.currentTarget as HTMLElement;
  const li = handle.closest('li');
  if (!li) return none;
  const run = runOf(li);
  const from = run.indexOf(li);
  // Now Playing's sheet, or a page.
  const scroller = li.closest<HTMLElement>('.np-scroll, .screen');
  const boxes = run.map((r) => r.getBoundingClientRect());
  const step = boxes[from].height;
  // How far it can go: from the run's first row to its last.
  const min = boxes[0].top - boxes[from].top;
  const max = boxes[boxes.length - 1].bottom - boxes[from].bottom;
  const y0 = e.clientY;
  const top0 = scroller?.scrollTop ?? 0;
  let y = y0;
  let to = from;
  let dragging = false;
  /** Gone further than HOLD_SLOP_PX from where it went down: before the hold no drag and no tap, after it a drag. */
  let far = false;
  // A mouse has no hold (dnd-kit's MouseSensor): it drags once moved, and a click is a click.
  const mouse = e.pointerType === 'mouse';
  let over = false;
  let frame = 0;
  /** How far the row is from its place now, within its run. */
  let dy = 0;

  const place = (rows: HTMLElement[], dy: number) =>
    rows.forEach((r, k) => {
      const shift = k === from ? dy : k > from && k <= to ? -step : k < from && k >= to ? step : 0;
      r.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  const layout = () => {
    dy = Math.min(max, Math.max(min, y - y0 + (scroller?.scrollTop ?? 0) - top0));
    to = dropPlace(boxes, from, boxes[from].top + dy);
    place(run, dy);
  };
  const settle = () => run.forEach((r) => (r.style.transform = ''));
  // Near an edge the list scrolls, a frame at a time, until the finger moves away or lets go, or the row
  // can go no further that way (the end of its run).
  const scroll = () => {
    frame = 0;
    if (!li.isConnected) return cancel();
    if (!scroller) return;
    const box = scroller.getBoundingClientRect();
    // The visible top is under what's pinned there: Now Playing's header (its scroll padding), a page's top bar.
    const bar = scroller.querySelector(':scope > .topbar')?.getBoundingClientRect().bottom ?? 0;
    const top = Math.max(box.top + (parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0), bar);
    const into = y < top + EDGE_PX ? y - (top + EDGE_PX) : y > box.bottom - EDGE_PX ? y - (box.bottom - EDGE_PX) : 0;
    if (!(into > 0 && dy < max) && !(into < 0 && dy > min)) return;
    scroller.scrollTop += Math.max(-MAX_SPEED_PX, Math.min(MAX_SPEED_PX, (into / EDGE_PX) * MAX_SPEED_PX));
    layout();
    frame = requestAnimationFrame(scroll);
  };
  const follow = () => {
    layout();
    if (!frame) frame = requestAnimationFrame(scroll);
  };
  // Held: the row is picked up where the finger is. The handle takes the pointer only now.
  const pickUp = () => {
    if (!li.isConnected) return cancel();
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      // Not a live pointer (one an accessibility service made up): no drag.
      return cancel();
    }
    dragging = true;
    li.classList.add('dragging');
    cue('pickUp');
    follow();
  };
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return;
    if (!li.isConnected) return cancel();
    y = ev.clientY;
    far ||= Math.hypot(ev.clientX - e.clientX, y - y0) > HOLD_SLOP_PX;
    if (dragging) follow();
    else if (far && mouse) pickUp();
    else if (far) clearTimeout(hold);
  };
  // On the window: the handle may leave the page mid-drag (its row re-rendered), and its events with it.
  const listen = (on: boolean) => {
    const set = on ? window.addEventListener.bind(window) : window.removeEventListener.bind(window);
    set('pointermove', move);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) set(type, end);
  };
  /** The drag is over: no more scrolling or listening. Returns whether it was a drag rather than a tap. */
  const stop = () => {
    over = true;
    clearTimeout(hold);
    listen(false);
    cancelAnimationFrame(frame);
    frame = 0;
    li.classList.remove('dragging');
    return dragging;
  };
  const cancel = () => {
    stop();
    settle();
  };
  const end = (ev: PointerEvent) => {
    // Only the handle losing the pointer ends it: taking it at the pick-up moves it off what the finger
    // came down on (the icon inside), which says so too, once the finger has trembled (a pointermove).
    if (ev.pointerId !== e.pointerId || (ev.type === 'lostpointercapture' && ev.target !== handle)) return;
    const dragged = stop();
    // Lifted before the hold, unmoved: a tap, and its click opens the row's menu.
    if (!dragged && !far) return;
    // Picked up and lifted where it went down: a slow tap, the same. Its click, if the browser makes one
    // after a press this long, is swallowed below.
    if (dragged && !far && ev.type === 'pointerup') handle.click();
    // The click a drag, or a move before the hold, ends in is no tap.
    const swallow = (c: Event) => c.stopImmediatePropagation();
    handle.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => handle.removeEventListener('click', swallow, { capture: true }));
    // Moved only when lifted somewhere else with its row still in its list.
    if (dragged && far && ev.type === 'pointerup' && to !== from && li.isConnected) {
      const domIndex = () => [...li.parentElement!.children].indexOf(li);
      const was = domIndex();
      cue('drop');
      drop(to);
      // Rows keyed by their song (a playlist) move in place before the next frame: they settle then, not shifted twice.
      requestAnimationFrame(() => (li.isConnected && domIndex() !== was ? settle() : setTimeout(settle, SETTLE_MS)));
    } else settle();
  };
  const hold = mouse ? undefined : setTimeout(pickUp, HOLD_MS);
  listen(true);
  return () => {
    if (!over) cancel();
  };
}
