import { effect } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  canSkipNext,
  currentAuto,
  currentIndex,
  currentTrack,
  endless,
  hasCurrent,
  isBuffering,
  isPlaying,
  livePosition,
  nextRepeat,
  onAir,
  playContext,
  player,
  playWanted,
  positionSample,
  repeatMode,
  shuffleOn,
  sleepTimer,
  waitingForNetwork,
} from '../../player';
import { toggleLikeWithToast } from '../../stores/undo';
import { Icon } from '../../ui/icons';
import {
  artistChoice,
  contextPage,
  type Page,
  lyricsOpen,
  nowPlayingOpen,
  openContextPage,
  openGenrePage,
  openLocalList,
  openMenu,
  openStation,
} from '../../ui/nav';
import { openPost } from '../../ui/links';
import { creditedArtists } from '../../data/artists';
import { isGlobal, isLocal, isSignal, type Track } from '../../data/model';
import { dialNeighbour, stationOfTrackId } from '../../player/radio';
import { localFolderOf, localGroups } from '../../stores/local';
import { playlistShown } from '../../stores/playlists';
import { addToPlaylist } from '../../ui/components/AddToPlaylistSheet';
import { tuneStation } from '../../ui/playAll';
import { closePlayer, playerShown } from '../../ui/playerShown';
import { hasAudio } from '../../core/guards';
import { online } from '../../core/network';
import { OFFLINE } from '../../core/offlineText';
import { Art } from '../../ui/components/Art';
import { BlockBanner } from '../../ui/components/BlockBanner';
import { OFFLINE_REASON_ID, OfflineLine } from '../../ui/components/OfflineLine';
import { Marquee } from './Marquee';
import { LyricsPanel } from './Lyrics';
import { ToPlaying, UpNext } from './UpNext';
import { useModal } from '../../ui/useModal';
import { useLiked } from '../../ui/useFavs';
import { afterPress } from '../../ui/press';

import { SeekBar } from './SeekBar';
import { MiniSleep, SleepChip } from './SleepTimer';
import { useSwipeToClose } from './swipeToClose';
import { openCredited } from './TrackMenu';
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
      <button
        class="mini-open"
        onClick={() => (nowPlayingOpen.value = true)}
        aria-label={`Now playing: ${t.title} by ${t.artist}.${sleepTimer.value ? ' Sleep timer on.' : ''} Open Now Playing`}
        data-testid="mini-open"
      >
        <span class="mini-art">
          <Art track={t} size="sm" />
          <MiniSleep />
        </span>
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
    <button class={'icon-btn like' + (fav ? ' on' : '')} aria-pressed={fav} aria-label="Like" onClick={() => toggleLikeWithToast(track)} data-testid="np-like">
      <Icon name={fav ? 'heart' : 'heartOutline'} size={28} />
    </button>
  );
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
          {/* YouTube limiting us, or changed: the app's banners, which the sheet covers too. */}
          <BlockBanner />
          <div class="np-grab" aria-hidden="true" data-testid="np-grab">
            <span />
          </div>
          <NpHead track={t} />

          <div class={'np-art dos' + (showLyrics ? ' lyrics' : '')}>
            <div class="dos-frame">
              {showLyrics ? (
                <LyricsPanel track={t} />
              ) : (
                <button
                  class="np-art-btn"
                  onClick={(e) => afterPress(e.currentTarget, () => (lyricsOpen.value = true))}
                  aria-label="Show lyrics"
                  data-testid="np-art"
                >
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
              <button
                class="icon-btn"
                aria-label="Add to playlist"
                aria-haspopup="dialog"
                onClick={() => addToPlaylist(t)}
                disabled={!hasAudio(t)}
                data-testid="np-add-playlist"
              >
                <Icon name="playlistAdd" size={28} />
              </button>
              <NpLike track={t} />
            </div>
            {((t.genre && !isSignal(t)) || sleepTimer.value) && (
              <div class="np-tags">
                {/* A station track's "genre" is its station's callsign, shown below instead. */}
                {t.genre && !isSignal(t) && (
                  <button class="chip np-genre" onClick={() => openGenrePage(t.genre)} aria-label={`Open genre ${t.genre}`} data-testid="np-genre">
                    <span class="np-genre-text">{t.genre}</span>
                  </button>
                )}
                <SleepChip />
              </div>
            )}
          </div>

          <SeekBar />
          <NpControls />

          {/* Where the song comes from: a card that goes there (the post, Library → Local, its station), or where there is no place to open (Global, a station that has gone), a caption. */}
          {isLocal(t) ? (
            <SourceCard
              text={`On this phone${localFolderOf(t.id) ? ` · ${localFolderOf(t.id)}` : ''}`}
              to="open Local in Library"
              icon="folder"
              onOpen={openLocalList}
              testid="np-local"
            />
          ) : isGlobal(t) ? (
            <p class="np-source" data-testid="np-global">
              From Global
            </p>
          ) : isSignal(t) ? (
            <SignalSource track={t} />
          ) : (
            t.by && (
              <button class="np-post" onClick={() => openPost(t.postUrl)} data-testid="np-post">
                <span>
                  Posted by <b>@{t.by}</b>
                  {t.postTitle && <span class="np-post-title">“{t.postTitle}”</span>}
                </span>
                <Icon name="external" size={18} />
              </button>
            )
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
      <NpTitle track={under ? track : null} />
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

/** A list's page is still there: a deleted playlist, or a local album or artist whose songs are gone, has none. */
function pageShown(page: Page): boolean {
  if (page.kind === 'userPlaylist') return !!playlistShown(page.id);
  if (page.kind === 'localAlbum') return localGroups.value.albums.some((a) => a.key === page.key);
  if (page.kind === 'localArtist') return localGroups.value.artists.some((a) => a.key === page.key);
  return true;
}

/**
 * The header's title and line: where the music comes from (P8), "Playing from Home · Latest", or just
 * "Autoplay" for a suggestion (U3), with no count of songs (inserts and suggestions make "3 of 50"
 * meaningless); or, with `track` (its title has scrolled under the header), "<Title> · <Artist>".
 * It changes at once (no transition); a line too long for it scrolls as a ticker (Marquee).
 * A list with a page (nav.contextPage: Liked, a playlist, an album, a genre…) or a station playing
 * makes the title a button that opens it, as YouTube Music's "Playing from" does; else (or once that page is gone) text.
 */
function NpTitle({ track }: { track: Track | null }) {
  const ctx = playContext.value;
  const auto = currentAuto.value;
  const from = track ? `${track.title} · ${track.artist}` : auto ? 'Autoplay' : ctx?.label ? `Playing from ${ctx.label}` : '';
  const page = track || auto ? null : contextPage(ctx);
  const station = track || auto ? null : onAir.value;
  const open = page && pageShown(page) ? () => openContextPage(page) : station ? () => openStation(station.id) : null;
  const body = (
    <>
      <span class="np-kicker">Now Playing</span>
      <span class="np-from" data-testid="np-from">
        <Marquee text={from} />
      </span>
    </>
  );
  return open ? (
    <button class="np-head-title np-head-link" onClick={(e) => afterPress(e.currentTarget, open)} aria-label={`${from}: open it`} data-testid="np-from-open">
      {body}
    </button>
  ) : (
    <div class="np-head-title">{body}</div>
  );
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
