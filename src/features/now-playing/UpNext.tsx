import { Fragment } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { currentId, currentIndex, currentPlaysOffline, currentTrack, isPlaying, player, playContext, previousTracks, repeatMode, shuffleOn, upNextSections, type PlayContext, type UpItem, type UpNextKind } from '../../player';
import { isLocal, type Track } from '../../data/model';
import { online } from '../../core/network';
import { settings } from '../../stores/library';
import { isSaved, savedOffline } from '../../stores/savedOffline';
import { glow, glowRow, type Glow } from '../../stores/glow';
import { toast } from '../../stores/toast';
import { PLAYLISTS_MAX, PLAYLIST_MAX_SONGS, createPlaylist } from '../../stores/playlists';
import { askName } from '../../ui/nav';
import { Icon } from '../../ui/icons';
import { afterPress } from '../../ui/press';
import { useJumpButton } from '../../ui/useJumpButton';
import { Art } from '../../ui/components/Art';
import { Bars, longPress } from '../../ui/components/TrackRow';
import { UP_NEXT_MAX } from '../../core/guards';
import { plural } from '../../core/text';

type Kind = UpNextKind;

/**
 * "[+] Played": open for the list it was opened on (across closing Now Playing and track
 * changes), folded again when a new list starts. Folded by default, as history is elsewhere.
 */
const playedOpenFor = signal<PlayContext | null | undefined>(undefined);

/** After a removal the rows shift up: taps on the buttons column are ignored this long (M2). */
const REMOVE_GUARD_MS = 300;

/** A row's button had focus when it moved or went: where focus goes once Up next shows it. */
interface Refocus {
  /** The row: its track and section (any: null), at this place in the list (or anywhere: null). */
  id: string;
  kind: Kind | null;
  index: number | null;
  /** Its button: this one, else (disabled at the end of the section) the other arrow, else Remove. */
  button: RowButton;
  /** Not before this row (the one removed: id and index) has gone. */
  gone?: [string, number];
  /** Given up after this (the player didn't follow). */
  until: number;
}
const REFOCUS_MS = 2000;

type RowButton = 'up' | 'down' | 'remove';

const rowAt = (id: string, index: number) => `li[data-section][data-track-id="${CSS.escape(id)}"][data-index="${index}"]`;

function focusRow(root: HTMLElement, r: Refocus): boolean {
  if (r.gone && root.querySelector(rowAt(...r.gone))) return false;
  const index = r.index == null ? '' : `[data-index="${r.index}"]`;
  const section = r.kind == null ? '' : `[data-section="${r.kind}"]`;
  const row = root.querySelector(`li${section}[data-track-id="${CSS.escape(r.id)}"]${index}`);
  if (!row) return false;
  const pick: RowButton[] = [r.button, r.button === 'up' ? 'down' : 'up', 'remove'];
  for (const b of pick) {
    const el = row.querySelector<HTMLButtonElement>(`[data-role="${b}"]:not(:disabled)`);
    if (el) {
      el.focus({ preventScroll: true });
      return true;
    }
  }
  return false;
}

/** A row's art and text; the playing track's art carries the visualiser (or ⏸), as in every list. */
function RowBody({ track, playing }: { track: Track; playing?: boolean }) {
  return (
    <>
      <div class="row-art">
        <Art track={track} size="sm" />
        {playing != null && <div class="row-art-badge">{playing ? <Bars /> : <Icon name="pause" size={18} />}</div>}
      </div>
      <div class="row-text">
        <div class="row-title">{track.title}</div>
        <div class="row-artist">{track.artist}</div>
        {isLocal(track) && (
          <div class="row-meta">
            <span class="tag" data-testid="local-tag">
              On phone
            </span>
          </div>
        )}
      </div>
    </>
  );
}

/**
 * [Save queue as playlist]: New playlist with the whole queue, each song once, in play order (the
 * queue is the play order, shuffled or not), not only the 50 rows Up next shows on each side.
 */
function saveQueue(): void {
  const seen = new Set<string>();
  const songs = player.state.peek().queue.filter((t) => !seen.has(t.id) && (seen.add(t.id), true)).slice(0, PLAYLIST_MAX_SONGS);
  askName({
    title: 'New playlist',
    note: `With ${plural(songs.length, 'song')}`,
    confirm: 'Create',
    run: (name) => {
      const r = createPlaylist(name, songs);
      if (r.result === 'created') toast(`Saved as ${name}`);
      else if (r.result === 'full') toast(`You have ${PLAYLISTS_MAX} playlists, the most there can be`);
    },
  });
}

