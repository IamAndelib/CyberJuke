import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { currentId, currentIndex, currentPlaysOffline, currentTrack, endless, isPlaying, player, playContext, upNextRows, type UpItem } from '../../player';
import { isLocal, type Track } from '../../data/model';
import { online } from '../../core/network';
import { settings, updateSettings } from '../../stores/library';
import { isSaved, savedOffline } from '../../stores/savedOffline';
import { glow, glowRow, type Glow } from '../../stores/glow';
import { toast } from '../../stores/toast';
import { PLAYLISTS_MAX, PLAYLIST_MAX_SONGS, createPlaylist } from '../../stores/playlists';
import { askName, upNextOpen } from '../../ui/nav';
import { Icon } from '../../ui/icons';
import { afterPress } from '../../ui/press';
import { useJumpButton } from '../../ui/useJumpButton';
import { useModal } from '../../ui/useModal';
import { Art } from '../../ui/components/Art';
import { Toggle } from '../../ui/components/Toggle';
import { Bars, longPress } from '../../ui/components/TrackRow';
import { plural } from '../../core/text';

/** After a removal the rows shift up: taps on the buttons column are ignored this long (M2). */
const REMOVE_GUARD_MS = 300;

/** A row's button had focus when it moved or went: where focus goes once Up next shows it. */
interface Refocus {
  /** The row: its track at this place in the queue. */
  id: string;
  index: number;
  /** Its button: this one, else (disabled at the end of the list) the other arrow, else Remove. */
  button: RowButton;
  /** Not before this row (the one removed: id and index) has gone. */
  gone?: [string, number];
  /** Given up after this (the player didn't follow). */
  until: number;
}
const REFOCUS_MS = 2000;

type RowButton = 'up' | 'down' | 'remove';

const rowAt = (id: string, index: number) => `li[data-track-id="${CSS.escape(id)}"][data-index="${index}"]`;

