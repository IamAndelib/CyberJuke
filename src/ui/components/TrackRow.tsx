import { useComputed } from '@preact/signals';
import { memo } from 'preact/compat';
import { useId } from 'preact/hooks';
import { isLocal, type Track } from '../../data/model';
import { online } from '../../core/network';
import { plural } from '../../core/text';
import { currentId, currentPlaysOffline, isPlaying, playContext, queuedIds, type UpItem } from '../../player';
import { listKey, openOrPlay } from '../playAll';
import { block } from '../../stores/block';
import { glow } from '../../stores/glow';
import { isSaved, savedOffline } from '../../stores/savedOffline';
import { haptic } from '../haptics';
import { Icon } from '../icons';
import { openMenu } from '../nav';
import { Art } from './Art';

/** M9: a second tap on the same row this soon is the tail of a double tap. */
const ROW_DOUBLE_TAP_MS = 500;
/** P10: holding a row this long opens its ⋯ menu. */
const LONG_PRESS_MS = 500;
/** A finger that moves this far (px) is scrolling, not pressing. */
const PRESS_SLOP = 10;

let lastRowTap = { id: '', at: 0 };

/**
 * A tap on a row: ignored right after a tap on the same row; on the track that's already
 * current, from this list (or from any while offline or YouTube is limiting requests), it resumes (paused) or opens Now Playing (playing), never restarts;
 * otherwise it plays (the current track from another list: that list, from it, starting over).
 */
function tapRow(track: Track, list: string | undefined, play: () => void, now = performance.now()): void {
  if (lastRowTap.id === track.id && now - lastRowTap.at < ROW_DOUBLE_TAP_MS) return;
  lastRowTap = { id: track.id, at: now };
  // Offline or blocked, a new list from it couldn't load (savedQueue, or no re-prepare): the old way, any list.
  if (currentId.peek() === track.id && (list == null || !online.peek() || block.blocked.peek() || list === listKey(playContext.peek()))) {
    openOrPlay();
    return;
  }
  play();
}

/**
 * The click a browser makes when the finger lifts after a long press goes to whatever
 * is under it by then (the menu that just opened): swallow it, wherever it lands and
 * however long the finger stays down. The next touch (a new pointerdown) ends it, so a
 * release that makes no click doesn't eat a later tap.
 */
function swallowNextClick(): void {
  const stop = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    off();
  };
  const off = () => {
    document.removeEventListener('click', stop, true);
    document.removeEventListener('pointerdown', off, true);
  };
  document.addEventListener('click', stop, true);
  document.addEventListener('pointerdown', off, true);
}

/** The press in progress (one finger, one row at a time). */
let press: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;

function cancelPress(): void {
  if (press) clearTimeout(press.timer);
  press = null;
}

function movedTooFar(x: number, y: number): boolean {
  return !!press && Math.hypot(x - press.x, y - press.y) > PRESS_SLOP;
}

/**
 * A press ends when the finger moves (pointer or touch events: during a pull-to-refresh
 * or a pan, Chrome may send only touch events) or anything scrolls. Passive, installed once.
 */
if (typeof document !== 'undefined') {
  const opts = { capture: true, passive: true } as const;
  document.addEventListener(
    'touchmove',
    (e) => {
      const t = e.touches[0];
      if (!t || e.touches.length > 1 || movedTooFar(t.clientX, t.clientY)) cancelPress();
    },
    opts,
  );
  document.addEventListener('pointermove', (e) => movedTooFar(e.clientX, e.clientY) && cancelPress(), opts);
  document.addEventListener('scroll', cancelPress, opts);
}

/**
 * P10: a long press runs `open` (a menu), with the phone's hold cue, and the click that ends the press is swallowed.
 * Moving the finger (a scroll) cancels it. No re-renders. A tap still does what the element's click does.
 */
export function longPressTo(open: () => void) {
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      cancelPress();
      press = {
        x: e.clientX,
        y: e.clientY,
        timer: setTimeout(() => {
          press = null;
          swallowNextClick();
          haptic('hold');
          open();
        }, LONG_PRESS_MS),
      };
    },
    onPointerUp: cancelPress,
    onPointerCancel: cancelPress,
    onPointerLeave: cancelPress,
    onContextMenu: (e: Event) => e.preventDefault(),
  };
}

/** A track row's long press: its ⋯ menu. Every list's rows use it (Up next's too); `row` and `playlist` as openMenu's. */
export const longPress = (track: Track, row: UpItem | null = null, playlist: string | null = null) => longPressTo(() => openMenu(track, row, playlist));

/** The playing track's mark on its art, in lists (Up next's too): the visualiser while it plays, else a pause sign. Only it follows play/pause. */
export function PlayingBadge() {
  return (
    <div class="row-art-badge">
      {isPlaying.value ? (
        <span class="bars" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      ) : (
        <Icon name="pause" size={18} />
      )}
    </div>
  );
}

/** A members-only post (seen only when signed in with Cyberspace). */
export function MembersTag({ class: cls }: { class?: string }) {
  return (
    <span class={'mtag' + (cls ? ' ' + cls : '')} title="Members-only track" aria-label="Members-only track" data-testid="members-tag">
      [members]
    </span>
  );
}

/**
 * A track in a list. Memoised: a list re-rendering (a page loading more, a like) leaves its
 * rows alone unless their own props change, so `onPlay` must be one function per list.
 */
