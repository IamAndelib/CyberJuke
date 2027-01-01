import { signal } from '@preact/signals';
import { Fragment } from 'preact';
import { memo } from 'preact/compat';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  autoplayWouldHelp,
  currentId,
  currentIndex,
  currentPlaysOffline,
  isPlaying,
  player,
  playContext,
  queueView,
  repeatMode,
  shuffleOn,
  wrapsTo,
  type PlayContext,
  type QueueRow,
  type QueueRun,
  type QueueView,
  type UpItem,
} from '../../player';
import { isLocal, type Track } from '../../data/model';
import { online } from '../../core/network';
import { settings, updateSettings } from '../../stores/library';
import { isSaved, savedOffline } from '../../stores/savedOffline';
import { glow, glowRow, type Glow } from '../../stores/glow';
import { toast } from '../../stores/toast';
import { createPlaylistWith } from '../../ui/components/AddToPlaylistSheet';
import { Icon } from '../../ui/icons';
import { afterPress } from '../../ui/press';
import { haptic } from '../../ui/haptics';
import { useJumpButton } from '../../ui/useJumpButton';
import { useChunks } from '../../ui/useChunks';
import { Art } from '../../ui/components/Art';
import { PlayingBadge, longPress } from '../../ui/components/TrackRow';
import { askName, openMenu } from '../../ui/nav';
import { dragRow, holdStill } from '../../ui/rowDrag';
import { plural } from '../../core/text';
import { uniqueBy } from '../../core/unique';

type Kind = QueueRun['heading'];

/** After a removal the rows shift up: taps on the buttons column are ignored this long (M2). */
const REMOVE_GUARD_MS = 300;

/** A row's button, or the row held for ⋯, had focus when it moved or went: where focus goes once Up next shows it. */
interface Refocus {
  /** The row: its track (none left: null, the song's title) and section, at this place in the list (or anywhere: null). */
  id: string | null;
  kind?: Kind;
  index: number | null;
  /** With no index: of the copies, the one nearest this place (a moved row, where the queue put it: QB5 may shift it). */
  near?: number;
  /** Its button: this one, else Remove; or the row itself. */
  button: RowButton | 'main';
  /** Not before this row (the one removed: id, index and section, as its copy in the list may take its place) has gone. */
  gone?: [string, number, string | undefined];
  /** Given up after this (the player didn't follow). */
  until: number;
}
const REFOCUS_MS = 2000;

/** Where focus goes once Up next shows the change: one at a time, from a row's button or ⋯'s menu. */
let refocus: Refocus | null = null;

type RowButton = 'grip' | 'remove';

const rowAt = (id: string, index: number, kind?: string) =>
  `li[data-section${kind ? `="${kind}"` : ''}][data-track-id="${CSS.escape(id)}"][data-index="${index}"]`;

function focusRow(root: HTMLElement, r: Refocus): boolean {
  // Not while a menu still holds Now Playing inert: focus can't land there yet.
  if (root.closest('[inert]') || (r.gone && root.querySelector(rowAt(...r.gone)))) return false;
  if (r.id == null) return focusTitle();
  const index = r.index == null ? '' : `[data-index="${r.index}"]`;
  const rows = [...root.querySelectorAll<HTMLElement>(`li[data-section="${r.kind}"][data-track-id="${CSS.escape(r.id)}"]${index}`)];
  const far = (el: HTMLElement) => (r.near == null ? 0 : Math.abs(Number(el.dataset.index) - r.near));
  const row = rows.reduce<HTMLElement | undefined>((best, el) => (!best || far(el) < far(best) ? el : best), undefined);
  if (!row) return false;
  const pick = r.button === 'main' ? ['main'] : [r.button, 'remove'];
  for (const b of pick) {
    const el = row.querySelector<HTMLButtonElement>(`[data-role="${b}"]:not(:disabled)`);
    if (el) {
      el.focus({ preventScroll: true });
      // From the keyboard, scrolled clear of the pinned header (the scroller's scroll-padding) if it moved
      // under it. Not after a tap: the list mustn't shift under the finger between quick taps (M2).
      if (el.matches(':focus-visible')) el.scrollIntoView({ block: 'nearest' });
      return true;
    }
  }
  return false;
}

