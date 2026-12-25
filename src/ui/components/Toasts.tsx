import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { reducedMotion } from '../../core/motion';
import { nowPlayingOpen } from '../nav';
import { playerShown } from '../playerShown';
import { block } from '../../stores/block';
import { dismissPlainToasts, dismissToast, holdToast, releaseToast, runToastAction, toasts } from '../../stores/toast';

/** A drag shorter than this, or more vertical than sideways, isn't a swipe. */
const SWIPE_SLOP_PX = 8;
/** Let go past this share of its width, or flicked faster than this, and it goes. */
const SWIPE_AWAY_FRACTION = 0.35;
const SWIPE_FLICK_PX_PER_MS = 0.5;
/** The fly-out (and spring-back), in the app's stepped motion. */
const SWIPE_ANIM_MS = 150;
/** Room between a toast and what's under it. */
const TOAST_GAP_PX = 18;
const TOAST_GAP_ABOVE_BUTTON_PX = 12;
/** The button back to the player's height (ui/ui.css --totop). */
const TO_TOP_PX = 48;

/**
 * Where the toasts go (CSS `bottom`): above whatever is docked under the page (tab bar, mini
 * player), and above the back-to-top and search buttons and YouTube's toasts (BlockToasts) showing there, so
 * a toast never sits on something the user may want to tap. Over Now Playing: at the bottom edge, where
 * the sheet leaves room for it under its last row (now-playing.css), above the button back to the player.
 */
function toastBottom(): string | null {
  const standing = document.querySelector('.block-toasts > .toast')?.getBoundingClientRect();
  if (document.querySelector('.np.open')) {
    const up = document.querySelector('.np .totop.on')?.getBoundingClientRect();
    // YouTube's toasts at the bottom (on a short screen they are at the top): above them, with room for that button to lift them.
    const low = standing && standing.top > innerHeight / 2 ? standing : null;
    const lift = low && !up ? TO_TOP_PX + TOAST_GAP_ABOVE_BUTTON_PX : 0;
    const r = low ?? up;
    return r?.width ? `${innerHeight - r.top + lift + TOAST_GAP_ABOVE_BUTTON_PX}px` : `calc(${TOAST_GAP_PX}px + var(--safe-bottom))`;
  }
  const main = document.querySelector('.main');
  if (!main) return null;
  const mainBottom = main.getBoundingClientRect().bottom;
  let bottom = innerHeight - mainBottom + TOAST_GAP_PX;
  if (standing) bottom = Math.max(bottom, innerHeight - standing.top + TOAST_GAP_ABOVE_BUTTON_PX);
  // The buttons over the bottom of the page: back-to-top and the search button.
  for (const button of document.querySelectorAll('.totop.on, .fab')) {
    // Not one on another tab or a page underneath (content-visibility: hidden).
    if (typeof button.checkVisibility === 'function' && !button.checkVisibility()) continue;
    const r = button.getBoundingClientRect();
    // Nor the search button tucked away below the page while scrolling.
    if (!r.width || r.top >= mainBottom) continue;
    bottom = Math.max(bottom, innerHeight - r.top + TOAST_GAP_ABOVE_BUTTON_PX);
  }
  return `${bottom}px`;
}

export function Toasts() {
  const list = toasts.value;
  // Placed again when what's under a toast changes while it shows: Now Playing opens or
  // closes (Back closes it untouched), the mini player or one of YouTube's toasts appears.
  const under = [nowPlayingOpen.value, playerShown.value, block.banner.value, block.brokenBanner.value];
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!list.length || !box.current) return;
    const bottom = toastBottom();
    box.current.style.bottom = bottom ?? '';
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `under` lists what moves the bottom edge
  }, [list, ...under]);
  // A toast without a button goes as soon as the user does something else: a finger (or click)
  // anywhere but on a toast, or a wheel scroll. One with a button (Undo) stays through that, to
  // its time, a new toast or its button. Only the user's own input counts; the app's own
  // scrolling (lyrics following the song, back-to-top) doesn't.
  useEffect(() => {
    const away = (e: Event) => {
      if (!toasts.peek().length) return;
      if (e.target instanceof Element && e.target.closest('.toast')) return;
      dismissPlainToasts();
    };
    window.addEventListener('pointerdown', away, { capture: true, passive: true });
    window.addEventListener('wheel', away, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', away, { capture: true });
      window.removeEventListener('wheel', away, { capture: true });
    };
  }, []);
  return (
    <div ref={box} class="toasts" aria-live="polite" data-testid="toasts">
      {list.map((t) => (
        <ToastItem
          key={t.id}
          text={t.text}
          action={t.action?.label}
          onAction={() => runToastAction(t.id)}
          onDismiss={() => dismissToast(t.id)}
          onHold={() => holdToast(t.id)}
          onRelease={() => releaseToast(t.id)}
        />
      ))}
    </div>
  );
}

interface Drag {
  pointer: number;
  x0: number;
  y0: number;
  dx: number;
  /** Past the slop and sideways: the toast follows the finger. */
  on: boolean;
  /** Horizontal speed at the last move (px/ms). */
  vx: number;
  lastX: number;
  lastT: number;
}

