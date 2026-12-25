import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Track } from '../../data/model';
import { catalog } from '../../stores/catalog';
import type { LoadError } from '../../core/errors';
import { mark } from '../../core/marks';
import type { Paged } from '../usePaged';
import { useChunks } from '../useChunks';
import { Icon } from '../icons';
import { listKey, playAll, playFrom, playWithin, startedSoFar } from '../playAll';
import type { PlayContext } from '../../player';
import { SkeletonRows, TrackRow } from './TrackRow';
import { OfflineState } from './OfflineGate';
import { OFFLINE_REASON_ID } from './OfflineLine';
import { afterPress } from '../press';
import { online } from '../../core/network';
import { savedOffline, savedTracks } from '../../stores/savedOffline';
import { OFFLINE } from '../../core/offlineText';

/** What a row tap plays, besides the rows themselves (useRowPlayer). */
interface RowPlay {
  /** P2: a feed's whole list, of which the shown rows are the start, so row i is item i. */
  queue?: () => Track[];
  /** The one list the rows were found in (Here search's hits): it plays from the tapped song. */
  within?: () => Track[];
  /** Plays the tapped song its own way (Here in a scope of several lists: the list it comes from). */
  play?: (track: Track) => void;
}

/**
 * What a row tap plays: `play`, `within` or `queue` (RowPlay) when given, else the rows
 * themselves. One function for the list's lifetime (it reads the latest props), so the rows'
 * memo holds.
 */
export function useRowPlayer(tracks: Track[], ctx: PlayContext, how: RowPlay = {}): (i: number) => void {
  const latest = useRef({ tracks, ctx, how });
  latest.current = { tracks, ctx, how };
  return useCallback((i: number) => {
    const { tracks: rows, ctx: c, how: h } = latest.current;
    if (h.play) h.play(rows[i]);
    else if (h.within) void playWithin(h.within(), rows, i, c);
    else void playFrom(h.queue ? h.queue() : rows, i, c);
  }, []);
}

/**
 * A plain list of tracks; tapping one plays the list from there. Long lists render
 * in chunks of 60 as you scroll (`chunkKey` remembers how far, for scroll memory).
 */
export function Tracks({
  tracks,
  ctx,
  queue,
  within,
  play: playTrack,
  hideGenre,
  hideAlbum,
  showSaves,
  inLocal,
  dimUnsaved,
  glow,
  playlist,
  chunkKey = null,
}: {
  tracks: Track[];
  /** The list's name for the glow (stores/glow) on its rows (TrackRow). */
  glow?: string;
  /** One of your playlists (its id): a row's menu offers Remove from it (TrackRow). */
  playlist?: string;
  ctx: PlayContext;
  queue?: () => Track[];
  within?: RowPlay['within'];
  play?: RowPlay['play'];
  hideGenre?: boolean;
  hideAlbum?: boolean;
  showSaves?: boolean;
  /** Library → Local's own list (see TrackRow). */
  inLocal?: boolean;
  /** Liked: its songs not saved to play offline yet are faded (see TrackRow). */
  dimUnsaved?: boolean;
  chunkKey?: string | null;
}) {
  const { shown, sentinel, more } = useChunks(tracks.length, chunkKey);
  const play = useRowPlayer(tracks, ctx, { queue, within, play: playTrack });
  // A hit that plays its own way (Here on Library or Radio: the list it comes from) isn't from `ctx`'s list:
  // the playing song keeps the old rule there (Now Playing), never re-listed or restarted.
  const rowList = playTrack ? undefined : listKey(ctx);
  return (
    <>
      <ul class="list" data-testid="track-list">
        {tracks.slice(0, shown).map((t, i) => (
          <TrackRow
            key={t.id}
            track={t}
            index={i}
            hideGenre={hideGenre}
            hideAlbum={hideAlbum}
            showSaves={showSaves}
            inLocal={inLocal}
            dimUnsaved={dimUnsaved}
            glow={glow}
            playlist={playlist}
            list={rowList}
            onPlay={play}
          />
        ))}
      </ul>
      {more && <div ref={sentinel} class="list-foot" aria-hidden="true" />}
    </>
  );
}