/**
 * The row focus goes to once `li`'s has gone: the next under its heading, else the one before, else the next row
 * further down; none: the title. Never onto the playing row (its ✕ would skip the song), so never back up across it.
 */
function neighbour(li: Element): { id: string | null; kind?: Kind } {
  const kind = (li as HTMLElement).dataset.section;
  const inPart = (el: Element | null) => (el instanceof HTMLElement && el.dataset.section === kind && !el.dataset.playing ? el : undefined);
  let down = li.nextElementSibling;
  while (down && !(down instanceof HTMLElement && down.dataset.section && !down.dataset.playing)) down = down.nextElementSibling;
  const to = inPart(li.nextElementSibling) ?? inPart(li.previousElementSibling) ?? (down as HTMLElement | null);
  return to ? { id: to.dataset.trackId!, kind: to.dataset.section as Kind } : { id: null };
}

/** The song's title in Now Playing: focus with no row left, where a double tap does nothing (useModal's data-refocus too). */
function focusTitle(): true {
  document.querySelector<HTMLElement>('[data-testid="np-title"]')?.focus({ preventScroll: true });
  return true;
}

/**
 * ⋯'s menu removed or queued the Up next row it was held on (`it`): focus goes to the row next to
 * it once Up next shows the change, as after ✕, or with none left to the song's title.
 */
export function refocusAfterMenu(it: UpItem): void {
  const li = document.querySelector<HTMLElement>(rowAt(it.track.id, it.index));
  if (li) refocus = { ...neighbour(li), index: null, button: 'main', gone: [it.track.id, it.index, li.dataset.section], until: performance.now() + REFOCUS_MS };
}

/**
 * Where a row can move one place (J3, QB5): among its run's rows, under one heading, the playing one too, which
 * moves as any row and keeps playing (YouTube Music). Shuffled, only the songs under Queued by you move (D27):
 * the rest are in a random order.
 */
export function movesOf(view: QueueView, shuffled: boolean, it: UpItem): { kind: Kind; items: QueueRow[]; at: number } | null {
  const same = (r: QueueRow) => r.index === it.index && r.track.id === it.track.id;
  const run = view.runs.find((r) => r.rows.some(same));
  if (!run || (shuffled && run.heading !== 'queued')) return null;
  return { kind: run.heading, items: run.rows, at: run.rows.findIndex(same) };
}

/**
 * Moves `it` to `to`'s place (a drag, an arrow key, or the handle's menu's Move up and Move down): it glows there and a
 * screen reader hears where. Focus goes to its `button` at its new place, if that row's button had it.
 */
export function moveRow(it: UpItem, to: UpItem, kind: Kind, button: RowButton | null): void {
  // Near `to`, not at it: the queued songs stay right after the playing one (QB3), so a move past it may land a place off.
  if (button)
    refocus = { id: it.track.id, kind, index: null, near: to.index, button, gone: [it.track.id, it.index, kind], until: performance.now() + REFOCUS_MS };
  glowRow('queue', it.track.id, kind, to.index);
  void player.move(it.index, to.index, it.track.id);
}

/** A row's art and text; the playing one marked as in every list (TrackRow). */
function RowBody({ track, playing }: { track: Track; playing: boolean }) {
  return (
    <>
      <div class="row-art">
        <Art track={track} size="sm" />
        {playing && <PlayingBadge />}
      </div>
      <div class="row-text">
        <div class="row-title">{track.title}</div>
        <div class="row-artist">{track.artist}</div>
        {isLocal(track) && (
          <div class="row-meta">
            <span class="tag" data-testid="local-tag">
              On this phone
            </span>
          </div>
        )}
      </div>
    </>
  );
}

/**
 * [Save as playlist]: New playlist with the whole queue in play order, shuffled or not, each song once (D26).
 */
function saveQueue(): void {
  const songs = uniqueBy(player.state.peek().queue, (t) => t.id);
  askName({
    title: 'New playlist',
    note: `With ${plural(songs.length, 'track')}`,
    confirm: 'Create',
    run: (name) => createPlaylistWith(name, songs),
  });
}

/** The list whose rows are folded: another one starts open. Queued by you's own fold is kept as you left it (settings). */
const foldedList = signal<PlayContext | null>(null);

