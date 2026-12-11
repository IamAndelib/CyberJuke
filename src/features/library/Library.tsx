import { computed, type ReadonlySignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { libraryLayout, likedOrder } from '../../stores/prefs';
import { useCallback, useMemo, useRef } from 'preact/hooks';
import type { Track } from '../../data/model';
import type { PlayContext } from '../../player/types';
import { historyShown, likedShown, recentShown } from '../../stores/library';
import { localAvailable } from '../../data/local';
import { groupAZ } from '../../ui/azSections';
import { localTracks } from '../../stores/local';
import { TrackRow, longPressTo } from '../../ui/components/TrackRow';
import { dayKey, groupByDay } from '../../stores/history';
import { useChunks } from '../../ui/useChunks';
import { clearHistoryWithUndo } from '../../stores/undo';
import { Icon, type IconName } from '../../ui/icons';
import { BackButton } from '../../ui/components/BackButton';
import { EmptyState, PlayShuffle, Tracks } from '../../ui/components/TrackList';
import { Screen } from '../../ui/components/Screen';
import { PLAYLISTS_MAX, createPlaylist, playlistsShown } from '../../stores/playlists';
import { toast } from '../../stores/toast';
import { Mosaic } from '../../ui/components/Mosaic';
import { RECENTLY_PLAYED, askConfirm, askName, jumpToTab, openLibraryPage, openUserPlaylist, playlistMenuFor, useSearchContext } from '../../ui/nav';
import { list, listKey, playFrom } from '../../ui/playAll';
import { afterPress } from '../../ui/press';
import { useKeepPlace } from '../../ui/keepPlace';
import { plural } from '../../core/text';
import { uniqueBy } from '../../core/unique';
import { savedLiked } from '../../stores/savedOffline';
import { likedCountText } from '../../ui/likedCount';

import { LOCAL_CTX, orderedLocal } from './Local';
import { OrderRow, SongsAZ } from './lists';
const LIKED_CTX = list('Liked', 'liked');
const RECENT_CTX = list('Recently played', 'recent');
const RECENT_LIST = listKey(RECENT_CTX);

/** M3: clearing history asks first, and can still be undone from the toast. It counts what the tab counts. */
function confirmClear(): void {
  askConfirm({
    title: 'Clear Recently played?',
    body: 'Liked and your playlists stay.',
    confirm: `Clear ${plural(recentShown.peek().length, 'track')}`,
    run: clearHistoryWithUndo,
  });
}

/** A row's count: only it follows its list (a play changes Recently played's). */
function Count({ of }: { of: ReadonlySignal<Track[]> }) {
  const n = of.value.length;
  return (
    <>
      <span class="count">{n}</span> {n === 1 ? 'track' : 'tracks'}
    </>
  );
}

/** A list's mark: an outlined square with its icon, a label, not a missing picture. */
const ListTile = ({ icon }: { icon: IconName }) => (
  <div class="lib-tile" aria-hidden="true">
    <Icon name={icon} size={24} />
  </div>
);

/**
 * One of Library's lists or playlists, a tap opens its page: a row (its picture, name and count,
 * a chevron) or, in the grid, a tile (the picture over the name and count). A playlist held opens its ⋯ (`onHold`).
 */
function LibItem({
  art,
  title,
  sub,
  onOpen,
  onHold,
  testid,
  nameTestid,
}: {
  art: ComponentChildren;
  title: string;
  sub: ComponentChildren;
  onOpen: () => void;
  onHold?: () => void;
  testid: string;
  nameTestid?: string;
}) {
  const open = (e: MouseEvent) => afterPress(e.currentTarget as HTMLElement, onOpen);
  const held = onHold && longPressTo(onHold);
  if (libraryLayout.value === 'grid')
    return (
      <li>
        <button class="shelf-btn release-btn lib-cell" {...held} onClick={open} data-testid={testid}>
          {art}
          <span class="shelf-title" data-testid={nameTestid}>
            {title}
          </span>
          <span class="shelf-year">{sub}</span>
        </button>
      </li>
    );
  return (
    <li class="row lib-row">
      <button class="row-main" {...held} onClick={open} data-testid={testid}>
        <div class="row-art">{art}</div>
        <div class="row-text">
          <div class="row-title" data-testid={nameTestid}>
            {title}
          </div>
          <div class="row-artist">{sub}</div>
        </div>
        <Icon name="chevron" size={16} class="lib-chev" />
      </button>
    </li>
  );
}

/** Library's rows, or its grid of tiles. */
const libListClass = () => (libraryLayout.value === 'grid' ? 'lib-grid' : 'list lib-list');

/** Everything Library holds, each song once, for Here search on Library's list: Liked, Recently played, the playlists, Local. */
const libraryTracks = computed(() => {
  return uniqueBy([...likedShown.value, ...recentShown.value, ...playlistsShown.value.flatMap((p) => p.tracks), ...localTracks.value], (t) => t.id);
});

/**
 * A song found with Search in Library plays the first list that holds it (Liked, a playlist, Local,
 * else Recently played), from that song, as a tap on that list's page does.
 */
function playFromItsList(t: Track): void {
  const has = (l: Track[]) => l.some((x) => x.id === t.id);
  const lists: [Track[], PlayContext][] = [
    [likedOrdered.value, LIKED_CTX],
    ...playlistsShown.value.map((p): [Track[], PlayContext] => [p.tracks, list(p.name, `playlist:${p.id}`)]),
    [orderedLocal.value, LOCAL_CTX],
    [recentShown.value, RECENT_CTX],
  ];
  const [tracks, ctx] = lists.find(([l]) => has(l)) ?? [[t], list('Library')];
  void playFrom(
    tracks,
    tracks.findIndex((x) => x.id === t.id),
    ctx,
  );
}

/** Top right: switches Library between rows and a grid of tiles (remembered). */
function LayoutButton() {
  const grid = libraryLayout.value === 'grid';
  return (
    <button
      class="icon-btn"
      onClick={() => (libraryLayout.value = grid ? 'list' : 'grid')}
      aria-label={grid ? 'Show as a list' : 'Show as a grid'}
      data-testid="lib-layout"
    >
      <Icon name={grid ? 'list' : 'grid'} />
    </button>
  );
}

/** The Library tab: its lists, then the playlists, each opening its own page. */
export function Library() {
  useSearchContext({ label: 'Library', tracks: () => libraryTracks.value, play: playFromItsList });
  return (
    <Screen testid="screen-library" title="Library" subtitle="Your music" scrollKey="library" right={<LayoutButton />}>
      <ul class={libListClass()} aria-label="Library">
        <LibItem art={<ListTile icon="heart" />} title="Liked" sub={<Count of={likedShown} />} onOpen={() => openLibraryPage('liked')} testid="lib-liked" />
        <LibItem
          art={<ListTile icon="clock" />}
          title="Recently played"
          sub={<Count of={recentShown} />}
          onOpen={() => openLibraryPage('recent')}
          testid="lib-recent"
        />
        {/* Always there on Android (Local offers Add folder while it's off), not only once turned on. */}
        {localAvailable() && (
          <LibItem art={<ListTile icon="folder" />} title="Local" sub={<Count of={localTracks} />} onOpen={() => openLibraryPage('local')} testid="lib-local" />
        )}
      </ul>
      <Playlists />
    </Screen>
  );
}

/** New playlist from Library: its name, then its (empty) page. */
function newPlaylist(): void {
  askName({
    title: 'New playlist',
    confirm: 'Create',
    run: (name) => {
      const r = createPlaylist(name);
      if (r.result === 'created') openUserPlaylist(r.id);
      else if (r.result === 'full') toast(`Couldn't create a playlist: ${PLAYLISTS_MAX} is the most`);
    },
  });
}

/** Library's playlists, newest first, under its lists; with none, a way to make one. */
function Playlists() {
  const all = playlistsShown.value;
  return (
    <section data-testid="lib-playlists">
      <div class="section-head">
        <h2 class="section-title">Playlists</h2>
        {all.length > 0 && (
          <button class="link-btn lib-new" onClick={(e) => afterPress(e.currentTarget, newPlaylist)} data-testid="lib-new-playlist">
            [New playlist]
          </button>
        )}
      </div>
      {all.length ? (
        <ul class={libListClass()} aria-label="Playlists">
          {all.map((p) => (
            <LibItem
              key={p.id}
              art={<Mosaic tracks={p.tracks} size={libraryLayout.value === 'grid' ? 'lg' : 'sm'} />}
              title={p.name}
              sub={plural(p.tracks.length, 'track')}
              onOpen={() => openUserPlaylist(p.id)}
              onHold={() => (playlistMenuFor.value = p.id)}
              testid="lib-playlist"
              nameTestid="lib-playlist-name"
            />
          ))}
        </ul>
      ) : (
        <EmptyState title="No playlists yet" testid="lib-playlists-empty">
          Make one here, or with <Icon name="playlistAdd" size={16} /> on Now Playing.
          <div>
            <button class="btn primary" onClick={(e) => afterPress(e.currentTarget, newPlaylist)} data-testid="lib-make-playlist">
              New playlist
            </button>
          </div>
        </EmptyState>
      )}
    </section>
  );
}

/** An empty list's next step (Liked, Recently played, a playlist): Home, where the Jukebox's tracks are; Back returns. */
export function BrowseJukebox() {
  return (
    <div>
      <button class="btn primary" onClick={(e) => afterPress(e.currentTarget, () => jumpToTab('home'))} data-testid="browse-jukebox">
        Browse the Jukebox
      </button>
    </div>
  );
}

/** Liked in the chosen order: newest likes first (as kept), or A–Z as its letters run. */
const likedAZ = computed(() => groupAZ(likedShown.value, (t) => t.title).flatMap((sec) => sec.items));
const likedOrdered = computed(() => (likedOrder.value === 'az' ? likedAZ.value : likedShown.value));

/** Liked, its own page: Play and Shuffle, the songs. */
export function LikedPage() {
  const tracks = likedOrdered.value;
  const az = likedOrder.value === 'az';
  useSearchContext({ label: 'Liked', key: 'liked', tracks: () => likedOrdered.value });
  return (
    <Screen
      testid="screen-liked"
      title="Liked"
      // How many play offline, until all do; those not saved yet are faded below.
      subtitle={likedCountText(tracks.length, savedLiked.value.length)}
      left={<BackButton testid="liked-back" />}
      scrollKey={`library:liked:${likedOrder.value}`}
      azScroller={az && tracks.length > 0 ? 'beside' : false}
    >
      {tracks.length > 0 && (
        <>
          <PlayShuffle tracks={tracks} ctx={LIKED_CTX} testid="lib" playTestid="lib-play-all" />
          <OrderRow prefix="liked" first="newest" order={likedOrder} />
        </>
      )}
      {tracks.length > 0 && az ? (
        <SongsAZ tracks={tracks} ctx={LIKED_CTX} testid="liked-list" dimUnsaved glow="liked" />
      ) : (
        <div data-testid="liked-list">
          {tracks.length ? (
            <>
              <Tracks tracks={tracks} ctx={LIKED_CTX} dimUnsaved glow="liked" />
              <div class="list-foot end">— end of tape —</div>
            </>
          ) : (
            <EmptyState title="No liked tracks yet">
              Tap <Icon name="heartOutline" size={16} /> on Now Playing, or Like in a track's ⋯ menu.
              <BrowseJukebox />
            </EmptyState>
          )}
        </div>
      )}
    </Screen>
  );
}

/** Recently played, its own page: by day, newest first; [Clear] in its top bar. */
export function RecentPage() {
  const tracks = recentShown.value;
  useSearchContext({ label: 'Recently played', key: 'recent', tracks: () => recentShown.value });
  return (
    <Screen
      testid="screen-recent"
      title="Recently played"
      subtitle={plural(tracks.length, 'track')}
      left={<BackButton testid="recent-back" />}
      scrollKey="library:recent"
      right={
        tracks.length > 0 ? (
          // Away from Play / Shuffle, so it can't be hit by accident.
          <button class="link-btn lib-clear" onClick={confirmClear} data-testid="lib-clear">
            [Clear]
          </button>
        ) : undefined
      }
    >
      {tracks.length > 0 && <PlayShuffle tracks={tracks} ctx={RECENT_CTX} testid="lib" playTestid="lib-play-all" />}
      <div data-testid="recent-list">
        {tracks.length ? (
          <HistoryDays />
        ) : (
          <EmptyState title="Nothing played yet">
            Tracks you play show up here, newest first.
            <BrowseJukebox />
          </EmptyState>
        )}
      </div>
    </Screen>
  );
}

/** Recently played's day headings and rows, for useKeepPlace. */
function historyItems(root: HTMLElement): { el: HTMLElement; key: string }[] {
  return [...root.querySelectorAll<HTMLElement>('[data-day]')].flatMap((day) => [
    { el: day.querySelector<HTMLElement>('.section-head')!, key: 'h|' + day.dataset.day },
    ...[...day.querySelectorAll<HTMLElement>('[data-track-id]')].map((el) => ({ el, key: day.dataset.day + '|' + el.dataset.trackId })),
  ]);
}

/**
 * Recently played, grouped by day (Today, Yesterday, Mon 6 Oct), rendered in chunks as you
 * scroll. A track appears once per day; tapping one plays the whole history from there (it
 * goes to the top; the list stays where it was, useKeepPlace).
 */
function HistoryDays() {
  const root = useRef<HTMLDivElement>(null);
  useKeepPlace(root, historyShown, historyItems);
  const entries = historyShown.value;
  const today = dayKey(Date.now());
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `today`: the labels change at midnight
  const days = useMemo(() => groupByDay(entries, Date.now()), [entries, today]);
  const all = useMemo(() => days.flatMap((d) => d.tracks), [days]);
  const { shown, sentinel, more } = useChunks(all.length, 'history');
  // Each play goes on top, so rows are numbered from the bottom: a new play leaves the
  // numbers (and so the memoised rows) of those already there alone, and onPlay is one
  // function for good (it reads the rows through a ref).
  const rows = useRef(all);
  rows.current = all;
  // The rows list a track once per day; what plays is the history with each track once (as
  // Play does), from the tapped one.
  const onPlay = useCallback((fromEnd: number) => {
    const list = recentShown.peek();
    const id = rows.current[rows.current.length - 1 - fromEnd]?.id;
    void playFrom(
      list,
      Math.max(
        0,
        list.findIndex((t) => t.id === id),
      ),
      RECENT_CTX,
    );
  }, []);
  let offset = 0;
  return (
    <div ref={root}>
      {days.map((d) => {
        const start = offset;
        offset += d.tracks.length;
        if (start >= shown) return null;
        return (
          <section key={d.key} class="day-group" data-testid="history-day" data-day={d.key}>
            <div class="section-head">
              <h3 class="section-title" data-testid="history-day-label">
                {d.label}
              </h3>
              <span class="dim small">{plural(d.tracks.length, 'track')}</span>
            </div>
            <ul class="list" data-testid="track-list">
              {d.tracks.slice(0, shown - start).map((t, i) => (
                <TrackRow key={t.id} track={t} index={all.length - 1 - (start + i)} list={RECENT_LIST} playlist={RECENTLY_PLAYED} onPlay={onPlay} />
              ))}
            </ul>
          </section>
        );
      })}
      {more ? <div ref={sentinel} class="list-foot" aria-hidden="true" /> : <div class="list-foot end">— end of tape —</div>}
    </div>
  );
}
