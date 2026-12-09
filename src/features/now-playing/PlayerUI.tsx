import { effect } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  canSkipNext,
  currentAuto,
  currentId,
  currentIndex,
  currentTrack,
  durationMs,
  endless,
  hasCurrent,
  isAdvancing,
  isBuffering,
  isPlaying,
  livePosition,
  nextRepeat,
  onAir,
  playContext,
  player,
  playWanted,
  positionSample,
  queueView,
  repeatMode,
  shuffleOn,
  waitingForNetwork,
  type UpItem,
} from '../../player';
import { block } from '../../stores/block';
import { removeFromPlaylistWithUndo, removeRecentWithUndo, toggleLikeWithUndo } from '../../stores/undo';
import { moveInPlaylist, playlistHas, playlistShown } from '../../stores/playlists';
import { Icon } from '../../ui/icons';
import { RECENTLY_PLAYED, artistChoice, focusCurrentPage, lyricsOpen, menuFromGrip, menuPlaylist, menuRow, menuTrack, nowPlayingOpen, openArtistPage, openGenrePage, openLocalList, openLocalPage, openMenu, openStation, playlistEditing } from '../../ui/nav';
import { openExternal, openPost, youtubeUrl } from '../../ui/links';
import { positionNow, useTickValue } from '../../ui/useTick';
import { creditedArtists, type CreditedArtist } from '../../data/artists';
import { artistChannels } from '../../stores/artistChannels';
import { isGlobal, isLocal, isSignal, type Track } from '../../data/model';
import { dialNeighbour, stationOfTrackId } from '../../player/radio';
import { localFolderOf, localPlaceOf } from '../../stores/local';
import { addToPlaylist } from '../../ui/components/AddToPlaylistSheet';
import { addToQueue } from '../../ui/addToQueue';
import { tuneStation } from '../../ui/playAll';
import { closePlayer, playerShown } from '../../ui/playerShown';
import { hasAudio } from '../../core/guards';
import { online } from '../../core/network';
import { reducedMotion } from '../../core/motion';
import { OFFLINE } from '../../core/offlineText';
import { Art } from '../../ui/components/Art';
import { SheetCancel } from '../../ui/components/ConfirmSheet';
import { OFFLINE_REASON_ID, OfflineLine } from '../../ui/components/OfflineLine';
import { Marquee } from './Marquee';
import { MembersTag } from '../../ui/components/TrackRow';
import { LyricsPanel } from './Lyrics';
import { ToPlaying, UpNext, moveRow, movesOf, refocusAfterMenu, removeWithUndo } from './UpNext';
import { refocusNextRow, useModal, useSheetContent } from '../../ui/useModal';
import { useLiked } from '../../ui/useFavs';
import { shareTrack } from '../../ui/share';
import { afterPress } from '../../ui/press';

function fmt(ms: number): string {
  if (!isFinite(ms) || ms < 0) ms = 0;
  const t = Math.floor(ms / 1000);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Play/pause glyph (a spinner while loading, Pause while waiting for the network); reads only the play state. */
function PlayPauseIcon({ size }: { size: number }) {
  if (isPlaying.value && isBuffering.value) return <span class={'spinner' + (size > 30 ? ' big' : '')} aria-hidden="true" />;
  return <Icon name={playWanted.value ? 'pause' : 'play'} size={size} />;
}

// ---- Mini player -------------------------------------------------------------------

/**
 * The thin progress line. On each position sample (about once a second) the fill's scaleX is
 * set, and while playing an animation carries it on to the end of the track: the compositor
 * moves it, so playback re-renders nothing and runs no script between samples.
 */
function MiniProgress() {
  const fill = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let run: Animation | null = null;
    const stop = effect(() => {
      const s = positionSample.value;
      const el = fill.current;
      if (!el) return;
      const pos = livePosition({ ...player.state.peek(), ...s });
      const dur = s.durationMs;
      const f = dur > 0 ? Math.min(1, Math.max(0, pos / dur)) : 0;
      el.style.transform = `scaleX(${f.toFixed(4)})`;
      run?.cancel();
      run = null;
      if (s.isPlaying && !s.isBuffering && dur > pos && typeof el.animate === 'function') {
        run = el.animate([{ transform: `scaleX(${f})` }, { transform: 'scaleX(1)' }], { duration: dur - pos, easing: 'linear' });
      }
    });
    return () => {
      stop();
      run?.cancel();
    };
  }, []);
  return (
    <div class="mini-progress" aria-hidden="true" data-testid="mini-progress">
      <div class="mini-progress-fill" ref={fill} />
    </div>
  );
}

