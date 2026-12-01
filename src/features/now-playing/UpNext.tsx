import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useComputed } from '@preact/signals';
import { currentId, currentIndex, currentTrack, moreCanCome, player, playContext, repeatMode, shuffleOn, upNextSections, wrapsTo, type UpItem, type UpNextKind, type UpNextSections } from '../../player';
import { isLocal, type Track } from '../../data/model';
import { online } from '../../core/network';
import { block } from '../../stores/block';
import { settings, updateSettings } from '../../stores/library';
import { isSaved, savedOffline } from '../../stores/savedOffline';
import { glow, glowRow, type Glow } from '../../stores/glow';
import { toast } from '../../stores/toast';
import { PLAYLIST_MAX_SONGS } from '../../stores/playlists';
import { createPlaylistWith } from '../../ui/components/AddToPlaylistSheet';
import { askName } from '../../ui/nav';
import { Icon } from '../../ui/icons';
import { afterPress } from '../../ui/press';
import { haptic } from '../../ui/haptics';
import { useJumpButton } from '../../ui/useJumpButton';
import { Art } from '../../ui/components/Art';
import { MembersTag, longPress } from '../../ui/components/TrackRow';
import { openMenu } from '../../ui/nav';
import { dragRow, holdStill } from '../../ui/rowDrag';
import { UP_NEXT_MAX } from '../../core/guards';
import { plural } from '../../core/text';

type Kind = UpNextKind;

/** After a removal the rows shift up: taps on the buttons column are ignored this long (M2). */
const REMOVE_GUARD_MS = 300;

/** A row's button, or the row held for ⋯, had focus when it moved or went: where focus goes once Up next shows it. */
interface Refocus {
  /** The row: its track (none left: null, the song's title) and section, at this place in the list (or anywhere: null). */
  id: string | null;
  kind?: Kind;
  index: number | null;
  /** Its button: this one, else Remove; or the row itself. */
  button: RowButton | 'main';
  /** Not before this row (the one removed: id and index) has gone. */
  gone?: [string, number];
  /** Given up after this (the player didn't follow). */
  until: number;
}
const REFOCUS_MS = 2000;

/** Where focus goes once Up next shows the change: one at a time, from a row's button or ⋯'s menu. */
let refocus: Refocus | null = null;

type RowButton = 'grip' | 'remove';

const rowAt = (id: string, index: number) => `li[data-section][data-track-id="${CSS.escape(id)}"][data-index="${index}"]`;