/** A count Up next shows: "50+" when it may hold more than it shows. */
const upTo = (n: number) => (n >= UP_NEXT_MAX ? `${UP_NEXT_MAX}+` : n);

/**
 * Removes a queue row, with Undo: back at its places by the token the remove gave (J2). The
 * Undo goes once a new list or another track starts, when "back where it was" no longer means
 * anything.
 */
export function removeWithUndo(it: UpItem): void {
  const s = player.state.peek();
  // A suggestion comes back only while Autoplay is on and repeat all off (MusicQueue.restore): else the Undo goes.
  const auto = it.index === s.index ? s.currentAuto : s.upNext.some((u) => u.index === it.index && u.auto);
  // A row the queue has moved on from (its track at another place now) stays.
  if (s.queue[it.index]?.id !== it.track.id) return;
  // Removing the playing song plays the next one, else the one before (J2), which native shows a
  // moment later: the Undo stays while either plays.
  const after = it.index === s.index ? (s.queue[it.index + 1] ?? s.queue[it.index - 1]) : s.current;
  const removal = player.remove(it.index, it.track.id);
  const ctx0 = playContext.peek();
  toast('Removed from queue', undefined, {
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
      (currentId.value !== s.current?.id && currentId.value !== after?.id) ||
      (auto && (!settings.value.autoplay || player.state.value.repeat === 'all')),
    ...(it.track.membersOnly && { membersOnly: true }),
  });
}

/** Offline, a row that can't play is dimmed, as in every list (TrackRow). */
const offClass = (t: Track) => (!online.value && !isSaved(t, savedOffline.value) ? ' off' : '');

/**
 * Now Playing → Queue: the whole list, top to bottom as it plays (Spotify's Queue). What played
 * comes first, folded under "[+] Played · N" (a tap on one plays from there), then the playing
 * track, marked as in every list, then Up next, each song under its own kind's heading (AP1),
 * one each time the kind changes: the songs queued by you, first ("Queued by you", QB6), the list
 * ("Next from: <source>"), autoplay ("Autoplay", U3). Up and Down move a track under its heading
 * (a queued one within Queued by you, QB5), and the last played one's Down past the playing track
 * and the queued ones, to hear it again. ✕ removes any other row, and held, any row offers Remove from queue, the
 * playing one too unless it is the only song (U3, J2, D14); both offer Undo.
 */