function MiniToggle() {
  return (
    <button class="icon-btn" onClick={() => player.toggle()} aria-label={playWanted.value ? 'Pause' : 'Play'} data-testid="mini-toggle">
      <PlayPauseIcon size={28} />
    </button>
  );
}

/** The mini player's title: it scrolls when too long, except under Now Playing. */
function MiniTitle({ text }: { text: string }) {
  return (
    <span class="mini-title" data-testid="mini-title">
      <Marquee text={text} active={!nowPlayingOpen.value} />
    </span>
  );
}

/** "Next" in the mini player and Now Playing alike: off at the end of the queue (canSkipNext). */
function NextButton({ size, class: cls, testid }: { size: number; class: string; testid: string }) {
  return (
    <button class={cls} onClick={() => player.next()} aria-label="Next track" data-testid={testid} disabled={!canSkipNext.value}>
      <Icon name="next" size={size} />
    </button>
  );
}

/** A swipe up this far on the mini player (more up than sideways) opens Now Playing. */
const MINI_SWIPE_PX = 32;
/** Paused, a sideways drag past this (or this share of its width, if more) closes the player (N1). */
const MINI_CLOSE_PX = 96;
const MINI_CLOSE_FRACTION = 0.35;

/**
 * Swipe up on the mini player to open Now Playing (P11). Sideways: while paused, the bar follows the
 * finger and, let go far enough, the player closes (closePlayer, with Undo); while playing, nothing
 * (no next/previous: too easy to set off while scrolling). Passive listeners.
 */
function useMiniSwipes(ref: { current: HTMLDivElement | null }): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let start: { x: number; y: number } | null = null;
    /** Paused and dragged sideways: how far. */
    let side: number | null = null;
    const place = (dx: number) => {
      el.style.transform = dx ? `translateX(${dx}px)` : '';
      el.style.opacity = dx ? String(Math.max(0.3, 1 - Math.abs(dx) / el.offsetWidth)) : '';
    };
    const onStart = (e: TouchEvent) => {
      start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
      side = null;
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (side == null && Math.abs(dx) > MINI_SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
        if (playWanted.peek()) return void (start = null);
        side = 0;
      }
      if (side != null) {
        side = dx;
        return place(dx);
      }
      if (-dy >= MINI_SWIPE_PX && -dy > Math.abs(dx) * 1.5) {
        start = null;
        nowPlayingOpen.value = true;
      }
    };
    const onEnd = (e: TouchEvent) => {
      const dx = side;
      start = null;
      side = null;
      if (dx == null) return;
      place(0);
      if (e.type === 'touchend' && Math.abs(dx) >= Math.max(MINI_CLOSE_PX, el.offsetWidth * MINI_CLOSE_FRACTION)) closePlayer();
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: true });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Mount-only: `ref` is a stable ref to the mini player.
  }, []);
}

/** The artist line, or the wait for the network: only it re-renders when that changes. */
function MiniSub({ artist }: { artist: string }) {
  return waitingForNetwork.value ? (
    <span class="mini-artist" data-testid="mini-waiting">
      {OFFLINE.waiting}
    </span>
  ) : (
    <span class="mini-artist">{artist}</span>
  );
}

export function MiniPlayer() {
  const t = currentTrack.value;
  return t && playerShown.value ? <MiniBar track={t} /> : null;
}

function MiniBar({ track: t }: { track: Track }) {
  const bar = useRef<HTMLDivElement>(null);
  useMiniSwipes(bar);
  return (
    <div class="mini" ref={bar} data-testid="mini-player">
      <MiniProgress />
      <button class="mini-open" onClick={() => (nowPlayingOpen.value = true)} aria-label={`Now playing: ${t.title} by ${t.artist}. Open Now Playing`} data-testid="mini-open">
        <Art track={t} size="sm" />
        <span class="mini-text">
          <MiniTitle text={t.title} />
          <MiniSub artist={t.artist} />
        </span>
      </button>
      <MiniToggle />
      <NextButton size={28} class="icon-btn" testid="mini-next" />
    </div>
  );
}