/** The player's state when ✕ removed the playing row, until a new one comes. */
let removingFrom: unknown = null;

/**
 * Removes an Up next row with Undo: back at its places by the token the remove gave (J2). Its
 * message says what it left: "queue" is only ever the songs you queued (Queued by you), anything else is Up next. The
 * Undo goes once a new list or another track starts, when "back where it was" no longer means
 * anything.
 */
export function removeWithUndo(it: UpItem): void {
  const s = player.state.peek();
  // A row the queue has moved on from (its track at another place now) stays.
  if (s.queue[it.index]?.id !== it.track.id) return;
  // The song playing: the next one plays, and the Undo goes once another starts after that one.
  let playing = s.current?.id ?? null;
  const stops = it.index === s.index;
  // Its row stays until the player answers (native: showRemoved leaves the playing row): a second ✕ before then is the same one.
  if (stops && removingFrom === s) return;
  if (stops) removingFrom = s;
  const kind = s.queueKinds[it.index];
  // A suggestion, or a song's radio's similar song (D28), comes back only while Autoplay is on (and for a
  // suggestion, repeat all off: MusicQueue.restore): else the Undo goes.
  const auto = kind === 'a';
  const queued = kind === 'q';
  const similar = !queued && !auto && playContext.peek()?.mode === 'song';
  // The playing last song: the player stopped on the first (J2), so Undo plays it again.
  const resume = stops && it.index === s.queue.length - 1 && s.repeat !== 'all' && s.isPlaying;
  const removal = player.remove(it.index, it.track.id);
  const ctx0 = playContext.peek();
  toast(queued ? 'Removed from queue' : 'Removed from Up next', undefined, {
    label: 'Undo',
    // The glow starts once the song is back, so a slow restore doesn't eat into it. A ✕ that removed
    // nothing (the queue had moved on: no token) has nothing to put back, and nothing glows.
    run: () =>
      void removal.then(async (r) => {
        if (!r) return;
        await player.restore(r);
        if (resume) void player.play();
        glowRow('queue', it.track.id, auto ? 'autoplay' : queued || kind === 'o' ? 'queued' : 'list');
      }),
    stale: () => {
      const id = currentId.value;
      if (stops && id !== playing && playing === it.track.id) playing = id;
      return (
        playContext.value !== ctx0 ||
        id !== playing ||
        (auto && (!settings.value.autoplay || repeatMode.value === 'all')) ||
        (similar && !settings.value.autoplay)
      );
    },
    ...(it.track.membersOnly && { membersOnly: true }),
  });
}

/**
 * [Clear] in Queued by you's heading (QB9): its songs still to come go at once, the playing one and everything else
 * stay. One Undo puts them all back; it goes as ✕'s does, once a new list or another track starts.
 */
function clearQueue(): void {
  const { queue, queueKinds } = player.state.peek();
  const songs = queue.filter((_, j) => queueKinds[j] === 'q');
  if (!songs.length) return;
  const [ctx0, id0] = [playContext.peek(), currentId.peek()];
  const removal = player.clearQueued();
  toast('Queue cleared', undefined, {
    label: 'Undo',
    run: () => void removal.then((r) => player.restore(r)),
    stale: () => playContext.value !== ctx0 || currentId.value !== id0,
    ...(songs.some((t) => t.membersOnly) && { membersOnly: true }),
  });
}

/** Taps on the ✕ column, and on a heading's [Turn off] (it moves to where [Clear] was), are ignored until then, after a removal (REMOVE_GUARD_MS). */
let guardUntil = 0;
/** A drag under way: it ends where it started once Up next changes under it (a song started, rows came or went). */
let cancelDrag: () => void = () => {};

/**
 * ✕ on row `it`: removed with Undo, focus staying in the list (on the row next to it) if the button had it; on the
 * playing row, the song's title, which names the song now playing.
 */
function onRemove(b: HTMLButtonElement, it: QueueRow): void {
  const li = b.closest('li')!;
  const section = li.dataset.section;
  const to = it.playing ? { id: null } : neighbour(li);
  afterPress(b, () => {
    if (performance.now() < guardUntil) return;
    guardUntil = performance.now() + REMOVE_GUARD_MS;
    removeWithUndo(it);
    if (document.activeElement === b)
      refocus = { ...to, index: null, button: 'remove', gone: [it.track.id, it.index, section], until: performance.now() + REFOCUS_MS };
  });
}