export function UpNext() {
  const sec = upNextSections.value;
  const shuffle = shuffleOn.value;
  const ctx = playContext.value;
  const total = sec.queued.length + sec.list.length + sec.autoplay.length;
  const guardUntil = useRef(0);
  const guarded = () => performance.now() < guardUntil.current;
  const root = useRef<HTMLElement>(null);
  const refocus = useRef<Refocus | null>(null);
  // A move or removal re-renders the rows (keyed by place): focus goes back once they show it.
  useLayoutEffect(() => {
    const r = refocus.current;
    if (!r || !root.current) return;
    if (performance.now() > r.until || focusRow(root.current, r)) refocus.current = null;
  });
  /** If button `b` has focus (the keyboard, or a tap), keep focus on `r` after the change. */
  const keepFocus = (b: Element, r: Omit<Refocus, 'until'> | null) => {
    if (document.activeElement === b && r) refocus.current = { ...r, until: performance.now() + REFOCUS_MS };
  };

  const remove = (it: UpItem) => {
    if (guarded()) return false;
    guardUntil.current = performance.now() + REMOVE_GUARD_MS;
    removeWithUndo(it);
    return true;
  };
  // The row moves or goes, and a tap on it plays it: each shows its press first (afterPress).
  const move = (b: HTMLElement, it: UpItem, kind: Kind | null, to: UpItem, button: RowButton) =>
    afterPress(b, () => {
      if (guarded()) return;
      keepFocus(b, { id: it.track.id, kind, index: to.index, button });
      glowRow('queue', it.track.id, to.index);
      void player.move(it.index, to.index, it.track.id);
    });

  /**
   * A heading's rows. Played ones too, whose last ↓ moves it past the playing track (`past`: the
   * row it then follows, the last queued one if any), to play next after them: to hear it again.
   */
  const rows = (kind: Kind, items: UpItem[], past?: UpItem) =>
    items.map((it, k) => {
      const down = items[k + 1] ?? past;
      return (
        <li
          key={`${it.track.id}:${it.index}`}
          class={'row' + (kind === 'list' ? '' : ` ${kind}`) + offClass(it.track) + (it === glowing?.item ? ' moved' : '')}
          data-testid={kind === 'played' ? 'upnext-played' : 'upnext-row'}
          data-track-id={it.track.id}
          data-index={it.index}
          data-section={kind}
        >
          <button
            class="row-main"
            // Offline and not saved: a screen reader hears it can't play, as the dimmed row shows.
            aria-disabled={offClass(it.track) ? true : undefined}
            {...longPress(it.track, it)}
            onClick={(e) => afterPress(e.currentTarget, () => player.skipTo(it.index, it.track.id))}
            aria-label={`Play ${it.track.title}${{ played: ', played', queued: ', queued', list: '', autoplay: ', autoplay' }[kind]}`}
          >
            <RowBody track={it.track} />
          </button>
          <div class="upnext-actions">
            {/* Reorder within each section (with shuffle on the order is random, so no arrows). */}
            {!shuffle ? (
              <>
                <button
                  class="icon-btn"
                  aria-label={`Move ${it.track.title} up`}
                  disabled={k === 0}
                  onClick={(e) => move(e.currentTarget, it, kind, items[k - 1], 'up')}
                  data-role="up"
                  data-testid="upnext-up"
                >
                  <Icon name="up" size={20} />
                </button>
                <button
                  class="icon-btn"
                  aria-label={`Move ${it.track.title} down`}
                  disabled={!down}
                  // Past the playing track a played song lands in the list, a played queued one in Queued by you (QB4).
                  onClick={(e) => down && move(e.currentTarget, it, down === past ? null : kind, down, 'down')}
                  data-role="down"
                  data-testid="upnext-down"
                >
                  <Icon name="down" size={20} />
                </button>
              </>
            ) : null}
            <button
              class="icon-btn"
              aria-label={`Remove ${it.track.title} from queue`}
              onClick={(e) => {
                const b = e.currentTarget;
                const near = items[k + 1] ?? items[k - 1];
                // The only row of its part: the next row with buttons, else the one before.
                const rows = [...(root.current?.querySelectorAll<HTMLElement>('li[data-section]:not([data-section="current"])') ?? [])];
                const at = rows.indexOf(b.closest('li')!);
                const other = rows[at + 1] ?? rows[at - 1];
                const to = near ? { id: near.track.id, kind } : other && { id: other.dataset.trackId!, kind: other.dataset.section as Kind };
                afterPress(b, () => {
                  if (remove(it)) keepFocus(b, to ? { ...to, index: null, button: 'remove', gone: [it.track.id, it.index] } : null);
                });
              }}
              data-role="remove"
              data-testid="upnext-remove"
            >
              <Icon name="close" size={20} />
            </button>
          </div>
        </li>
      );
    });

  const titles = { queued: 'Queued by you', list: ctx?.label ? `Next from: ${ctx.label}` : 'Next from the list', autoplay: 'Autoplay' };
  const repeat = repeatMode.value;
  const current = currentTrack.value;
  const played = previousTracks.value;
  const open = playedOpenFor.value === ctx;
  const g = glow.value;
  const glowing = movedRow(g?.scope === 'queue' ? g : null, [open ? played : [], ...sec.runs.map((r) => r.items)]);
  return (
    <section ref={root} class="upnext" data-testid="up-next">
      <div class="section-head upnext-head">
        <h3 class="section-title upnext-heading" data-testid="upnext-title">
          Queue
          {(shuffle || repeat !== 'off') && (
            <>
              {' '}
              <span class="upnext-modes">
                {shuffle && <span>· Shuffled </span>}
                {repeat !== 'off' && <span>· {repeat === 'one' ? 'Repeat song' : 'Repeat queue'}</span>}
              </span>
            </>
          )}
        </h3>
        {total > 0 && <span class="dim small upnext-left">{upTo(total)} up next</span>}
      </div>
      {current && (
        <div class="upnext-save">
          <button class="link-btn" onClick={saveQueue} data-testid="upnext-save">
            [Save queue as playlist]
          </button>
        </div>
      )}
      <ol class="list compact">
        {played.length > 0 && (
          <li class="upnext-fold">
            <button
              class="link-btn"
              aria-expanded={open}
              aria-label={`Played, ${played.length >= UP_NEXT_MAX ? `${UP_NEXT_MAX}+ tracks` : plural(played.length, 'track')}`}
              onClick={(e) => afterPress(e.currentTarget, () => (playedOpenFor.value = open ? undefined : ctx))}
              data-testid="upnext-played-fold"
            >
              Played · {upTo(played.length)}
            </button>
          </li>
        )}
        {/* peek: the index only matters with the rows, which change with it (not every tick). */}
        {open && rows('played', played, shuffle || !current ? undefined : { track: current, index: sec.queued.at(-1)?.index ?? player.state.peek().index })}
        {current && (
          <>
            <li class="upnext-label" data-testid="upnext-current-label" aria-hidden="true">
              Now playing
            </li>
            <li class={'row is-current' + (!online.value && !currentPlaysOffline.value ? ' off' : '')} data-testid="upnext-current" data-track-id={current.id} data-section="current">
              {/* tabIndex -1: where focus goes after "Back to the song playing" (ToPlaying), and after a
                  menu action removed the row that had it (data-refocus, useModal). */}
              <div class="row-main" aria-current="true" tabIndex={-1} data-refocus {...longPress(current, { track: current, index: currentIndex.value, playing: true })}>
                <RowBody track={current} playing={isPlaying.value} />
                {/* A screen reader hears it plays, as other rows say ", played". */}
                <span class="sr-only">, playing</span>
              </div>
            </li>
          </>
        )}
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
      {total === 0 && repeat !== 'all' && (
        <div class="dim small upnext-empty">{`${settings.value.autoplay ? 'Nothing queued.' : 'Autoplay is off.'} ⋯ → Add to queue plays a track next.`}</div>
      )}
    </section>
  );
}