// ---- Now Playing -------------------------------------------------------------------

/** The ♥ beside the title: only it re-renders when Liked changes. */
function NpLike({ track }: { track: Track }) {
  const fav = useLiked(track.id);
  return (
    <button
      class={'icon-btn like' + (fav ? ' on' : '')}
      aria-pressed={fav}
      aria-label="Like"
      onClick={() => toggleLikeWithUndo(track)}
      data-testid="np-like"
    >
      <Icon name={fav ? 'heart' : 'heartOutline'} size={28} />
    </button>
  );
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

function SeekBar() {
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
          <span role="status" data-testid="np-waiting">
            {OFFLINE.waiting}
          </span>
        ) : (
          <>
            <span data-testid="time-pos">{fmt(pos)}</span>
            <span data-testid="time-dur">{dur > 0 ? fmt(dur) : '--:--'}</span>
          </>
        )}
      </div>
    </div>
  );
}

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
function useSwipeToClose(ref: { current: HTMLDivElement | null }): void {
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
      start = null;
      dragging = false;
      if (!nowPlayingOpen.value || e.touches.length !== 1) return;
      const target = e.target as HTMLElement;
      const onHandle = !!target.closest('.np-grab');
      if (!onHandle && target.closest('.seek, input, .lyr-scroll, .grip')) return;
      if (!onHandle && (scroller()?.scrollTop ?? 0) > 0) return;
      const p = e.touches[0];
      start = { x: p.clientX, y: p.clientY };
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
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Mount-only: `ref` is a stable ref object to the sheet, which never remounts.
  }, []);
}

const REPEAT_LABEL = { off: 'Repeat off', all: 'Repeat all', one: 'Repeat one' } as const;

/** How long the sheet's contents stay after closing: the slide-down (0.2s) plus a margin. */
const NP_UNMOUNT_MS = 400;

/**
 * The Now Playing sheet. Its contents exist only while it is open (and while it
 * slides away), so a closed sheet costs nothing during playback and fetches no lyrics.
 */
export function NowPlaying() {
  const open = nowPlayingOpen.value;
  const has = hasCurrent.value;
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (open) return setClosing(true);
    const id = setTimeout(() => setClosing(false), NP_UNMOUNT_MS);
    return () => clearTimeout(id);
  }, [open]);
  // Close the sheet if the queue empties.
  useEffect(() => {
    if (!has && open) nowPlayingOpen.value = false;
  }, [has, open]);
  const sheet = useRef<HTMLDivElement>(null);
  useSwipeToClose(sheet);
  // Focus goes in when it opens and back to what opened it (the app behind is made inert
  // by App once the slide-in ends).
  useModal(open, sheet, { inertBehind: false });

  return (
    <div
      ref={sheet}
      class={'np' + (open ? ' open' : '')}
      role="dialog"
      aria-modal="true"
      aria-label="Now Playing"
      aria-hidden={!open}
      inert={!open}
      data-testid="now-playing"
    >
      {has && (open || closing) && <NowPlayingContent />}
    </div>
  );
}