/** A tap on a row plays it there; on the playing one, as in every list (TrackRow): paused it resumes, playing it goes on. */
function tapRow({ track, index, playing }: QueueRow): void {
  if (!playing) void player.skipTo(index, track.id);
  else if (!isPlaying.peek()) void player.play();
}

/** A drag let go at place `to` of its run: moved there if the row is still where it was in Up next. */
function dropAt(it: QueueRow, to: number): void {
  const m = movesOf(queueView.peek(), shuffleOn.peek(), it);
  const target = m?.items[to];
  if (m && target && target !== m.items[m.at]) moveRow(it, target, m.kind, null);
}

/** ↑ ↓ on a focused handle: one place up or down its run, focus staying on the handle. */
function onGripKey(e: KeyboardEvent, it: QueueRow): void {
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  // The arrow keys move the row, never the page.
  e.preventDefault();
  const m = movesOf(queueView.peek(), shuffleOn.peek(), it);
  const to = m?.items[m.at + (e.key === 'ArrowUp' ? -1 : 1)];
  if (m && to) moveRow(it, to, m.kind, 'grip');
}

/**
 * A row of Up next. Memoised: a change re-renders only the rows it changed (queueView keeps the others' objects), and
 * a position tick none. The playing one is marked as in every list (TrackRow), with its ✕ (the next song plays)
 * and handle as any row; held, it opens the playing song's menu (D29). Offline, a row that can't play is dimmed, as in every list.
 */
export const UpRow = memo(function UpRow({ row, kind, handle, lit }: { row: QueueRow; kind: Kind; handle: boolean; lit: boolean }) {
  const { track, index, playing } = row;
  const off = !online.value && !(playing ? currentPlaysOffline.value : isSaved(track, savedOffline.value));
  return (
    <li
      class={'row' + (playing ? ' is-current' : kind === 'list' ? '' : ` ${kind}`) + (off ? ' off' : '') + (lit ? ' moved' : '')}
      data-testid={playing ? 'upnext-playing' : 'upnext-row'}
      data-track-id={track.id}
      data-index={index}
      data-section={kind}
      data-playing={playing || undefined}
    >
      <button
        class="row-main"
        data-role="main"
        // Offline and not saved: a screen reader hears it can't play, as the dimmed row shows.
        aria-disabled={off || undefined}
        aria-current={playing || undefined}
        {...longPress(track, row)}
        onClick={(e) => afterPress(e.currentTarget, () => tapRow(row))}
        aria-label={`Play ${track.title} by ${track.artist}${playing ? ', playing' : { queued: ', queued', list: '', autoplay: ', autoplay' }[kind]}`}
      >
        <RowBody track={track} playing={playing} />
      </button>
      <div class="upnext-actions">
        <button
          class="icon-btn"
          aria-label={playing ? `Skip and remove ${track.title}` : `Remove ${track.title} from ${kind === 'queued' ? 'queue' : 'Up next'}`}
          onClick={(e) => onRemove(e.currentTarget, row)}
          data-role="remove"
          data-testid="upnext-remove"
        >
          <Icon name="close" size={20} />
        </button>
        {handle && (
          <button
            class="icon-btn grip"
            aria-label={`Move ${track.title}`}
            aria-haspopup="dialog"
            onPointerDown={(e) => (cancelDrag = dragRow(e, (to) => dropAt(row, to), haptic))}
            onTouchMove={holdStill}
            onKeyDown={(e) => onGripKey(e, row)}
            onClick={() => openMenu(track, row, null, true)}
            data-role="grip"
            data-testid="upnext-drag"
          >
            <Icon name="grip" size={20} />
          </button>
        )}
      </div>
    </li>
  );
});

/**
 * A run's first `n` rows, each with a handle if it has somewhere to move: another row under its heading, not shuffled away (movesOf).
 * `lit` glows (just moved); `started`: the playing row glows, the song that just started (that one row, not every row of its id).
 */
