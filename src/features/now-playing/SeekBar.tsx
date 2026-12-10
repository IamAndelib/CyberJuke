/** Now Playing's seek bar: the position and length, a tap to seek, a sideways drag that seeks once let go. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { currentId, durationMs, isAdvancing, player, waitingForNetwork } from '../../player';
import { positionNow, useTickValue } from '../../ui/useTick';
import { OFFLINE } from '../../core/offlineText';
import { SleepChip } from './SleepTimer';

function fmt(ms: number): string {
  if (!isFinite(ms) || ms < 0) ms = 0;
  const t = Math.floor(ms / 1000);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** A drag on the seek bar: where the thumb is, for which track. */
interface SeekDrag {
  id: string | undefined;
  ms: number;
}

/** The thumb's full width (14px + 2 × 3px border, now-playing.css): its centre travels the bar less this. */
const SEEK_THUMB_PX = 20;
/** A finger moving this far decides: sideways is a seek drag, up or down is a scroll. */
const SEEK_SLOP_PX = 8;

/** A pointer on the bar: where it went down, on which track, and whether it is dragging the thumb yet. */
interface SeekPointer {
  id: number;
  x0: number;
  y0: number;
  track: string | undefined;
  dragging: boolean;
}

export function SeekBar() {
  // Re-renders once a second while playing (the time shown), and on a seek: not every frame.
  useTickValue(isAdvancing.value, () => Math.floor(positionNow() / 1000));
  const live = positionNow();
  const [drag, setDrag] = useState<SeekDrag | null>(null);
  // The drag in progress, read by whichever event ends it first.
  const dragRef = useRef<SeekDrag | null>(null);
  const pointer = useRef<SeekPointer | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = currentId.value ?? undefined;
  const dur = durationMs.value;
  // A drag left over from another track (it changed mid-drag) shows nothing.
  const pos = drag && drag.id === id ? drag.ms : live;
  const pct = dur > 0 ? Math.min(100, (pos / dur) * 100) : 0;
  /** The thumb at `ms`, for the track the gesture began on (the keyboard: the current one). */
  const move = (ms: number, track = id) => {
    dragRef.current = { id: track, ms };
    setDrag(dragRef.current);
  };
  const capture = (el: HTMLElement, pointerId: number) => {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Not a live pointer (one an accessibility service made up): nothing to capture.
    }
  };
  /** The drag ends: one seek, on the track it was made on. */
  const end = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (d && d.id === player.state.peek().current?.id) void player.seek(d.ms);
  };
  /** Where a pointer at `x` puts the thumb (its centre over the bar less the thumb), in ms. */
  const msAt = (x: number) => {
    const el = input.current;
    const d = player.state.peek().durationMs;
    if (!el || d <= 0) return 0;
    const r = el.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (x - r.left - SEEK_THUMB_PX / 2) / Math.max(1, r.width - SEEK_THUMB_PX)));
    return Math.round((f * d) / 1000) * 1000;
  };

  // The keyboard (and TalkBack) work the range itself: each step moves the thumb (input),
  // and `change` ends it with one seek. Listened to natively: preact/compat (loaded for memo)
  // turns onChange on inputs into onInput.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.addEventListener('change', end);
    return () => el.removeEventListener('change', end);
  }, []);

  // A finger or the mouse on the bar (the range itself takes no pointer: Chromium would put
  // the thumb under the finger at once, before knowing whether the finger means to scroll).
  // A finger decides by its first moves: sideways drags the thumb, up or down scrolls Now
  // Playing (touch-action: pan-y; the browser then cancels the pointer) and changes nothing.
  // A tap seeks to that spot. The mouse drags from the press, like any slider.
  // One finger at a time, any finger (a thumb may be resting elsewhere on the screen). A
  // pointer event aimed at the range itself is no real one (it takes no pointer): an
  // accessibility service's, which works the range as a slider.
  const onPointerDown = (e: PointerEvent) => {
    if (pointer.current || e.target === input.current || (e.pointerType === 'mouse' && e.button !== 0) || dur <= 0) return;
    const p: SeekPointer = { id: e.pointerId, x0: e.clientX, y0: e.clientY, track: id, dragging: false };
    pointer.current = p;
    if (e.pointerType === 'mouse') {
      // No mousedown focus handling: it would move focus off the range to the bar's box.
      e.preventDefault();
      p.dragging = true;
      capture(e.currentTarget as HTMLElement, e.pointerId);
      input.current?.focus({ preventScroll: true });
      move(msAt(e.clientX), p.track);
    }
  };
  const onPointerMove = (e: PointerEvent) => {
    const p = pointer.current;
    if (!p || e.pointerId !== p.id) return;
    if (!p.dragging) {
      const dx = Math.abs(e.clientX - p.x0);
      const dy = Math.abs(e.clientY - p.y0);
      if (dy > SEEK_SLOP_PX && dy > dx) {
        pointer.current = null; // a scroll: not ours
        return;
      }
      if (dx <= SEEK_SLOP_PX) return;
      p.dragging = true;
      capture(e.currentTarget as HTMLElement, e.pointerId);
    }
    move(msAt(e.clientX), p.track);
  };
  const onPointerUp = (e: PointerEvent) => {
    const p = pointer.current;
    if (!p || e.pointerId !== p.id) return;
    pointer.current = null;
    // A tap (never past the slop): the thumb goes there.
    if (!p.dragging) move(msAt(e.clientX), p.track);
    end();
  };
  const onPointerCancel = (e: PointerEvent) => {
    const p = pointer.current;
    if (!p || e.pointerId !== p.id) return;
    pointer.current = null;
    // The browser took the finger (a scroll): nothing was moved unless it was dragging.
    if (p.dragging) {
      dragRef.current = null;
      setDrag(null);
    }
  };

  return (
    <div class="seek">
      <div class="seek-hit" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
        <input
          ref={input}
          type="range"
          class="seek-range"
          min={0}
          max={Math.max(1, dur)}
          step={1000}
          value={Math.min(pos, dur)}
          disabled={dur <= 0}
          style={{ '--progress': `${pct}%` }}
          aria-label="Seek"
          aria-valuetext={`${fmt(pos)} of ${fmt(dur)}`}
          onInput={(e) => move(Number((e.target as HTMLInputElement).value))}
          data-testid="seek"
        />
      </div>
      <div class="seek-times">
        {waitingForNetwork.value ? (
          <>
            <span role="status" data-testid="np-waiting">
              {OFFLINE.waiting}
            </span>
            {/* The timer runs on while it waits: its countdown stays. */}
            <SleepChip />
          </>
        ) : (
          <>
            <span data-testid="time-pos">{fmt(pos)}</span>
            <SleepChip />
            <span data-testid="time-dur">{dur > 0 ? fmt(dur) : '--:--'}</span>
          </>
        )}
      </div>
    </div>
  );
}
