/** Now Playing closes when swiped down: the sheet follows the finger and finishes the motion from where it let go. */
import { useEffect } from 'preact/hooks';
import { nowPlayingDragged, nowPlayingOpen } from '../../ui/nav';
import { reducedMotion } from '../../core/motion';

/** Close when dragged this share of the sheet's height, or flicked faster than this. */
const SWIPE_CLOSE_FRACTION = 0.25;
const SWIPE_CLOSE_VELOCITY = 0.5; // px/ms

/** A swipe down starts once the finger has moved this far down, more than sideways. */
const SWIPE_SLOP_PX = 8;
/** Moved up this far first: the content is being scrolled, not the sheet. */
const SWIPE_UP_PX = 4;
/**
 * Let go to close, the sheet carries on from the finger: a fast start that eases out, timed
 * so its first frames move at the finger's speed (the curve starts at about 2.4 × its average
 * speed), at least EXIT_MIN_SPEED, within EXIT_MIN_MS..EXIT_MAX_MS.
 */
const EXIT_EASE = 'cubic-bezier(0.25, 0.6, 0.45, 1)';
const EXIT_START_SLOPE = 2.4;
const EXIT_MIN_SPEED = 1.2; // px/ms
const EXIT_MIN_MS = 120;
const EXIT_MAX_MS = 240;

/**
 * Swipe down to close Now Playing. A downward drag that starts while the sheet is
 * scrolled to the top (or on the grab handle) moves the sheet with the finger; release
 * past 25% of its height or with a flick closes it, otherwise it springs back.
 * The seek bar, the lyrics panel, Up next's drag handles and horizontal drags are left alone.
 */
export function useSwipeToClose(ref: { current: HTMLDivElement | null }): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let start: { x: number; y: number } | null = null;
    let dragging = false;
    let samples: { y: number; t: number }[] = [];
    let dy = 0;
    /** The sheet's height, read when a touch starts. */
    let height = 1;
    const scroller = () => el.querySelector<HTMLElement>('.np-scroll');
    const reset = () => {
      el.style.transform = '';
      el.style.transition = '';
      el.style.opacity = '';
    };
    const onStart = (e: TouchEvent) => {
      // A second finger: the first one's drag goes on.
      if (dragging && e.touches.length > 1) return;
      start = null;
      dragging = false;
      if (!nowPlayingOpen.value || e.touches.length !== 1) return;
      const target = e.target as HTMLElement;
      const onHandle = !!target.closest('.np-grab');
      if (!onHandle && target.closest('.seek, input, .lyr-scroll, .grip')) return;
      if (!onHandle && (scroller()?.scrollTop ?? 0) > 0) return;
      const p = e.touches[0];
      start = { x: p.clientX, y: p.clientY };
      // Where the finger is, not on the sheet: taken away mid-drag (the song changed), that still gets its touchend.
      target.addEventListener('touchend', onEnd, { once: true });
      target.addEventListener('touchcancel', onEnd, { once: true });
      samples = [{ y: p.clientY, t: e.timeStamp || performance.now() }];
      dy = 0;
      // Read once, before the drag writes styles: reading it per move forced a layout each time.
      height = el.clientHeight || 1;
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const p = e.touches[0];
      const dx = p.clientX - start.x;
      const d = p.clientY - start.y;
      if (!dragging) {
        if (Math.abs(dx) > SWIPE_SLOP_PX && Math.abs(dx) > Math.abs(d)) return void (start = null); // horizontal
        if (d < -SWIPE_UP_PX) return void (start = null); // scrolling the content up
        if (d < SWIPE_SLOP_PX) return;
        dragging = true;
        nowPlayingDragged.value = true;
        el.classList.add('dragging');
      }
      e.preventDefault();
      dy = Math.max(0, d);
      const t = e.timeStamp || performance.now();
      samples.push({ y: p.clientY, t });
      while (samples.length > 2 && t - samples[0].t > 100) samples.shift();
      el.style.transition = 'none';
      el.style.transform = `translateY(${dy}px)`;
      el.style.opacity = String(1 - Math.min(0.25, (dy / height) * 0.4));
    };
    const onEnd = () => {
      if (!start) return;
      start = null;
      if (!dragging) return;
      dragging = false;
      nowPlayingDragged.value = false;
      el.classList.remove('dragging');
      const a = samples[0];
      const b = samples[samples.length - 1];
      const v = b && a && b.t > a.t ? (b.y - a.y) / (b.t - a.t) : 0;
      const close = dy > height * SWIPE_CLOSE_FRACTION || v > SWIPE_CLOSE_VELOCITY;
      if (!close) return reset();
      if (reducedMotion()) {
        el.style.transition = 'none';
        el.style.transform = '';
        el.style.opacity = '';
        nowPlayingOpen.value = false;
        requestAnimationFrame(() => (el.style.transition = ''));
        return;
      }
      // On from where the finger let go, in one motion, at its speed: the end state is set
      // here (the class change that follows can't send it back up or restart it slowly), and
      // the sheet keeps its layer until it is down.
      const ms = Math.round(Math.min(EXIT_MAX_MS, Math.max(EXIT_MIN_MS, ((height - dy) / Math.max(v, EXIT_MIN_SPEED)) * EXIT_START_SLOPE)));
      el.style.willChange = 'transform, opacity';
      el.style.transition = `transform ${ms}ms ${EXIT_EASE}, opacity ${ms}ms linear, visibility 0s linear ${ms}ms`;
      el.style.transform = 'translateY(100%)';
      el.style.opacity = '0.6';
      nowPlayingOpen.value = false;
      let done = false;
      const settle = () => {
        if (done) return;
        done = true;
        el.removeEventListener('transitionend', onDone);
        clearTimeout(timer);
        unwatch();
        // The closed class holds the same values: nothing moves.
        el.style.transition = '';
        el.style.transform = '';
        el.style.opacity = '';
        el.style.willChange = '';
      };
      const onDone = (ev: TransitionEvent) => {
        if (ev.target === el && ev.propertyName === 'transform') settle();
      };
      el.addEventListener('transitionend', onDone);
      // Only if no transitionend comes (a hidden page): cleared mid-flight, the class's own
      // transition would restart the motion.
      const timer = setTimeout(settle, ms + 1000);
      // Opened again on its way down: the opening takes over from where it is.
      const unwatch = nowPlayingOpen.subscribe((open) => open && settle());
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Mount-only: `ref` is a stable ref object to the sheet, which never remounts.
  }, []);
}