function focusRow(root: HTMLElement, r: Refocus): boolean {
  // Not while a menu still holds Now Playing inert: focus can't land there yet.
  if (root.closest('[inert]') || (r.gone && root.querySelector(rowAt(...r.gone)))) return false;
  if (r.id == null) return focusTitle();
  const index = r.index == null ? '' : `[data-index="${r.index}"]`;
  const row = root.querySelector(`li[data-section="${r.kind}"][data-track-id="${CSS.escape(r.id)}"]${index}`);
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

/** The row focus goes to once `li`'s has gone: the next in its part, else the one before, else the next row, else the one before; none: the title. */
function neighbour(li: Element): { id: string | null; kind?: Kind } {
  const rows = [...(li.closest('ol')?.querySelectorAll<HTMLElement>('li[data-section]') ?? [])];
  const at = rows.indexOf(li as HTMLElement);
  const same = (r?: HTMLElement) => (r?.dataset.section === (li as HTMLElement).dataset.section ? r : undefined);
  const to = same(rows[at + 1]) ?? same(rows[at - 1]) ?? rows[at + 1] ?? rows[at - 1];
  return to ? { id: to.dataset.trackId!, kind: to.dataset.section as Kind } : { id: null };
}

/** The song's title in Now Playing: focus with no row left, where a double tap does nothing (useModal's data-refocus too). */
function focusTitle(): true {
  document.querySelector<HTMLElement>('[data-testid="np-title"]')?.focus({ preventScroll: true });
  return true;
}

/**
 * ⋯'s menu moved or removed the Up next row it was held on (`it`): focus goes to the row next to
 * it once Up next shows the change, as after ✕, or with none left to the song's title.
 */
export function refocusAfterMenu(it: UpItem): void {
  const li = document.querySelector(rowAt(it.track.id, it.index));
  if (li) refocus = { ...neighbour(li), index: null, button: 'main', gone: [it.track.id, it.index], until: performance.now() + REFOCUS_MS };
}

/**
 * Where a row can move one place (J3, QB5): its run's rows before and after it, under one heading.
 * Shuffled, only the songs under Queued by you move (D27): the rest are in a random order.
 */
export function movesOf(sec: UpNextSections, shuffled: boolean, it: UpItem): { kind: Kind; items: UpItem[]; at: number } | null {
  const run = sec.runs.find((r) => r.items.includes(it));
  return run && (!shuffled || run.kind === 'queued') ? { kind: run.kind, items: run.items, at: run.items.indexOf(it) } : null;
}

/**
 * Moves `it` to `to`'s place (a drag, an arrow key, or the handle's menu's Move up and Move down): it glows there and a
 * screen reader hears where. Focus goes to its `button` at its new place, if that row's button had it,
 * or after the menu (`button` 'main'), to the row.
 */
export function moveRow(it: UpItem, to: UpItem, kind: Kind, button: RowButton | 'main' | null): void {
  if (button) refocus = { id: it.track.id, kind, index: to.index, button, until: performance.now() + REFOCUS_MS };
  glowRow('queue', it.track.id, to.index);
  void player.move(it.index, to.index, it.track.id);
}

/** A row's art and text. */
function RowBody({ track }: { track: Track }) {
  return (
    <>
      <div class="row-art">
        <Art track={track} size="sm" />
      </div>
      <div class="row-text">
        <div class="row-title">{track.title}</div>
        <div class="row-artist">{track.artist}</div>
        {(isLocal(track) || track.membersOnly) && (
          <div class="row-meta">
            {isLocal(track) && (
              <span class="tag" data-testid="local-tag">
                On this phone
              </span>
            )}
            {track.membersOnly && <MembersTag />}
          </div>
        )}
      </div>
    </>
  );
}

/**
 * [Save as playlist]: New playlist with what Up next shows, the playing song first, then every
 * song after it in play order (the queue is the play order, shuffled or not), each once: the whole
 * rest of the queue, not only the 50 rows shown, and not the songs before the playing one (D26).
 */
function saveQueue(): void {
  const s = player.state.peek();
  const seen = new Set<string>();
  const songs = s.queue.slice(Math.max(0, s.index)).filter((t) => !seen.has(t.id) && (seen.add(t.id), true)).slice(0, PLAYLIST_MAX_SONGS);
  askName({
    title: 'New playlist',
    note: `With ${plural(songs.length, 'track')}`,
    confirm: 'Create',
    run: (name) => createPlaylistWith(name, songs),
  });
}

/** A count Up next shows: "50+" when it may hold more than it shows. */
const upTo = (n: number) => (n >= UP_NEXT_MAX ? `${UP_NEXT_MAX}+` : n);

/**
 * Removes an Up next row with Undo: back at its places by the token the remove gave (J2). Its
 * message says what it left: "queue" is only ever the songs you queued (Queued by you), anything else is Up next. The
 * Undo goes once a new list or another track starts, when "back where it was" no longer means
 * anything.
 */
export function removeWithUndo(it: UpItem): void {
  const s = player.state.peek();
  // A suggestion, or a song's radio's similar song (D28), comes back only while Autoplay is on (and for a
  // suggestion, repeat all off: MusicQueue.restore): else the Undo goes.
  const auto = s.upNext.some((u) => u.index === it.index && u.auto);
  // A row the queue has moved on from (its track at another place now) stays.
  if (s.queue[it.index]?.id !== it.track.id) return;
  const queued = s.upNext.some((u) => u.index === it.index && u.queued);
  const similar = !queued && !auto && playContext.peek()?.mode === 'song';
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
        glowRow('queue', it.track.id);
      }),
    stale: () =>
      playContext.value !== ctx0 ||
      currentId.value !== s.current?.id ||
      (auto && (!settings.value.autoplay || player.state.value.repeat === 'all')) ||
      (similar && !settings.value.autoplay),
    ...(it.track.membersOnly && { membersOnly: true }),
  });
}

/** Offline, a row that can't play is dimmed, as in every list (TrackRow). */
const offClass = (t: Track) => (!online.value && !isSaved(t, savedOffline.value) ? ' off' : '');

/**
 * Now Playing → Up next, under the player, top to bottom as it plays (Spotify's Queue), each
 * song under its own kind's heading (AP1), one each time the kind changes: the songs queued by you,
 * first ("Queued by you", QB6), the list ("Next from <source>", or "Similar tracks" for a song's radio), autoplay ("Autoplay", U3). The
 * playing song is the player above, and what played is in Library → Recently played (D26). Under
 * Repeat all, the list's end closes with the song the wrap plays. A row's handle (⋮⋮, after ✕) moves it under its
 * heading (a queued one within Queued by you, QB5; shuffled, only those): dragged, or focused, with the ↑ ↓ keys;
 * a tap on it opens the row's menu, with Move up and Move down (TalkBack). ✕ removes a row, and held, a row offers
 * Remove from queue (Queued by you) or Remove from Up next (any other row) (U3, J2); both offer Undo.
 */