function runRows(run: QueueRun, n: number, shuffle: boolean, lit: QueueRow | undefined, started: boolean) {
  const handle = (!shuffle || run.heading === 'queued') && run.rows.length > 1;
  return run.rows
    .slice(0, n)
    .map((row) => <UpRow key={`${row.track.id}:${row.index}`} row={row} kind={run.heading} handle={handle} lit={row === lit || (started && row.playing)} />);
}

/**
 * Now Playing → Up next, under the player, laid out as Spotify's: the songs queued by you on top ("Queued by you",
 * QB6: they play right after the playing one), then the list whole as the major players show it (Metrolist,
 * InnerTune, YouTube Music), the playing track marked in its row (Home's look), nothing above or below it hidden
 * ("Next from <source>", or "Similar tracks" for a song's radio), then autoplay ("Autoplay", U3), each under its
 * heading (AP1). Under Repeat all, the list's end closes with the song the wrap plays. A row's handle
 * (⋮⋮, after ✕) moves it under its heading, past the playing row too, which moves as well (a queued one within Queued by you,
 * QB5; shuffled, only those): dragged, or focused, with the ↑ ↓ keys; a tap on it opens the row's menu, with Move
 * up and Move down (TalkBack). Queued by you (QB10) and the list fold to their heading ([-]/[+]), only when you fold them, and the playing
 * row in them stays. ✕ removes a row, and held, a row offers Remove from queue (Queued by you) or Remove
 * from Up next (any other row) (U3, J2); both offer Undo. Nothing scrolls by itself.
 */