interface ToastItemProps {
  text: string;
  /** Its button's label. */
  action?: string;
  onAction: () => void;
  onDismiss: () => void;
  /** A finger drags it, or its button has focus: its time waits until `onRelease`. */
  onHold?: () => void;
  onRelease?: () => void;
  /** It has no time to run out (BlockToasts), so a screen reader, which can't swipe, gets a Dismiss button. */
  stays?: boolean;
  testid?: string;
  actionTestid?: string;
}

/** A toast that a sideways swipe (either way) dismisses; a short drag springs back. */
export function ToastItem({ text, action, onAction, onDismiss, onHold, onRelease, stays, testid = 'toast', actionTestid = 'toast-action' }: ToastItemProps) {
  const el = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  // A swipe that began on the button must not also press it.
  const swiped = useRef(false);

  // Older WebViews may still pan a touch on it despite touch-action: once the swipe is
  // ours, its moves are cancelled for the browser (Preact's own touch listeners are passive).
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const cancel = (e: TouchEvent) => {
      if (drag.current?.on && e.cancelable) e.preventDefault();
    };
    node.addEventListener('touchmove', cancel, { passive: false });
    return () => node.removeEventListener('touchmove', cancel);
  }, []);

  // Wrapped, a box stays as wide as the room it had, and CSS can't shrink it to its lines
  // (CSSWG #12505): narrow it to the longest line, measured with a Range as
  // react-wrap-balancer does. Again when the window resizes (a turn of the phone).
  useLayoutEffect(() => {
    const node = el.current;
    const line = node?.firstElementChild;
    if (!node || !line) return;
    const fit = () => {
      node.style.width = '';
      const range = document.createRange();
      range.selectNodeContents(line);
      const lines = Array.from(range.getClientRects(), (r) => r.width);
      const spare = lines.length ? line.getBoundingClientRect().width - Math.max(...lines) : 0;
      if (spare >= 1) node.style.width = `${Math.ceil(node.getBoundingClientRect().width - spare)}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [text]);

  const place = (dx: number, animate: boolean) => {
    const node = el.current;
    if (!node) return;
    node.style.transition = animate ? `transform ${SWIPE_ANIM_MS}ms steps(3), opacity ${SWIPE_ANIM_MS}ms steps(3)` : 'none';
    node.style.transform = dx ? `translateX(${dx}px)` : '';
    node.style.opacity = dx ? String(Math.max(0.2, 1 - Math.abs(dx) / node.offsetWidth)) : '';
  };

  const onPointerDown = (e: PointerEvent) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    swiped.current = false;
    drag.current = { pointer: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, on: false, vx: 0, lastX: e.clientX, lastT: e.timeStamp };
  };

  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (!d.on) {
      if (Math.abs(dy) > SWIPE_SLOP_PX && Math.abs(dy) > Math.abs(dx)) {
        drag.current = null; // a vertical move: not ours
        return;
      }
      if (Math.abs(dx) < SWIPE_SLOP_PX) return;
      d.on = true;
      onHold?.();
      el.current?.setPointerCapture(e.pointerId);
    }
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.vx = (e.clientX - d.lastX) / dt;
    d.lastX = e.clientX;
    d.lastT = e.timeStamp;
    d.dx = dx;
    place(dx, false);
  };

  const onPointerEnd = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    if (!d.on) return;
    swiped.current = true;
    // Let go of the finger now, not when the toast leaves the page.
    if (el.current?.hasPointerCapture(e.pointerId)) el.current.releasePointerCapture(e.pointerId);
    const width = el.current?.offsetWidth ?? 1;
    const flick = Math.abs(d.vx) > SWIPE_FLICK_PX_PER_MS && Math.sign(d.vx) === Math.sign(d.dx);
    if (e.type === 'pointerup' && (Math.abs(d.dx) > width * SWIPE_AWAY_FRACTION || flick)) {
      if (reducedMotion()) {
        onDismiss();
        return;
      }
      place(Math.sign(d.dx) * (width + 48), true);
      setTimeout(onDismiss, SWIPE_ANIM_MS);
      return;
    }
    place(0, !reducedMotion());
    onRelease?.();
  };

  return (
    <div
      ref={el}
      class={'toast' + (action || stays ? ' has-action' : '') + (action ? '' : ' no-button')}
      data-testid={testid}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      <span class="toast-text">{text}</span>
      {action && (
        <button
          type="button"
          class="toast-action"
          onClick={() => {
            // The click that ends a swipe begun on the button isn't a press.
            if (swiped.current) return;
            onAction();
          }}
          // On the button (TalkBack, a keyboard), the message waits for you, as a finger on it does.
          onFocus={onHold}
          onBlur={onRelease}
          data-testid={actionTestid}
        >
          [{action}]
        </button>
      )}
      {stays && (
        <button type="button" class="sr-only" onClick={onDismiss}>
          Dismiss
        </button>
      )}
    </div>
  );
}