export const TrackRow = memo(function TrackRow({
  track,
  onPlay,
  index,
  hideGenre,
  hideAlbum,
  showSaves,
  inLocal,
  dimUnsaved,
  list,
  glow: scope,
  playlist = null,
}: {
  track: Track;
  /** On one of your playlists' pages (its id), or in Recently played (RECENTLY_PLAYED): its menu offers a Remove from there. */
  playlist?: string | null;
  /** The list it's in (listKey of its play context): the playing song tapped here opens Now Playing only if it's from this list. */
  list?: string;
  /** The list it's in, for the glow on a song Undo puts back (stores/glow); none: never glows. */
  glow?: string;
  /** Plays the list from row `index`. */
  onPlay: (index: number) => void;
  index: number;
  hideGenre?: boolean;
  /** On its album's own page: a local song's album isn't repeated on its row. */
  hideAlbum?: boolean;
  /** A row of Library → Local itself: its songs need no "On this phone" tag there. */
  inLocal?: boolean;
  /** Show the post's save count (Top picks). */
  showSaves?: boolean;
  /** Liked: a song not saved to play offline yet is faded online too (it still plays), unless it's the current one. */
  dimUnsaved?: boolean;
}) {
  // Only the row that becomes (or stops being) current re-renders on a track change,
  // and only its badge follows play/pause.
  const current = useComputed(() => currentId.value === track.id);
  const isCurrent = current.value;
  // Waiting under Queued by you: Up next's "+" before its title. Only a row that starts or stops waiting re-renders.
  const queued = useComputed(() => queuedIds.value.has(track.id)).value;
  // Only the row that starts or stops glowing re-renders.
  const lit = useComputed(() => scope != null && glow.value?.scope === scope && glow.value.id === track.id).value;
  // Offline only saved liked songs play, in any list, and the current track while it plays or
  // has audio loaded (not the one the app reopened on, unless saved): other rows are dimmed, and
  // a tap says why (the player refuses it). Only the current row follows the player's state.
  const off = !online.value && !(isCurrent ? currentPlaysOffline.value : isSaved(track, savedOffline.value));
  const unsaved = !!dimUnsaved && !isCurrent && !isSaved(track, savedOffline.value);
  const press = longPress(track, null, playlist);
  // The label names the row; its meta line (saves, members-only, genre, poster) describes it.
  const metaId = useId();
  const local = isLocal(track);
  const album = local && !hideAlbum && track.album;
  const hasMeta = (local && !inLocal) || album || showSaves || track.membersOnly || (track.genre && !hideGenre) || track.by;
  return (
    <li
      class={'row' + (isCurrent ? ' is-current' : '') + (queued ? ' queued' : '') + (off || unsaved ? ' off' : '') + (lit ? ' moved' : '')}
      data-testid="track-row"
      data-track-id={track.id}
    >
      <button
        class="row-main"
        aria-disabled={off || undefined}
        {...press}
        onClick={() => tapRow(track, list, () => onPlay(index))}
        aria-label={`Play ${track.title} by ${track.artist}${isCurrent ? ', playing' : queued ? ', queued' : ''}${unsaved ? ', not saved to play offline' : ''}`}
        aria-describedby={hasMeta ? metaId : undefined}
        aria-current={isCurrent || undefined}
        data-testid="track-play"
        data-index={index}
      >
        <div class="row-art">
          <Art track={track} size="sm" />
          {isCurrent && <PlayingBadge />}
        </div>
        <div class="row-text">
          <div class={isCurrent ? 'row-title is-current' : 'row-title'} data-testid="track-title">
            {track.title}
          </div>
          <div class="row-artist">{track.artist}</div>
          <div class="row-meta" id={metaId}>
            {showSaves && (
              <span class="saves" data-testid="track-saves" data-saves={track.saves ?? 0} aria-label={plural(track.saves ?? 0, 'save')}>
                <Icon name="bookmark" size={12} />
                {track.saves ?? 0}
              </span>
            )}
            {local && !inLocal && (
              <span class="tag" data-testid="local-tag">
                On this phone
              </span>
            )}
            {album && <span class="by">{album}</span>}
            {track.membersOnly && <MembersTag />}
            {track.genre && !hideGenre && <span class="tag genre">{track.genre}</span>}
            {track.by && (
              <span class="by poster">
                <span class="sr-only">posted by </span>@{track.by}
              </span>
            )}
          </div>
        </div>
      </button>
      <button
        class="icon-btn row-more"
        aria-label={`More options for ${track.title}`}
        aria-haspopup="dialog"
        data-testid="track-more"
        onClick={() => openMenu(track, null, playlist)}
      >
        <Icon name="more" />
      </button>
    </li>
  );
});

export function SkeletonRows({ n = 8 }: { n?: number }) {
  return (
    <ul class="list" aria-hidden="true" data-testid="skeleton">
      {Array.from({ length: n }, (_, i) => (
        <li class="row skel" key={i}>
          <div class="row-main">
            <div class="row-art">
              <div class="art art-sm skel-block" />
            </div>
            <div class="row-text">
              <div class="skel-line" style={{ width: `${55 + ((i * 37) % 35)}%` }} />
              <div class="skel-line dim" style={{ width: `${30 + ((i * 23) % 30)}%` }} />
              <div class="skel-line dim short" />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