function focusRow(root: HTMLElement, r: Refocus): boolean {
  if (r.gone && root.querySelector(rowAt(...r.gone))) return false;
  const row = root.querySelector(rowAt(r.id, r.index));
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

/** The playing track's visualiser (or ⏸) on its art: it alone re-renders on play and pause, not the list. */
function PlayingBadge() {
  return <div class="row-art-badge">{isPlaying.value ? <Bars /> : <Icon name="pause" size={18} />}</div>;
}

/** A row's art and text; the playing track's art carries the visualiser (or ⏸), as in every list. */
function RowBody({ track, playing }: { track: Track; playing?: boolean }) {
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

/**
 * Removes a queue row, with Undo: back at its places by the token the remove gave (J2). The
 * Undo goes once a new list or another track starts, when "back where it was" no longer means
 * anything.
 */
export function removeWithUndo(it: UpItem & { auto?: boolean }): void {
  const s = player.state.peek();
  // A suggestion comes back only while Autoplay is on and repeat all off (MusicQueue.restore): else the Undo goes.
  const auto = it.auto ?? (it.index === s.index && s.currentAuto);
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
 * Up next, Now Playing's own sheet (U1, YouTube Music's Up next tab): its [Up next] button opens it
 * at once, scrolled to the playing song. Back, its ✕ and the scrim close it.
 */
export function UpNextSheet() {
  const open = upNextOpen.value && currentTrack.value != null;
  const sheet = useRef<HTMLDivElement>(null);
  useModal(open, sheet);
  const close = () => (upNextOpen.value = false);
  return (
    <div class={'sheet-wrap upnext-wrap' + (open ? ' open' : '')} aria-hidden={!open} inert={!open}>
      <div class="scrim" onClick={close} />
      <div class="sheet upnext-sheet" ref={sheet} role="dialog" aria-modal="true" aria-label="Up next" data-testid="upnext-sheet">
        {open && <UpNext onClose={close} />}
      </div>
    </div>
  );
}

/**
 * The whole queue as one list, top to bottom as it plays (U1): what played (dimmed; a tap plays it
 * again), the playing song (highlighted), what's next, and for a list the Autoplay row with its
 * switch (the Autoplay setting) after the last list song (D8). Up and Down move a song among what's next,
 * shuffled or not (J3). ✕ removes any other row, and held, any row offers Remove from queue, the
 * playing one too (U3, J2); both offer Undo.
 */
export function UpNext({ onClose }: { onClose: () => void }) {
  const { history, upcoming, autoplayAt, more } = upNextRows.value;
  const ctx = playContext.value;
  const current = currentTrack.value;
  const autoplay = settings.value.autoplay;
  const guardUntil = useRef(0);
  const guarded = () => performance.now() < guardUntil.current;
  const root = useRef<HTMLElement>(null);
  const refocus = useRef<Refocus | null>(null);
  // Open on the playing song, the songs that played above it.
  useLayoutEffect(() => {
    const el = root.current;
    const row = el?.querySelector('[data-testid="upnext-current"]');
    if (el && row) el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top;
  }, []);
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

  // The row moves or goes, and a tap on it plays it: each shows its press first (afterPress).
  const move = (b: HTMLElement, it: UpItem, to: UpItem, button: RowButton) =>
    afterPress(b, () => {
      if (guarded()) return;
      keepFocus(b, { id: it.track.id, index: to.index, button });
      glowRow('queue', it.track.id, to.index);
      void player.move(it.index, to.index, it.track.id);
    });
  // Every row with ✕, in order: focus goes on to the next of them, else the one before.
  const removable = [...history, ...upcoming];
  const remove = (b: HTMLElement, it: UpItem) => {
    const k = removable.indexOf(it);
    const near = removable[k + 1] ?? removable[k - 1];
    afterPress(b, () => {
      if (guarded()) return;
      guardUntil.current = performance.now() + REMOVE_GUARD_MS;
      // The next row moves up into the removed one's place.
      const to = near && { id: near.track.id, index: near.index > it.index ? near.index - 1 : near.index, button: 'remove' as const, gone: [it.track.id, it.index] as [string, number] };
      keepFocus(b, to ?? null);
      removeWithUndo(it);
    });
  };

  const row = (it: UpItem, section: 'played' | 'list' | 'autoplay', k = -1) => (
    <li
      key={`${it.track.id}:${it.index}`}
      class={'row' + (section === 'list' ? '' : ` ${section}`) + offClass(it.track) + (it === glowing?.item ? ' moved' : '')}
      data-testid={section === 'played' ? 'upnext-played' : 'upnext-row'}
      data-track-id={it.track.id}
      data-index={it.index}
      data-section={section}
    >
      <button
        class="row-main"
        // Offline and not saved: a screen reader hears it can't play, as the dimmed row shows.
        aria-disabled={offClass(it.track) ? true : undefined}
        {...longPress(it.track, it)}
        onClick={(e) => afterPress(e.currentTarget, () => player.skipTo(it.index, it.track.id))}
        aria-label={`Play ${it.track.title}${{ played: ', played', list: '', autoplay: ', autoplay' }[section]}`}
      >
        <RowBody track={it.track} />
      </button>
      <div class="upnext-actions">
        {k >= 0 && (
          <>
            <button class="icon-btn" aria-label={`Move ${it.track.title} up`} disabled={k === 0} onClick={(e) => move(e.currentTarget, it, upcoming[k - 1], 'up')} data-role="up" data-testid="upnext-up">
              <Icon name="up" size={20} />
            </button>
            <button
              class="icon-btn"
              aria-label={`Move ${it.track.title} down`}
              disabled={k === upcoming.length - 1}
              onClick={(e) => move(e.currentTarget, it, upcoming[k + 1], 'down')}
              data-role="down"
              data-testid="upnext-down"
            >
              <Icon name="down" size={20} />
            </button>
          </>
        )}
        <button class="icon-btn" aria-label={`Remove ${it.track.title} from queue`} onClick={(e) => remove(e.currentTarget, it)} data-role="remove" data-testid="upnext-remove">
          <Icon name="close" size={20} />
        </button>
      </div>
    </li>
  );

  const list = !endless(ctx);
  const autoRow = list && (
    <li key="autoplay" class="upnext-auto" data-testid="upnext-autoplay">
      <span class="upnext-auto-name" aria-hidden="true">
        Autoplay
      </span>
      <Toggle on={autoplay} onChange={(v) => updateSettings({ autoplay: v })} label="Autoplay" testid="upnext-autoplay-toggle" />
    </li>
  );
  const g = glow.value;
  const glowing = movedRow(g?.scope === 'queue' ? g : null, [history, upcoming]);
  // One keyed array with the Autoplay row in it: the row keeps its node (and its switch the focus) as it moves.
  const next = upcoming.map((it, k) => row(it, it.auto ? 'autoplay' : 'list', k));
  if (autoRow && autoplayAt != null) next.splice(autoplayAt, 0, autoRow);
  // More of the list than the rows Up next holds (D9): the Autoplay row waits until its end is in view.
  if (more)
    next.push(
      <li key="more" class="upnext-more dim small" data-testid="upnext-more">
        …and {more} more
      </li>,
    );
  return (
    <>
      <div class="sheet-head upnext-head">
        <div class="upnext-title">
          <h2 class="section-title" data-testid="upnext-title">
            {ctx?.label ? `Playing from ${ctx.label}` : 'Up next'}
          </h2>
          <button class="link-btn upnext-save" onClick={saveQueue} data-testid="upnext-save">
            [Save queue as playlist]
          </button>
        </div>
        <button class="icon-btn" aria-label="Close Up next" onClick={onClose} data-testid="upnext-close">
          <Icon name="close" size={24} />
        </button>
      </div>
      <section ref={root} class="upnext upnext-scroll" data-testid="up-next">
        <ol class="list compact">
          {history.map((it) => row(it, 'played'))}
          {current && (
            <li class={'row is-current' + (!online.value && !currentPlaysOffline.value ? ' off' : '')} data-testid="upnext-current" data-track-id={current.id} data-section="current">
              {/* tabIndex -1: where focus goes on open, and after "Back to the song playing" (ToPlaying). */}
              <div class="row-main" aria-current="true" tabIndex={-1} data-autofocus {...longPress(current, { track: current, index: currentIndex.value, playing: true })}>
                <RowBody track={current} playing />
                {/* A screen reader hears it plays, as other rows say ", played". */}
                <span class="sr-only">, playing</span>
              </div>
            </li>
          )}
          {next}
        </ol>
        {/* A screen reader hears where the song went (moved, or put back by Undo), as the glow shows it. */}
        <p class="sr-only" aria-live="polite" data-testid="upnext-moved">
          {glowing ? `${g?.to == null ? 'Back at' : 'Moved to'} ${glowing.place} of ${glowing.of}` : ''}
        </p>
        {/* D11: an endless queue with nothing ahead says how to line a song up; a list's switch already says OFF. */}
        {!upcoming.length && !list && (
          <div class="dim small upnext-empty" data-testid="upnext-empty">
            Nothing queued. ⋯ → Play next plays a song next.
          </div>
        )}
        <ToPlaying />
      </section>
    </>
  );
}

/**
 * An arrow over the bottom of Up next, once the song playing has scrolled out of view above (you went
 * down the list): it scrolls the list back to that song. Not when the song is below the view (scroll
 * down to it). Back-to-top's button (ui/useJumpButton), the last child of the list's scroller. "Above
 * the view" is an IntersectionObserver whose view reaches 100000px below the scroller: the row is
 * "not intersecting" exactly when it is above, and a fling from below to above crosses that edge.
 * Focus on the button (the keyboard, TalkBack) goes to the song playing, as the button hides.
 */
function ToPlaying() {
  const dock = useRef<HTMLDivElement>(null);
  const [above, setAbove] = useState(false);
  const scroller = () => dock.current?.closest<HTMLElement>('.upnext-scroll') ?? null;
  const playing = () => scroller()?.querySelector<HTMLElement>('[data-testid="upnext-current"]');
  const jump = useJumpButton(scroller, {
    to: () => {
      const el = scroller();
      const row = playing();
      return el && row ? el.scrollTop + row.getBoundingClientRect().top - el.getBoundingClientRect().top : 0;
    },
    // From the keyboard or TalkBack the button had focus, and it hides: focus goes to the song playing.
    before: () => {
      if (dock.current?.contains(document.activeElement)) playing()?.querySelector<HTMLElement>('.row-main')?.focus({ preventScroll: true });
    },
  });
  useEffect(() => {
    const root = scroller();
    const row = root?.querySelector('[data-testid="upnext-current"]');
    if (!root || !row) return;
    const io = new IntersectionObserver((entries) => setAbove(!entries[entries.length - 1].isIntersecting), { root, rootMargin: '0px 0px 100000px 0px' });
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