/** The sheet's contents. Reads only the track and the lyrics toggle: the clock re-renders the seek bar alone. */
function NowPlayingContent() {
  const t = currentTrack.value;
  const showLyrics = lyricsOpen.value;
  return (
    <>
      {t && (
        <div class="np-scroll">
          {/* Offline: the app's offline line, as its bar at the top (the sheet covers that one). */}
          <OfflineLine class="np-offline" testid="np-offline" />
          <div class="np-grab" aria-hidden="true" data-testid="np-grab">
            <span />
          </div>
          <NpHead track={t} />

          <div class={'np-art dos' + (showLyrics ? ' lyrics' : '')}>
            <div class="dos-frame">
              {showLyrics ? (
                <LyricsPanel track={t} />
              ) : (
                <button class="np-art-btn" onClick={(e) => afterPress(e.currentTarget, () => (lyricsOpen.value = true))} aria-label="Show lyrics" data-testid="np-art">
                  <Art track={t} size="fill" />
                </button>
              )}
              {/* A toggle: its label stays, lit while the lyrics show (as Shuffle is); its name holds that label. */}
              <button
                class={'np-flip' + (showLyrics ? ' on' : '')}
                onClick={() => (lyricsOpen.value = !showLyrics)}
                aria-pressed={showLyrics}
                aria-label="Lyrics"
                data-testid="np-lyrics-toggle"
              >
                [lyrics]
              </button>
            </div>
            <div class="dos-shadow" aria-hidden="true" />
          </div>

          <div class="np-meta">
            {/* Title and artist as one block; ≡+ and ♥ beside it on the artist’s line, clear of a long title. */}
            <div class="np-id">
              <div class="np-titles">
                {/* tabIndex -1, data-refocus: where focus goes once the row that had it is gone (useModal, Up next). */}
                <h2 class="np-title" tabIndex={-1} data-refocus data-testid="np-title">
                  <Marquee text={t.title} />
                </h2>
                <NpArtist track={t} />
              </div>
              <button class="icon-btn" aria-label="Add to playlist" aria-haspopup="dialog" onClick={() => addToPlaylist(t)} disabled={!hasAudio(t)} data-testid="np-add-playlist">
                <Icon name="playlistAdd" size={28} />
              </button>
              <NpLike track={t} />
            </div>
            {(t.membersOnly || (t.genre && !isSignal(t))) && (
              <div class="np-tags">
                {t.membersOnly && <MembersTag class="np-members" />}
                {/* A station track's "genre" is its station's callsign, shown below instead. */}
                {t.genre && !isSignal(t) && (
                  <button class="chip np-genre" onClick={() => openGenrePage(t.genre)} aria-label={`Open genre ${t.genre}`} data-testid="np-genre">
                    <span class="np-genre-text">{t.genre}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <SeekBar />
          <NpControls />

          {/* Where the song comes from: a card that goes there (the post, Library → Local, its station), or where there is no place to open (Global, a station that has gone), a caption. */}
          {isLocal(t) ? (
            <SourceCard text={`On this phone${localFolderOf(t.id) ? ` · ${localFolderOf(t.id)}` : ''}`} to="open Local in Library" icon="folder" onOpen={openLocalList} testid="np-local" />
          ) : isGlobal(t) ? (
            <p class="np-source" data-testid="np-global">
              From Global
            </p>
          ) : isSignal(t) ? (
            <SignalSource track={t} />
          ) : t.by && (
            <button class="np-post" onClick={() => openPost(t.postUrl)} data-testid="np-post">
              <span>
                Posted by <b>@{t.by}</b>
                {t.postTitle && <span class="np-post-title">“{t.postTitle}”</span>}
              </span>
              <Icon name="external" size={18} />
            </button>
          )}

          <UpNext />
          <ToPlaying />
        </div>
      )}
    </>
  );
}

/**
 * A station song's source: a card to its station on the Radio tab, or a plain line if that station has gone (one liked before).
 * While the station itself plays (paused too), ‹ › either side tune to the one before or after it on the dial, YM and ZM
 * together, wrapping round. Its song played from Liked or a playlist has none, so a stray tap can't replace that list.
 */
export function SignalSource({ track }: { track: Track }) {
  const s = stationOfTrackId(track.id);
  const text = `On Signal Radio · ${track.genre}`;
  if (!s)
    return (
      <p class="np-source" data-testid="np-signal">
        {text}
      </p>
    );
  const card = <SourceCard text={text} to="open the station on Radio" icon="radio" onOpen={() => openStation(s.id)} testid="np-signal" />;
  if (onAir.value !== s) return card;
  // Offline dimmed, as Scan is: tuning in needs the network (a tap says so).
  const off = !online.value;
  const hop = (step: 1 | -1) => {
    const to = dialNeighbour(s, step);
    return (
      <button
        class={'icon-btn' + (off ? ' off' : '')}
        onClick={() => void tuneStation(to)}
        aria-label={`${step < 0 ? 'Previous' : 'Next'} station: ${to.callsign}`}
        aria-disabled={off || undefined}
        aria-describedby={off ? OFFLINE_REASON_ID : undefined}
        data-testid={step < 0 ? 'np-station-prev' : 'np-station-next'}
      >
        <Icon name={step < 0 ? 'back' : 'chevron'} />
      </button>
    );
  };
  return (
    <div class="np-hop">
      {hop(-1)}
      {card}
      {hop(1)}
    </div>
  );
}

/** A card under the controls that opens where the song comes from; its name says where (`to`). */
function SourceCard({ text, to, icon, onOpen, testid }: { text: string; to: string; icon: 'folder' | 'radio'; onOpen: () => void; testid: string }) {
  return (
    <button class="np-post" onClick={(e) => afterPress(e.currentTarget, onOpen)} aria-label={`${text}: ${to}`} data-testid={testid}>
      <span>{text}</span>
      <Icon name={icon} size={18} />
    </button>
  );
}

/** Shuffle, Previous, Play/Pause, Next, Repeat. */
function NpControls() {
  const shuffle = shuffleOn.value;
  const repeat = repeatMode.value;
  return (
    <div class="np-controls">
      <button
        class={'icon-btn toggle-icon' + (shuffle ? ' on' : '')}
        aria-pressed={shuffle}
        aria-label="Shuffle"
        onClick={() => player.setShuffle(!shuffle)}
        data-testid="np-shuffle"
      >
        <Icon name="shuffle" />
      </button>
      <button class="icon-btn big" aria-label="Previous track" onClick={() => player.prev()} data-testid="np-prev">
        <Icon name="prev" size={36} />
      </button>
      <button class="play-btn" aria-label={playWanted.value ? 'Pause' : 'Play'} onClick={() => player.toggle()} data-testid="np-toggle">
        <PlayPauseIcon size={40} />
      </button>
      <NextButton size={36} class="icon-btn big" testid="np-next" />
      <button
        class={'icon-btn toggle-icon' + (repeat !== 'off' ? ' on' : '')}
        // Three states, not a toggle: its name says which (no aria-pressed).
        aria-label={REPEAT_LABEL[repeat]}
        onClick={() => player.setRepeat(nextRepeat(repeat, endless(playContext.value)))}
        data-testid="np-repeat"
        data-mode={repeat}
      >
        <Icon name={repeat === 'one' ? 'repeatOne' : 'repeat'} />
      </button>
    </div>
  );
}

/**
 * The header, pinned at the top while the sheet scrolls: ✕, "Now Playing", its line (NpFrom) and ⋯.
 * Once the song's title has scrolled under it, it sits over the rows (a line under it) and its line
 * names the song. It writes its height to the scroller's --np-head-h (the scroll padding that keeps
 * focus clear of it) and watches the title against its bottom edge, measured again whenever its
 * height or the scroller (the status bar's inset) changes.
 */
function NpHead({ track }: { track: Track }) {
  const head = useRef<HTMLElement>(null);
  const [under, setUnder] = useState(false);
  useEffect(() => {
    const el = head.current;
    const root = el?.closest<HTMLElement>('.np-scroll');
    const title = root?.querySelector('.np-title');
    if (!el || !root || !title) return;
    let io: IntersectionObserver | null = null;
    let top = -1;
    const measure = () => {
      const h = el.offsetHeight;
      root.style.setProperty('--np-head-h', `${h}px`);
      // Under it once above its bottom edge (the view starts under the status bar's inset).
      const next = (parseFloat(getComputedStyle(root).paddingTop) || 0) + h;
      if (next === top) return;
      top = next;
      io?.disconnect();
      io = new IntersectionObserver((entries) => setUnder(!entries[entries.length - 1].isIntersecting), { root, rootMargin: `${-top}px 0px 100000px 0px` });
      io.observe(title);
    };
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(el, { box: 'border-box' });
    ro?.observe(root);
    return () => {
      ro?.disconnect();
      io?.disconnect();
    };
  }, []);
  return (
    <header ref={head} class={'np-head' + (under ? ' over' : '')}>
      <button class="icon-btn" onClick={() => (nowPlayingOpen.value = false)} aria-label="Close Now Playing" data-testid="np-close">
        <Icon name="down" />
      </button>
      <div class="np-head-title">
        <span class="np-kicker">Now Playing</span>
        <NpFrom track={under ? track : null} />
      </div>
      <button
        class="icon-btn"
        onClick={() => openMenu(track, { track, index: currentIndex.peek(), playing: true })}
        aria-label={`More options for ${track.title}`}
        aria-haspopup="dialog"
        data-testid="np-more"
      >
        <Icon name="more" />
      </button>
    </header>
  );
}

/**
 * The header's line: where the music comes from (P8), "Playing from Home · Latest", or just
 * "Autoplay" for a suggestion (U3), with no count of songs (inserts and suggestions make "3 of 50"
 * meaningless); or, with `track` (its title has scrolled under the header), "<Title> · <Artist>".
 * It changes at once (no transition); a line too long for it scrolls as a ticker (Marquee).
 */
function NpFrom({ track }: { track: Track | null }) {
  const ctx = playContext.value;
  const auto = currentAuto.value;
  const from = track ? `${track.title} · ${track.artist}` : auto ? 'Autoplay' : ctx?.label ? `Playing from ${ctx.label}` : '';
  return (
    <span class="np-from" data-testid="np-from">
      <Marquee text={from} />
    </span>
  );
}

/** A credited artist's page; with their channel known, it opens by that channel, not by a name search. */
function openCredited(a: CreditedArtist): void {
  if (a.channelId) artistChannels.remember(a.name, a.channelId);
  openArtistPage(a.name);
}

/** Artist line in Now Playing: tapping opens the artist page (or a chooser for several). */
function NpArtist({ track }: { track: Track }) {
  const artists = creditedArtists(track);
  const names = artists.map((a) => a.name);
  if (!names.length)
    return (
      <div class="np-artist">
        <Marquee text={track.artist} />
      </div>
    );
  return (
    <div class="np-artist">
      <button
        class="np-link"
        onClick={() => (artists.length === 1 ? openCredited(artists[0]) : (artistChoice.value = artists))}
        aria-label={names.length === 1 ? `Open artist ${names[0]}` : `Choose an artist: ${names.join(', ')}`}
        aria-haspopup={names.length > 1 ? 'dialog' : undefined}
        data-testid="np-artist"
      >
        <Marquee text={track.artist} />
      </button>
    </div>
  );
}

/** Small sheet listing a track's credited artists (from Now Playing). */
export function ArtistChooser() {
  const open = artistChoice.value;
  const sheet = useRef<HTMLDivElement>(null);
  const artists = useSheetContent(open, sheet);
  useModal(open != null, sheet);
  const close = () => (artistChoice.value = null);
  return (
    <div class={'sheet-wrap' + (open ? ' open' : '')} aria-hidden={!open} inert={!open}>
      <div class="scrim" onClick={close} />
      <div class="sheet" ref={sheet} role="dialog" aria-modal="true" aria-label="Choose an artist" data-testid="artist-chooser">
        {artists && (
          <>
            <div class="sheet-head">
              <span class="section-title">Artists</span>
            </div>
            {artists.map((a) => (
              <button key={a.name} class="sheet-item" onClick={() => openCredited(a)} data-testid="chooser-artist">
                <Icon name="artists" size={20} /> <span class="sheet-text">{a.name}</span>
              </button>
            ))}
            <SheetCancel onClose={close} />
          </>
        )}
      </div>
    </div>
  );
}

// ---- Track ⋯ menu ------------------------------------------------------------------

export function TrackMenu() {
  const open = menuTrack.value;
  const sheet = useRef<HTMLDivElement>(null);
  const t = useSheetContent(open, sheet);
  useModal(open != null, sheet);
  const close = () => (menuTrack.value = null);
  const fav = useLiked(t?.id);
  // A track still being looked up (nothing to play yet) can't be queued, shared or liked.
  const known = hasAudio(t);
  // A local song has nothing to share or open elsewhere: Add to queue, Add to playlist and Like.
  const local = isLocal(t);
  const place = local && t ? localPlaceOf(t.id) : undefined;
  // Now Playing's own ⋯ for the playing song: it plays already, so neither Add to queue nor a Remove (D29).
  const held = menuRow.value?.track === t ? menuRow.value : null;
  const playing = held?.playing === true;
  const view = queueView.value;
  const rows = view.runs.flatMap((r) => r.rows);
  // Held on a row of Now Playing's Up next (U3): a Remove too, for that row as the queue has it now. It
  // says "Remove from queue" for a row under Queued by you, else "Remove from Up next". Gone from there
  // (it started playing, or the queue moved), the menu closes rather than act on another song.
  const row = held && !playing ? rows.find((u) => !u.playing && u.index === held.index && u.track.id === held.track.id) : undefined;
  // A song waiting under Queued by you, by its id: only a Remove (from queue, or from Up next for a held
  // list row of the same song), never Add to queue, which would move the waiting copy to the bottom of the run (QB2).
  // It removes the row held, else the first waiting copy.
  const waiting = playing ? undefined : rows.find((u) => u.kind === 'q' && u.track.id === t?.id);
  const removable = row ?? waiting;
  // Opened by a tap on a row's drag handle (TalkBack, which can't drag), it moves the row one place, as a drag would,
  // the playing one too; focus then goes back to the handle. Held or from ⋯, the handle is enough: no Move up or Move down.
  const fromGrip = menuFromGrip.value;
  const gripRow = held && fromGrip ? rows.find((u) => u.index === held.index && u.track.id === held.track.id) : undefined;
  const moves = gripRow ? movesOf(view, shuffleOn.value, gripRow) : null;
  const up = moves?.items[moves.at - 1];
  const down = moves?.items[moves.at + 1];
  const move = (to: UpItem) => {
    if (gripRow && moves) moveRow(gripRow, to, moves.kind, 'grip');
    close();
  };
  // Whether the song waited when this menu opened: once it leaves (it starts playing), the menu
  // closes rather than turn Remove into Add under a finger, as a held row's menu does.
  const opened = useRef<{ t: Track | null; waiting: boolean }>({ t: null, waiting: false });
  if (opened.current.t !== open) opened.current = { t: open, waiting: !!waiting };
  useEffect(() => {
    // From a handle: so does a row that started or stopped playing, whose menu is another now (D29).
    if (open && ((held && !playing && !row) || (opened.current.waiting && !waiting) || (held && fromGrip && gripRow?.playing !== held.playing))) close();
  });
  // The held Up next row moves or goes: focus follows to the row next to it, as after ✕.
  const leaves = (it: UpItem) => {
    if (it === row) refocusAfterMenu(it);
  };
  const add = () => {
    if (row) leaves(row);
    if (t) addToQueue([t]);
    close();
  };
  // Opened on one of your playlists' pages (a row held, or its ⋯): Remove from it, with Undo, as Edit tracks' ✕.
  const pl = menuPlaylist.value && t && playlistHas(menuPlaylist.value, t.id) ? playlistShown(menuPlaylist.value) : null;
  // While its tracks are edited, a tap on the handle opens this menu (TalkBack): Move up and Move down move it there.
  const at = pl && fromGrip && playlistEditing.value === pl.id ? pl.tracks.findIndex((x) => x.id === t?.id) : -1;
  const moveBy = (by: -1 | 1) => {
    if (pl && t) moveInPlaylist(pl.id, t.id, by);
    close();
  };
  return (
    <div class={'sheet-wrap' + (open ? ' open' : '')} aria-hidden={!open} inert={!open}>
      <div class="scrim" onClick={close} />
      <div class="sheet" ref={sheet} role="dialog" aria-modal="true" aria-label="Track options" data-testid="track-menu">
        {t && (
          <>
            <div class="sheet-head">
              <Art track={t} size="sm" />
              <div class="row-text">
                {/* A long title scrolls, as Now Playing's does, while the menu shows. */}
                <div class="row-title">
                  <Marquee text={t.title} active={open != null} />
                </div>
                <div class="row-artist">{t.artist}</div>
              </div>
            </div>
            {!waiting && !playing && (
              <button class="sheet-item" onClick={add} disabled={!known} data-testid="menu-add-queue">
                <Icon name="addQueue" size={20} /> Add to queue
              </button>
            )}
            {removable && (
              <button
                class="sheet-item"
                onClick={() => {
                  leaves(removable);
                  removeWithUndo(removable);
                  close();
                }}
                data-testid="menu-remove-queue"
              >
                <Icon name="close" size={20} /> {removable.kind === 'q' ? 'Remove from queue' : 'Remove from Up next'}
              </button>
            )}
            {(up || at > 0) && (
              <button class="sheet-item" onClick={() => (up ? move(up) : moveBy(-1))} data-testid="menu-move-up">
                <Icon name="up" size={20} /> Move up
              </button>
            )}
            {(down || (pl && at >= 0 && at < pl.tracks.length - 1)) && (
              <button class="sheet-item" onClick={() => (down ? move(down) : moveBy(1))} data-testid="menu-move-down">
                <Icon name="down" size={20} /> Move down
              </button>
            )}
            <button class="sheet-item" onClick={() => addToPlaylist(t)} disabled={!known} data-testid="menu-add-playlist">
              <Icon name="playlistAdd" size={20} /> Add to playlist
            </button>
            {pl && (
              <button
                class="sheet-item"
                onClick={() => {
                  refocusNextRow();
                  removeFromPlaylistWithUndo(pl.id, t.id);
                  close();
                }}
                data-testid="menu-remove-playlist"
              >
                <Icon name="close" size={20} /> <span class="sheet-text">Remove from {pl.name}</span>
              </button>
            )}
            {menuPlaylist.value === RECENTLY_PLAYED && (
              <button
                class="sheet-item"
                onClick={() => {
                  refocusNextRow();
                  removeRecentWithUndo(t);
                  close();
                }}
                data-testid="menu-remove-recent"
              >
                <Icon name="close" size={20} /> <span class="sheet-text">Remove from Recently played</span>
              </button>
            )}
            {!local && (
              <button
                class="sheet-item"
                onClick={() => {
                  close();
                  void shareTrack(t);
                }}
                disabled={!known}
                data-testid="menu-share"
              >
                <Icon name="share" size={20} /> Share
              </button>
            )}
            <button
              class="sheet-item"
              onClick={() => {
                toggleLikeWithUndo(t);
                close();
              }}
              disabled={!known}
              data-testid="menu-like"
            >
              <Icon name={fav ? 'heart' : 'heartOutline'} size={20} /> {fav ? 'Unlike' : 'Like'}
            </button>
            {/* A local song: its album and artist here on the phone (as Gramophone's and Auxio's menus). */}
            {place?.album && (
              <button class="sheet-item" onClick={() => openLocalPage('localAlbum', place.album!)} data-testid="menu-go-album">
                <Icon name="grid" size={20} /> Go to album
              </button>
            )}
            {place && (
              <button class="sheet-item" onClick={() => openLocalPage('localArtist', place.artist)} data-testid="menu-go-artist">
                <Icon name="artists" size={20} /> Go to artist
              </button>
            )}
            {!local && creditedArtists(t).map((a) => (
              <button key={a.name} class="sheet-item" onClick={() => openCredited(a)} data-testid="menu-more-by">
                <Icon name="artists" size={20} /> <span class="sheet-text">More by {a.name}</span>
              </button>
            ))}
            {block.degraded.value && t.ytId && (
              <button
                class="sheet-item"
                onClick={() => {
                  openExternal(youtubeUrl(t.ytId));
                  close();
                }}
                data-testid="menu-open-youtube"
              >
                <Icon name="external" size={20} /> <span class="sheet-text">Open in YouTube</span>
              </button>
            )}
            {!isGlobal(t) && t.postUrl && (
              <button
                class="sheet-item"
                onClick={() => {
                  openPost(t.postUrl);
                  close();
                }}
                data-testid="menu-open-post"
              >
                <Icon name="external" size={20} /> <span class="sheet-text">Open post{t.by ? ` by @${t.by}` : ''}</span>
              </button>
            )}
            {/* Paused, the playing song's ⋯ closes the player too: the mini player's swipe, for TalkBack and keyboards. */}
            {held?.playing && !playWanted.value && (
              <button
                class="sheet-item"
                onClick={() => {
                  close();
                  nowPlayingOpen.value = false;
                  closePlayer();
                  // The menu's opener (in Now Playing) and the mini player are gone: the page's title, as a page closing does.
                  focusCurrentPage();
                }}
                data-testid="menu-close-player"
              >
                <Icon name="close" size={20} /> Close player
              </button>
            )}
            <SheetCancel onClose={close} />
          </>
        )}
      </div>
    </div>
  );
}