/**
 * A long list rendered in chunks of 60 as you scroll (the first `first` rows, if given); tapping
 * a row plays the whole list from there, or its own way (`play`, as in Tracks). `chunkKey` remembers how many
 * rows were shown (scroll memory).
 */
export function ChunkedTracks({
  tracks,
  ctx,
  chunkKey,
  testid,
  first,
  play: playTrack,
}: {
  tracks: Track[];
  ctx: PlayContext;
  chunkKey: string;
  testid?: string;
  first?: number;
  play?: (track: Track) => void;
}) {
  const { shown, sentinel, more } = useChunks(tracks.length, chunkKey, undefined, { first });
  const play = useRowPlayer(tracks, ctx, { play: playTrack });
  const rowList = playTrack ? undefined : listKey(ctx);
  return (
    <div data-testid={testid}>
      <ul class="list" data-testid="track-list">
        {tracks.slice(0, shown).map((t, i) => (
          <TrackRow key={t.id} track={t} index={i} list={rowList} onPlay={play} />
        ))}
      </ul>
      {more ? <div ref={sentinel} class="list-foot" aria-hidden="true" /> : <div class="list-foot end">— end of tape —</div>}
    </div>
  );
}

export function EmptyState({ title, children, testid = 'empty' }: { title: string; children?: ComponentChildren; testid?: string }) {
  return (
    <div class="state" data-testid={testid}>
      <div class="state-glyph" aria-hidden="true">
        ¯\_(ツ)_/¯
      </div>
      <div class="state-title">{title}</div>
      {children && <div class="state-body">{children}</div>}
    </div>
  );
}

/** A load that failed, with Retry; for lost connection, the offline state (Redial retries). `title` says what didn't load, never the raw error. */
export function ErrorState({ error, title = "Couldn't load the Jukebox", onRetry }: { error: LoadError | null; title?: string; onRetry: () => void }) {
  if (error?.offline) return <OfflineState onRedial={onRetry} alert />;
  return (
    <div class="state" data-testid="error" role="alert">
      <div class="state-glyph" aria-hidden="true">
        [ ERROR ]
      </div>
      <div class="state-title">{title}</div>
      <div class="state-body">
        {error?.code === 'EMAIL_NOT_VERIFIED'
          ? 'Verify your email first: open the link Cyberspace sent you, then Retry.'
          : "Cyberspace isn't answering right now. Try again in a moment."}
      </div>
      <button class="btn" onClick={onRetry} data-testid="retry">
        <Icon name="refresh" size={18} /> Retry
      </button>
    </div>
  );
}

/** The Jukebox catalog couldn't load (or we're offline): say so, with Retry. */
export function CatalogError() {
  return <ErrorState error={catalog.error.value} onRetry={() => void catalog.refresh()} />;
}

/** Nothing to show from the Jukebox yet, and not all of it is read: the rest may have it. */
export function CatalogPending() {
  return catalog.error.value ? <CatalogError /> : <SkeletonRows n={3} />;
}

/**
 * Paged list with skeleton, error/offline/empty states and infinite scroll. Loaded
 * pages render in chunks (`chunkKey` remembers how many rows were shown); the next
 * page is asked for only once every loaded row is on the page.
 */