/**
 * An arrow over the bottom of Now Playing, once the song playing has scrolled out of view above (you
 * went down into Up next): it scrolls the sheet back so the "Now playing" label sits at the top, just
 * under the status bar. Not when the song is below the view (scroll down to it). Back-to-top's button
 * (ui/useJumpButton), the last child of the sheet's scroller `.np-scroll`, as on a screen. "Above the
 * view" is an IntersectionObserver whose view reaches 100000px below the scroller: the row is
 * "not intersecting" exactly when it is above, and a fling from below to above crosses that edge.
 * Focus on the button (the keyboard, TalkBack) goes to the song playing, as the button hides.
 */
export function ToPlaying() {
  const dock = useRef<HTMLDivElement>(null);
  const [above, setAbove] = useState(false);
  const scroller = () => dock.current?.closest<HTMLElement>('.np-scroll') ?? null;
  /** The top of the view: under the status bar (the scroller's top padding). */
  const inset = (el: HTMLElement) => parseFloat(getComputedStyle(el).paddingTop) || 0;
  const jump = useJumpButton(scroller, {
    to: () => {
      const el = scroller();
      const label = el?.querySelector('[data-testid="upnext-current-label"]');
      return el && label ? el.scrollTop + label.getBoundingClientRect().top - el.getBoundingClientRect().top - inset(el) : 0;
    },
    // From the keyboard or TalkBack the button had focus, and it hides: focus goes to the song playing.
    before: () => {
      if (dock.current?.contains(document.activeElement)) scroller()?.querySelector<HTMLElement>('[data-testid="upnext-current"] .row-main')?.focus({ preventScroll: true });
    },
  });
  useEffect(() => {
    const root = scroller();
    const row = root?.querySelector('[data-testid="upnext-current"]');
    if (!root || !row) return;
    // The view starts under the status bar: the root's top edge moves down by the padding.
    const io = new IntersectionObserver((entries) => setAbove(!entries[entries.length - 1].isIntersecting), { root, rootMargin: `${-inset(root)}px 0px 100000px 0px` });
    io.observe(row);
    return () => io.disconnect();
  }, []);
  return (
    <div class="totop-dock" ref={dock}>
      <div class={'totop' + (above ? ' on' : '')}>
        <button class="pixel-btn totop-btn" aria-label="Back to the song playing" {...jump.props} tabIndex={above ? 0 : -1} aria-hidden={above ? undefined : true} data-testid="np-to-playing">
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