export function UpNext() {
  const sec = upNextSections.value;
  const shuffle = shuffleOn.value;
  const ctx = playContext.value;
  const total = sec.queued.length + sec.list.length + sec.autoplay.length;
  const guardUntil = useRef(0);
  const guarded = () => performance.now() < guardUntil.current;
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
  /** If button `b` has focus (the keyboard, or a tap), keep focus on `r` after the change. */
  const keepFocus = (b: Element, r: Omit<Refocus, 'until'>) => {
    if (document.activeElement === b) refocus = { ...r, until: performance.now() + REFOCUS_MS };
  };

  const remove = (it: UpItem) => {
    if (guarded()) return false;
    guardUntil.current = performance.now() + REMOVE_GUARD_MS;
    removeWithUndo(it);
    return true;
  };
  // A drag under way ends where it started once Up next changes under it (a song started, rows came or went).
  const cancelDrag = useRef<() => void>(() => {});
  const playing = currentIndex.value;
  useLayoutEffect(() => cancelDrag.current(), [sec, playing]);
  /** A drag let go at `to`'s place: moved there only if both rows are still in one run of Up next, after the song playing. */
  const dropAt = (it: UpItem, to: UpItem, kind: Kind) => {
    const same = (a: UpItem) => (b: UpItem) => a.index === b.index && a.track.id === b.track.id;
    const run = upNextSections.peek().runs.find((r) => r.items.some(same(it)));
    if (run?.items.some(same(to)) && to.index > player.state.peek().index) moveRow(it, to, kind, null);
  };
  /** ↑ ↓ on a focused handle: one place up or down its run, focus staying on the handle. */
  const onGripKey = (e: KeyboardEvent, it: UpItem, kind: Kind, items: UpItem[], k: number) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    // The arrow keys move the row, never the page.
    e.preventDefault();
    const to = items[e.key === 'ArrowUp' ? k - 1 : k + 1];
    if (to) moveRow(it, to, kind, 'grip');
  };

  /** A heading's rows. */
  const rows = (kind: Kind, items: UpItem[]) =>
    items.map((it, k) => {
      return (
        <li
          key={`${it.track.id}:${it.index}`}
          class={'row' + (kind === 'list' ? '' : ` ${kind}`) + offClass(it.track) + (it === glowing?.item ? ' moved' : '')}
          data-testid="upnext-row"
          data-track-id={it.track.id}
          data-index={it.index}
          data-section={kind}
        >
          <button
            class="row-main"
            data-role="main"
            // Offline and not saved: a screen reader hears it can't play, as the dimmed row shows.
            aria-disabled={offClass(it.track) ? true : undefined}
            {...longPress(it.track, it)}
            onClick={(e) => afterPress(e.currentTarget, () => player.skipTo(it.index, it.track.id))}
            aria-label={`Play ${it.track.title} by ${it.track.artist}${{ queued: ', queued', list: '', autoplay: ', autoplay' }[kind]}`}
          >
            <RowBody track={it.track} />
          </button>
          <div class="upnext-actions">
            <button
              class="icon-btn"
              aria-label={`Remove ${it.track.title} from ${kind === 'queued' ? 'queue' : 'Up next'}`}
              onClick={(e) => {
                const b = e.currentTarget;
                const to = neighbour(b.closest('li')!);
                afterPress(b, () => {
                  if (remove(it)) keepFocus(b, { ...to, index: null, button: 'remove', gone: [it.track.id, it.index] });
                });
              }}
              data-role="remove"
              data-testid="upnext-remove"
            >
              <Icon name="close" size={20} />
            </button>
            {/* Reorder within each run, if it has another row. Shuffled, the list's order is random, so only the queued songs, never shuffled (QB3), keep the handle. */}
            {items.length > 1 && (!shuffle || kind === 'queued') ? (
              <button
                class="icon-btn grip"
                aria-label={`Move ${it.track.title}`}
                aria-haspopup="dialog"
                onPointerDown={(e) => (cancelDrag.current = dragRow(e, (to) => dropAt(it, items[to], kind), haptic))}
                onTouchMove={holdStill}
                onKeyDown={(e) => onGripKey(e, it, kind, items, k)}
                onClick={() => openMenu(it.track, it, null, true)}
                data-role="grip"
                data-testid="upnext-drag"
              >
                <Icon name="grip" size={20} />
              </button>
            ) : null}
          </div>
        </li>
      );
    });

  // A song's radio (D28) holds similar tracks, not more of the feed it was tapped in.
  const titles = { queued: 'Queued by you', list: ctx?.mode === 'song' ? 'Similar tracks' : ctx?.label ? `Next from ${ctx.label}` : 'Next from the list', autoplay: 'Autoplay' };
  const repeat = repeatMode.value;
  // Whether suggestions (or a station's next tracks) can still come: the empty line says "Loading…" only then.
  const loading = useComputed(() => {
    const s = player.state.value;
    return moreCanCome({ seed: s.seed ?? s.current, repeat: s.repeat, ctx: s.context, autoplay: settings.value.autoplay, online: online.value, blocked: block.blocked.value != null });
  }).value;
  const current = currentTrack.value;
  const g = glow.value;
  const glowing = movedRow(g?.scope === 'queue' ? g : null, sec.runs.map((r) => r.items));
  return (
    <section ref={root} class="upnext" data-testid="up-next">
      <div class="section-head upnext-head">
        <h3 class="section-title" data-testid="upnext-title">
          Up next
          {(shuffle || repeat !== 'off') && (
            <>
              {' '}
              <span class="upnext-modes">
                {shuffle && <span>· Shuffled </span>}
                {repeat !== 'off' && <span>· {repeat === 'one' ? 'Repeat one' : 'Repeat all'}</span>}
              </span>
            </>
          )}
        </h3>
        {total > 0 && <span class="dim small">{`${upTo(total)} ${total === 1 ? 'track' : 'tracks'}`}</span>}
      </div>
      {current && (
        <div class="upnext-save">
          <button class="link-btn" onClick={saveQueue} data-testid="upnext-save">
            [Save as playlist]
          </button>
        </div>
      )}
      <ol class="list compact">
        {sec.runs.map((r, k) => (
          <Fragment key={k}>
            <li class={'upnext-label' + (r.kind === 'autoplay' ? ' auto' : '')} data-testid={`upnext-${r.kind}-label`} aria-hidden="true">
              {titles[r.kind]}
            </li>
            {rows(r.kind, r.items)}
          </Fragment>
        ))}
      </ol>
      {/* A screen reader hears where the song went (moved, or put back by Undo), as the glow shows it. */}
      <p class="sr-only" aria-live="polite" data-testid="upnext-moved">
        {glowing ? `${g?.to == null ? 'Back at' : 'Moved to'} ${glowing.place} of ${glowing.of}` : ''}
      </p>
      {/* Repeat all: what plays after the list's last song. */}
      {wrapsTo.value && (
        <div class="dim small upnext-empty" data-testid="upnext-wrap">
          <span aria-hidden="true">↻ </span>Then from the top: {wrapsTo.value.title}
        </div>
      )}
      {/* While more is on its way (a station or Home's Shuffle with Autoplay off too); with nothing to come, no line. */}
      {total === 0 && loading && (
        <div class="dim small upnext-empty" data-testid="upnext-loading">
          <span class="loading-text">
            <span class="spinner" aria-hidden="true" /> Loading…
          </span>
        </div>
      )}
      {total === 0 && repeat !== 'all' && !settings.value.autoplay && !loading && (
        <div class="dim small upnext-empty">
          Autoplay is off.{' '}
          {/* The same setting as Settings → Autoplay: suggestions load as usual. Focus goes to the song's title as the line goes. */}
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
        <button class="pixel-btn totop-btn" aria-label="Back to the top of Now Playing" {...jump.props} tabIndex={above ? 0 : -1} aria-hidden={above ? undefined : true} data-testid="np-to-playing">
          <Icon name="up" size={24} />
        </button>
        <div class="pixel-shadow" aria-hidden="true" />
      </div>
    </div>
  );
}

/** The row the glow is on: the moved song where it is now (the copy nearest its target), with its place in its part. */
function movedRow(g: Glow | null, parts: UpItem[][]): { item: UpItem; place: number; of: number } | null {
  if (!g) return null;
  let best: { item: UpItem; place: number; of: number } | null = null;
  for (const part of parts)
    part.forEach((item, k) => {
      // Without a place (an Undo), the first copy.
      const far = (u: UpItem) => (g.to == null ? 0 : Math.abs(u.index - g.to));
      if (item.track.id === g.id && (!best || far(item) < far(best.item))) best = { item, place: k + 1, of: part.length };
    });
  return best;
}