export function PagedTracks({
  paged,
  ctx,
  queue,
  hideGenre,
  glow,
  chunkKey = null,
}: {
  paged: Paged;
  ctx: PlayContext;
  queue?: () => Track[];
  hideGenre?: boolean;
  /** The list's name for the glow on its new posts (TrackRow). */
  glow?: string;
  chunkKey?: string | null;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  const { tracks, status, error, hasMore, loadingMore, loadMore } = paged;
  const chunks = useChunks(tracks.length, chunkKey);
  const play = useRowPlayer(tracks, ctx, { queue });
  const hasRows = status !== 'loading' && tracks.length > 0;

  // Test builds: when the first list's rows are on screen (startup timing).
  useEffect(() => {
    if (hasRows) mark('first-row');
  }, [hasRows]);

  const failed = !!error;
  const offline = !online.value;
  useEffect(() => {
    const el = sentinel.current;
    // A failed page waits for "Retry loading more" (or the connection coming back), not the next
    // render; offline nothing is asked for until the connection is back.
    if (!el || !hasMore || status !== 'ready' || failed || offline || chunks.more) return;
    // Re-observing after each page (one that brought no rows too) fires the callback again if the sentinel is still visible.
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && loadMore(), { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [tracks.length, hasMore, loadingMore, status, failed, offline, loadMore, chunks.more]);

  if (status === 'loading') return <SkeletonRows />;
  if (status === 'error' && error) return <ErrorState error={error} onRetry={paged.retry} />;
  if (!tracks.length && !hasMore) return <EmptyState title="Nothing here yet" />;

  return (
    <>
      <ul class="list" data-testid="track-list">
        {tracks.slice(0, chunks.shown).map((t, i) => (
          <TrackRow key={t.id} track={t} index={i} hideGenre={hideGenre} glow={glow} list={listKey(ctx)} onPlay={play} />
        ))}
      </ul>
      {chunks.more && <div ref={chunks.sentinel} class="list-foot" aria-hidden="true" />}
      {hasMore && !chunks.more && (
        <div ref={sentinel} class="list-foot">
          {offline ? (
            <span class="loading-text">{OFFLINE.moreLater}</span>
          ) : error && !loadingMore ? (
            <button class="btn" onClick={(e) => afterPress(e.currentTarget, loadMore)}>
              <Icon name="refresh" size={18} /> Retry loading more
            </button>
          ) : (
            <span class="loading-text">
              <span class="spinner" aria-hidden="true" /> Loading more…
            </span>
          )}
        </div>
      )}
      {!hasMore && !chunks.more && tracks.length > 0 && <div class="list-foot end">— end of tape —</div>}
    </>
  );
}

/**
 * P3: the one Play / Shuffle pair, same labels everywhere. Play plays in order with
 * shuffle off; Shuffle turns shuffle on. `tracks` may be a getter (the whole list,
 * read at the tap).
 */
export function PlayShuffle({
  tracks,
  ctx,
  testid,
  disabled,
  playTestid = `${testid}-play`,
  whole,
}: {
  tracks: Track[] | (() => Track[]);
  /** The whole list, when pages are still to come (a Global album or playlist): loaded first, as its ⋯ does. */
  whole?: () => Promise<{ tracks: Track[] }>;
  ctx: PlayContext;
  testid: string;
  disabled?: boolean;
  playTestid?: string;
}) {
  const get = () => (typeof tracks === 'function' ? tracks() : tracks);
  // Loading the whole list: both buttons wait, so a second tap can't start it twice.
  const [loading, setLoading] = useState(false);
  const none = disabled ?? (!get().length || loading);
  // Offline with none of them saved, nothing plays: they look off, and a tap still says why (playAll).
  const off = !none && !online.value && !savedTracks(get(), savedOffline.value).length;
  const play = (shuffle: boolean) => {
    if (!whole) return playAll(get(), { shuffle, ctx });
    const before = startedSoFar();
    setLoading(true);
    void whole().then(({ tracks: all }) => {
      setLoading(false);
      // Something else started playing meanwhile: that stays.
      if (startedSoFar() === before) void playAll(all, { shuffle, ctx });
    });
  };
  return (
    <div class="actions">
      <button
        class={'btn primary' + (off ? ' off' : '')}
        disabled={none}
        aria-disabled={off || undefined}
        aria-describedby={off ? OFFLINE_REASON_ID : undefined}
        onClick={() => play(false)}
        data-testid={playTestid}
      >
        <Icon name="play" size={18} /> Play
      </button>
      <button
        class={'btn' + (off ? ' off' : '')}
        disabled={none}
        aria-disabled={off || undefined}
        aria-describedby={off ? OFFLINE_REASON_ID : undefined}
        onClick={() => play(true)}
        data-testid={`${testid}-shuffle`}
      >
        <Icon name="shuffle" size={18} /> Shuffle
      </button>
    </div>
  );
}