export function UpNext() {
  const view = queueView.value;
  const shuffle = shuffleOn.value;
  const ctx = playContext.value;
  const root = useRef<HTMLElement>(null);
  // A move or removal re-renders the rows (keyed by place): focus goes back once they show it, and
  // Now Playing is no longer inert under a closing menu (each frame until then).
  useLayoutEffect(() => {
    const retry = () => {
      const r = refocus;
      if (!r || !root.current) return;
      if (performance.now() > r.until || focusRow(root.current, r)) refocus = null;
      else requestAnimationFrame(retry);
    };
    retry();
  });
  const playing = currentIndex.value;
  useLayoutEffect(() => cancelDrag(), [view, playing]);
  // Another song starts while Up next shows: its row glows a moment (not on opening, nor on a move of the playing row).
  const song = currentId.value;
  const lastSong = useRef(song);
  useEffect(() => {
    if (song && lastSong.current && song !== lastSong.current) glowRow('started', song);
    lastSong.current = song;
  }, [song]);

  // A song's radio (D28) holds similar tracks, not more of the feed it was tapped in.
  const titles = {
    queued: 'Queued by you',
    list: ctx?.mode === 'song' ? 'Similar tracks' : ctx?.label ? `Next from ${ctx.label}` : 'Next from the list',
    autoplay: 'Autoplay',
  };
  const repeat = repeatMode.value;
  const total = view.runs.reduce((n, r) => n + r.rows.length, 0);
  // Nothing after the playing row in play order (or nothing at all): the queued tracks on top come after it.
  const atEnd = playing >= total - 1;
  const g = glow.value;
  const glowing = movedRow(g?.scope === 'queue' ? g : null, view.runs);
  // A long queue (up to 2000 tracks) in chunks from the top, as Liked: then more as you scroll down to them.
  // Opening Now Playing, or Next, renders a chunk of rows, not all of them, wherever the playing one is.
  const folded = { queued: settings.value.queueFolded, list: !!ctx && foldedList.value === ctx, autoplay: false };
  const runs = view.runs.map((r) => (folded[r.heading] ? { ...r, rows: r.rows.filter((x) => x.playing) } : r));
  const { shown, sentinel, more } = useChunks(
    runs.reduce((n, r) => n + r.rows.length, 0),
    null,
  );
  // A heading's songs still to come: of the queued ones and under Repeat all, all but the one playing.
  const waiting = (r: QueueRun) => r.rows.filter((x) => (r.heading === 'queued' || repeat === 'all' ? !x.playing : x.index > playing)).length;
  // Nothing under it but the playing one: nothing to fold.
  const folds = (r: QueueRun) => r.heading !== 'autoplay' && r.rows.some((x) => !x.playing);
  const fold = (kind: Kind) => {
    if (kind === 'queued') updateSettings({ queueFolded: !folded.queued });
    else foldedList.value = folded.list ? null : ctx;
  };
  const title = (r: QueueRun) => {
    const n = waiting(r);
    // Nothing of it is still to come, so not "Next"; nor "Played", started further down.
    const name = repeat !== 'all' && r.rows.every((x) => x.index < playing) ? titles[r.heading].replace(/^Next from/, 'From') : titles[r.heading];
    return folded[r.heading] && n ? `${name} · ${n}` : name;
  };
  // The list's run (the one with the playing track's list): its heading says Shuffle and Repeat.
  const listRun = view.runs.findIndex((r) => r.heading === 'list');
  // Each run's first row's place in the list as shown.
  const starts = runs.map((_, k) => runs.slice(0, k).reduce((n, r) => n + r.rows.length, 0));
  // Each run keyed by its heading and how many came before it, so Queued by you showing or going doesn't remount the list.
  const keys = view.runs.map((r, k) => `${r.heading}:${view.runs.slice(0, k).filter((x) => x.heading === r.heading).length}`);
  return (
    // No heading of its own and no count (the maintainer: redundant); the region keeps its name for screen readers.
    <section ref={root} class="upnext" aria-label="Up next" data-testid="up-next">
      {/* On a row of its own, at the left, above the first block's heading. */}
      {total > 0 && (
        <button class="link-btn upnext-save" onClick={saveQueue} data-testid="upnext-save">
          [Save as playlist]
        </button>
      )}
      <ol class="list compact">
        {runs.map(
          (r, k) =>
            starts[k] < shown && (
              <Fragment key={keys[k]}>
                <li class={'upnext-label' + (r.heading === 'autoplay' ? ' auto' : '')} data-testid={`upnext-${r.heading}-label`}>
                  {/* What Autoplay brings (its own run, or a song radio's similar tracks) can be turned off where it shows, as the end line turns it on. */}
                  {settings.value.autoplay && (r.heading === 'autoplay' || (r.heading === 'list' && ctx?.mode === 'song')) && (
                    <button
                      class="link-btn upnext-turn"
                      aria-label="Turn off Autoplay"
                      onClick={() => {
                        if (performance.now() < guardUntil) return;
                        updateSettings({ autoplay: false });
                        focusTitle();
                      }}
                      data-testid="upnext-autoplay-off"
                    >
                      {/* Under Similar tracks it says what goes off: Autoplay, everywhere, as in Settings. */}
                      {r.heading === 'autoplay' ? '[Turn off]' : '[Turn off Autoplay]'}
                    </button>
                  )}
                  {/* Not over the playing one alone: nothing of it waits. */}
                  {r.heading === 'queued' && waiting(view.runs[k]) > 0 && (
                    <button
                      class="link-btn upnext-turn"
                      aria-label="Clear queue"
                      onClick={(e) =>
                        afterPress(e.currentTarget, () => {
                          guardUntil = performance.now() + REMOVE_GUARD_MS;
                          clearQueue();
                          focusTitle();
                        })
                      }
                      data-testid="upnext-clear"
                    >
                      [Clear]
                    </button>
                  )}
                  {/* The heading's words, without the button: its title, and on the list's the modes. */}
                  <span class="upnext-title">
                    {folds(view.runs[k]) ? (
                      <button class="disclosure" aria-expanded={!folded[r.heading]} onClick={() => fold(r.heading)} data-testid="upnext-fold">
                        {title(view.runs[k])}
                      </button>
                    ) : (
                      title(view.runs[k])
                    )}
                    {/* The list's own heading says Shuffle and Repeat, never Queued by you or Autoplay (M4). */}
                    {/* The space goes before the span: one starting an inline-block collapses. */}
                    {k === listRun && (shuffle || repeat !== 'off') && (
                      <>
                        {' '}
                        <span class="upnext-modes" data-testid="upnext-modes">
                          {[shuffle && 'Shuffled', repeat === 'one' && 'Repeat one', repeat === 'all' && 'Repeat all']
                            .filter(Boolean)
                            .map((m) => '· ' + m)
                            .join(' ')}
                        </span>
                      </>
                    )}
                  </span>
                </li>
                {runRows(r, shown - starts[k], shuffle, glowing?.item, g?.scope === 'started')}
              </Fragment>
            ),
        )}
      </ol>
      {more && <div ref={sentinel} class="list-foot" aria-hidden="true" />}
      {/* A screen reader hears where the song went (moved, or put back by Undo), as the glow shows it. */}
      <p class="sr-only" aria-live="polite" data-testid="upnext-moved">
        {glowing ? `${g?.to == null ? 'Back at' : 'Moved to'} ${glowing.place} of ${glowing.of}` : ''}
      </p>
      {/* Repeat all: what plays after the list's last song. */}
      {wrapsTo.value && !more && (
        <div class="dim small upnext-empty" data-testid="upnext-wrap">
          <span aria-hidden="true">↻ </span>Then from the top: {wrapsTo.value.title}
        </div>
      )}
      {/* While more is actually loading (a station or Home's Shuffle with Autoplay off too); with nothing to come, no line. */}
      {view.loading && (
        <div class="dim small upnext-empty" data-testid="upnext-loading">
          <span class="loading-text">
            <span class="spinner" aria-hidden="true" /> Loading…
          </span>
        </div>
      )}
      {atEnd && !settings.value.autoplay && autoplayWouldHelp.value && !view.loading && (
        <div class="dim small upnext-empty">
          Autoplay is off. {/* The same setting as Settings → Autoplay: suggestions load as usual. Focus goes to the song's title as the line goes. */}
          <button
            class="link-btn"
            aria-label="Turn on Autoplay"
            onClick={() => {
              updateSettings({ autoplay: true });
              focusTitle();
            }}
            data-testid="upnext-autoplay-on"
          >
            [Turn on]
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * An arrow over the bottom of Now Playing, once the player's buttons have scrolled out of view above
 * (you went down into Up next): it scrolls the sheet back to its top, the player and the song playing.
 * Back-to-top's button (ui/useJumpButton), the last child of the sheet's scroller `.np-scroll`, as
 * on a screen. "Above the view" is an IntersectionObserver whose view reaches 100000px below the
 * scroller: the buttons are "not intersecting" exactly when they are above, and a fling from below
 * to above crosses that edge. Focus on the arrow (the keyboard, TalkBack) goes to the song's title, as
 * the arrow hides.
 */
export function ToPlaying() {
  const dock = useRef<HTMLDivElement>(null);
  const [above, setAbove] = useState(false);
  const scroller = () => dock.current?.closest<HTMLElement>('.np-scroll') ?? null;
  const jump = useJumpButton(scroller, {
    before: () => {
      if (dock.current?.contains(document.activeElement)) focusTitle();
    },
  });
  useEffect(() => {
    const root = scroller();
    const controls = root?.querySelector('.np-controls');
    if (!root || !controls) return;
    // The view starts under the status bar: the root's top edge moves down by its top padding.
    const top = parseFloat(getComputedStyle(root).paddingTop) || 0;
    const io = new IntersectionObserver((entries) => setAbove(!entries[entries.length - 1].isIntersecting), { root, rootMargin: `${-top}px 0px 100000px 0px` });
    io.observe(controls);
    return () => io.disconnect();
  }, []);
  return (
    <div class="totop-dock" ref={dock}>
      <div class={'totop' + (above ? ' on' : '')}>
        <button
          class="pixel-btn totop-btn"
          aria-label="Back to the top of Now Playing"
          {...jump.props}
          tabIndex={above ? 0 : -1}
          aria-hidden={above ? undefined : true}
          data-testid="np-to-playing"
        >
          <Icon name="up" size={24} />
        </button>
        <div class="pixel-shadow" aria-hidden="true" />
      </div>
    </div>
  );
}

/** The row the glow is on: the moved song where it is now (under its heading, the copy nearest its target), with its place there. */
function movedRow(g: Glow | null, runs: QueueRun[]): { item: QueueRow; place: number; of: number } | null {
  if (!g) return null;
  let best: { item: QueueRow; place: number; of: number } | null = null;
  for (const { heading, rows } of runs)
    rows.forEach((item, k) => {
      // Without a place (an Undo), the first copy.
      const far = (u: QueueRow) => (g.to == null ? 0 : Math.abs(u.index - g.to));
      if (heading === g.section && g.ids.has(item.track.id) && (!best || far(item) < far(best.item))) best = { item, place: k + 1, of: rows.length };
    });
  return best;
}
