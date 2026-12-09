import { computed, type ReadonlySignal, type Signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { libraryLayout, likedOrder, localAlbumsOrder, localArtistsOrder, localSongsOrder } from '../../stores/prefs';
import { useCallback, useMemo, useRef } from 'preact/hooks';
import type { Track } from '../../data/model';
import type { PlayContext } from '../../player/types';
import { historyShown, likedShown, recentShown, settings, updateSettings, type LocalView } from '../../stores/library';
import { UNKNOWN_ARTIST } from '../../data/model';
import { UNKNOWN_ALBUM_KEY, byMostSongs, type LocalAlbum, type LocalArtist } from '../../data/localGroups';
import { localAvailable } from '../../data/local';
import { groupAZ } from '../../ui/azSections';
import { AZHead } from '../../ui/components/GridSort';
import { Rail, RailRow, type RailItem } from '../../ui/components/Rail';
import { Cover } from '../../ui/components/Music';
import { addFolder, localFolderList, localLoading, localScan, localGroups, localTracks, lookAgain, newestLocal, scanningName, tracksOf, turnOn, unreachableFolders } from '../../stores/local';
import { SkeletonRows, TrackRow, longPressTo } from '../../ui/components/TrackRow';
import { dayKey, groupByDay } from '../../stores/history';
import { takeSections, useChunks } from '../../ui/useChunks';
import { clearHistoryWithUndo } from '../../stores/undo';
import { Icon, type IconName } from '../../ui/icons';
import { BackButton } from '../../ui/components/BackButton';
import { EmptyState, PlayShuffle, Tracks } from '../../ui/components/TrackList';
import { playFrom } from '../../ui/playAll';
import { Screen } from '../../ui/components/Screen';
import { PLAYLISTS_MAX, createPlaylist, playlistsShown } from '../../stores/playlists';
import { toast } from '../../stores/toast';
import { Mosaic } from '../../ui/components/Mosaic';
import { RECENTLY_PLAYED, askConfirm, askName, jumpToTab, listMenuFor, openLibraryPage, openLocalPage, openUserPlaylist, openSettings, playlistMenuFor, useSearchContext } from '../../ui/nav';
import { list, listKey } from '../../ui/playAll';
import { afterPress } from '../../ui/press';
import { useKeepPlace } from '../../ui/keepPlace';
import { plural } from '../../core/text';
import { uniqueBy } from '../../core/unique';
import { savedLiked } from '../../stores/savedOffline';
import { likedCountText } from '../../ui/likedCount';

const LIKED_CTX = list('Liked');
const RECENT_CTX = list('Recently played');
const LOCAL_CTX = list('Local');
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
function LibItem({ art, title, sub, onOpen, onHold, testid, nameTestid }: { art: ComponentChildren; title: string; sub: ComponentChildren; onOpen: () => void; onHold?: () => void; testid: string; nameTestid?: string }) {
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
  void playFrom(tracks, tracks.findIndex((x) => x.id === t.id), ctx);
}

/** Top right: switches Library between rows and a grid of tiles (remembered). */
function LayoutButton() {
  const grid = libraryLayout.value === 'grid';
  return (
    <button class="icon-btn" onClick={() => (libraryLayout.value = grid ? 'list' : 'grid')} aria-label={grid ? 'Show as a list' : 'Show as a grid'} data-testid="lib-layout">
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
        <LibItem art={<ListTile icon="clock" />} title="Recently played" sub={<Count of={recentShown} />} onOpen={() => openLibraryPage('recent')} testid="lib-recent" />
        {/* Always there on Android (Local offers Add folder while it's off), not only once turned on. */}
        {localAvailable() && <LibItem art={<ListTile icon="folder" />} title="Local" sub={<Count of={localTracks} />} onOpen={() => openLibraryPage('local')} testid="lib-local" />}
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

/** Liked, its own page: Play and Shuffle, the songs. */
/** Liked in the chosen order: newest likes first (as kept), or A–Z as its letters run. */
const likedAZ = computed(() => groupAZ(likedShown.value, (t) => t.title).flatMap((sec) => sec.items));
const likedOrdered = computed(() => (likedOrder.value === 'az' ? likedAZ.value : likedShown.value));

export function LikedPage() {
  const tracks = likedOrdered.value;
  const az = likedOrder.value === 'az';
  useSearchContext({ label: 'Liked', tracks: () => likedOrdered.value });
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
  useSearchContext({ label: 'Recently played', tracks: () => recentShown.value });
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
    void playFrom(list, Math.max(0, list.findIndex((t) => t.id === id)), RECENT_CTX);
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

/** Tracks | Albums | Artists: which kind Local lists, on the filter rail Search's Global kinds use. */
const VIEWS: RailItem<LocalView>[] = [
  { id: 'songs', label: 'Tracks', testid: 'local-view-songs' },
  { id: 'albums', label: 'Albums', testid: 'local-view-albums' },
  { id: 'artists', label: 'Artists', testid: 'local-view-artists' },
];

/** Local as its songs, albums or artists, remembered. */
function ViewSwitch() {
  return (
    <RailRow class="filter-row">
      <Rail items={VIEWS} value={settings.value.localView} onChange={(v) => updateSettings({ localView: v })} kind="radio" variant="filter" label="Show" testid="local-view" />
    </RailRow>
  );
}

/** A local album's or artist's ⋯ (Add to queue, Add to playlist), from its page or held on its cover or row. */
const albumMenu = (a: LocalAlbum) => (listMenuFor.value = { title: a.title, kind: 'album', label: 'Album', tracks: tracksOf(a.songs), cover: a.cover });
const artistMenu = (a: LocalArtist) => (listMenuFor.value = { title: a.name, kind: 'artist', label: 'Artist', tracks: tracksOf(a.songs), cover: artistCover(a) });
const artistCover = (a: LocalArtist) => a.albums.find((x) => x.cover)?.cover;

/** The ⋯ in a local album's or artist's top bar. */
function MoreButton({ name, open, testid }: { name: string; open: () => void; testid: string }) {
  return (
    <button class="icon-btn" onClick={open} aria-label={`More options for ${name}`} aria-haspopup="dialog" data-testid={testid}>
      <Icon name="more" />
    </button>
  );
}

/** Album covers in a grid; a tap opens the album, a hold its ⋯. */
function AlbumCards({ albums }: { albums: LocalAlbum[] }) {
  return (
    <ul class="release-grid">
      {albums.map((a) => (
        <li key={a.key}>
          <button
            class="shelf-btn release-btn"
            onClick={(e) => afterPress(e.currentTarget, () => openLocalPage('localAlbum', a.key))}
            {...longPressTo(() => albumMenu(a))}
            aria-label={`Open album ${a.title}${a.artist ? ` by ${a.artist}` : ''}`}
            data-testid="local-album"
          >
            <Cover url={a.cover} size="md" />
            <span class="shelf-title" data-testid="local-album-title">
              {a.title}
            </span>
            <span class="shelf-year">{!a.artist ? plural(a.songs.length, 'track') : a.year ? `${a.artist} · ${a.year}` : a.artist}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const unknownAlbum = (a: LocalAlbum) => a.key === UNKNOWN_ALBUM_KEY;

/** Local's albums: A–Z under letters, or the most songs first; Unknown album last either way. */
function AlbumGrid() {
  const all = localGroups.value.albums;
  return (
    <div data-testid="local-albums">
      {localAlbumsOrder.value === 'az' ? (
        <AZSections items={all} name={(a) => a.title} unknown={unknownAlbum}>
          {(xs) => <AlbumCards albums={xs} />}
        </AZSections>
      ) : (
        <AlbumCards albums={byMostSongs(all, unknownAlbum)} />
      )}
    </div>
  );
}

/** "2 albums · 7 songs", or only the songs when there's no album. */
const artistCounts = (a: LocalArtist) => (a.albums.length ? `${plural(a.albums.length, 'album')} · ${plural(a.songs.length, 'track')}` : plural(a.songs.length, 'track'));

/** Artist rows; a tap opens the artist, a hold their ⋯. */
function ArtistRows({ artists }: { artists: LocalArtist[] }) {
  return (
    <ul class="list lib-list">
      {artists.map((a) => (
        <li key={a.key} class="row lib-row">
          <button class="row-main" onClick={(e) => afterPress(e.currentTarget, () => openLocalPage('localArtist', a.key))} {...longPressTo(() => artistMenu(a))} data-testid="local-artist">
            <div class="row-art">
              <Cover url={artistCover(a)} size="sm" round />
            </div>
            <div class="row-text">
              <div class="row-title" data-testid="local-artist-name">
                {a.name}
              </div>
              <div class="row-artist">{artistCounts(a)}</div>
            </div>
            <Icon name="chevron" size={16} class="lib-chev" />
          </button>
        </li>
      ))}
    </ul>
  );
}

const unknownArtist = (a: LocalArtist) => a.name === UNKNOWN_ARTIST;

/** Local's artists: A–Z under letters, or the most songs first; Unknown artist last either way. */
function ArtistList() {
  const all = localGroups.value.artists;
  return (
    <div data-testid="local-artists">
      {localArtistsOrder.value === 'az' ? (
        <AZSections items={all} name={(a) => a.name} unknown={unknownArtist}>
          {(xs) => <ArtistRows artists={xs} />}
        </AZSections>
      ) : (
        <ArtistRows artists={byMostSongs(all, unknownArtist)} />
      )}
    </div>
  );
}

/** [items] under A–Z letter heads, as on Genres and Artists (the fast scroller reads them); an Unknown one under "?" at the end. */
function AZSections<T>({ items, name, unknown = () => false, children }: { items: readonly T[]; name: (x: T) => string; unknown?: (x: T) => boolean; children: (xs: T[]) => ComponentChildren }) {
  const rest = items.filter(unknown);
  const sections = [...groupAZ(items.filter((x) => !unknown(x)), name), ...(rest.length ? [{ letter: '?', items: rest }] : [])];
  return (
    <>
      {sections.map((sec) => (
        <section class="az-section" key={sec.letter} data-letter={sec.letter}>
          <AZHead letter={sec.letter} />
          {children(sec.items)}
        </section>
      ))}
    </>
  );
}

/** Songs A–Z under letters; a tap plays them all in this order. Rendered in chunks, the rest in idle time (the scroller reaches all of them). */
function SongsAZ({ tracks, ctx, testid, inLocal, dimUnsaved, glow }: { tracks: Track[]; ctx: PlayContext; testid: string; inLocal?: boolean; dimUnsaved?: boolean; glow?: string }) {
  const { shown, sentinel, more } = useChunks(tracks.length, `${testid}:az`, undefined, { fill: true });
  const list = useRef({ tracks, ctx });
  list.current = { tracks, ctx };
  const play = useCallback((i: number) => void playFrom(list.current.tracks, i, list.current.ctx), []);
  // Grouped once per list (the tracks come sorted A–Z, so the rows keep their index), then cut
  // to what is shown: not sorted again as each chunk comes in.
  const sections = useMemo(() => groupAZ(tracks, (t) => t.title), [tracks]);
  let at = 0;
  return (
    <div data-testid={testid}>
      {takeSections(sections, shown).map((sec) => {
        const from = at;
        at += sec.items.length;
        return (
          <section class="az-section" key={sec.letter} data-letter={sec.letter}>
            <AZHead letter={sec.letter} />
            <ul class="list">
              {sec.items.map((t, i) => (
                <TrackRow key={t.id} track={t} index={from + i} inLocal={inLocal} dimUnsaved={dimUnsaved} glow={glow} list={listKey(ctx)} onPlay={play} />
              ))}
            </ul>
          </section>
        );
      })}
      {more ? <div ref={sentinel} class="list-foot" aria-hidden="true" /> : <div class="list-foot end">— end of tape —</div>}
    </div>
  );
}

/** Newest | A–Z (songs), or Most songs | A–Z (albums, artists): [prefix]-order-<id> test ids. */
const orders = <T extends string>(prefix: string, first: 'newest' | 'songs'): { id: T; label: string; testid: string }[] => [
  { id: first as T, label: first === 'newest' ? 'Newest' : 'Most tracks', testid: `${prefix}-order-${first}` },
  { id: 'az' as T, label: 'A–Z', testid: `${prefix}-order-az` },
];

/** A list's order on the right, and how many there are on the left (Liked's count is its subtitle already). */
function OrderRow<T extends string>({ count, prefix, first, order }: { count?: string; prefix: string; first: 'newest' | 'songs'; order: Signal<T> }) {
  return (
    <div class="local-order">
      {count && (
        <span class="dim small" data-testid={`${prefix}-count`}>
          {count}
        </span>
      )}
      <Rail<T> items={orders<T>(prefix, first)} value={order.value} onChange={(v) => (order.value = v)} kind="radio" label="Order" testid={`${prefix}-order`} />
    </div>
  );
}

/** Local's view: its count and its order. */
function LocalOrderRow({ view }: { view: LocalView }) {
  const g = localGroups.value;
  const count = view === 'albums' ? plural(g.albums.length, 'album') : view === 'artists' ? plural(g.artists.length, 'artist') : plural(localTracks.value.length, 'track');
  const order = view === 'songs' ? localSongsOrder : view === 'albums' ? localAlbumsOrder : localArtistsOrder;
  return <OrderRow count={count} prefix="local" first={view === 'songs' ? 'newest' : 'songs'} order={order} />;
}

/** The current view's order is A–Z: its letters and the fast scroller's letter show. */
const localAZ = (view: LocalView) => (view === 'songs' ? localSongsOrder : view === 'albums' ? localAlbumsOrder : localArtistsOrder).value === 'az';

/** A folder that can't be read right now: its songs are hidden until it's chosen again. */
function Unreachable() {
  return (
    <>
      {unreachableFolders.value.map((f) => (
        <div key={f.id} class="local-gone" role="status" data-testid="local-gone">
          <span>
            Can't reach “{f.name}”{f.songs > 0 ? `: ${plural(f.songs, 'track')} hidden.` : '.'}
          </span>
          <button class="link-btn" onClick={() => void addFolder(f.id)} data-testid="local-gone-again">
            [Choose it again]
          </button>
        </div>
      ))}
    </>
  );
}

/** Local's songs in the chosen order: A–Z (as its letters run) or the newest files first. */
const azLocal = computed(() => groupAZ(localTracks.value, (t) => t.title).flatMap((s) => s.items));
const orderedLocal = computed(() => (localSongsOrder.value === 'newest' ? newestLocal.value : azLocal.value));

/** Library → Local: the songs in the folders chosen in Settings, as songs, albums or artists; + adds a folder, pull down looks again. */
export function LocalPage() {
  const tracks = orderedLocal.value;
  const scan = localScan.value;
  const view = settings.value.localView;
  useSearchContext({ label: 'Local', tracks: () => orderedLocal.value });
  const looking = scan && <p class="local-status" role="status" data-testid="local-status">{`Looking in ${scanningName.value}… ${plural(scan.found, 'track')} so far`}</p>;
  let body;
  if (tracks.length) {
    body = (
      <>
        {looking}
        <PlayShuffle tracks={tracks} ctx={LOCAL_CTX} testid="local" />
        <ViewSwitch />
        <LocalOrderRow view={view} />
        {view === 'albums' ? (
          <AlbumGrid />
        ) : view === 'artists' ? (
          <ArtistList />
        ) : localSongsOrder.value === 'az' ? (
          <SongsAZ tracks={tracks} ctx={LOCAL_CTX} testid="local-list" inLocal />
        ) : (
          <div data-testid="local-list">
            <Tracks tracks={tracks} ctx={LOCAL_CTX} inLocal chunkKey="local" />
            <div class="list-foot end">— end of tape —</div>
          </div>
        )}
      </>
    );
  } else if (scan || localLoading.value) {
    body = (
      <div data-testid="local-looking">
        {looking}
        <SkeletonRows n={6} />
      </div>
    );
  } else if (!settings.value.localMusic || !localFolderList.value.length) {
    body = (
      <EmptyState title="No folders yet" testid="local-empty">
        Choose the folders CyberJuke may play music from. It looks nowhere else.
        <div>
          <button class="btn primary" onClick={() => void turnOn()} data-testid="local-add">
            Add folder
          </button>
        </div>
      </EmptyState>
    );
  } else if (!unreachableFolders.value.length) {
    body = (
      <EmptyState title="No music in these folders" testid="local-none">
        CyberJuke plays MP3, FLAC, Ogg, Opus, M4A and WAV files.
        <div>
          <button class="btn primary" onClick={() => void addFolder()} data-testid="local-none-add">
            Add folder
          </button>
        </div>
        <div>
          <button class="link-btn" onClick={(e) => afterPress(e.currentTarget, openSettings)} data-testid="local-none-folders">
            [Local music settings]
          </button>
        </div>
      </EmptyState>
    );
  }
  return (
    <Screen
      testid="screen-local"
      title="Local"
      subtitle="On this phone"
      left={<BackButton testid="local-back" />}
      right={
        <button class="icon-btn" onClick={(e) => afterPress(e.currentTarget, () => void turnOn())} aria-label="Add folder" data-testid="local-add-top">
          <Icon name="plus" />
        </button>
      }
      scrollKey={`library:local:${view}`}
      azScroller={tracks.length > 0 && localAZ(view) ? 'beside' : false}
      onRefresh={lookAgain}
      refreshOffline
    >
      <Unreachable />
      {body}
    </Screen>
  );
}

/** What a local album or artist page shows once its folder has gone (removed, out of reach, local music off). */
function GonePage({ testid }: { testid: string }) {
  return (
    <Screen testid={testid} title="Local" subtitle="On this phone" left={<BackButton testid="local-back" />}>
      <EmptyState title="Not on this phone any more">Its tracks aren't in your chosen folders now.</EmptyState>
    </Screen>
  );
}

/** A local album: its cover, title, artist (opens the artist), year and songs in track order. */
export function LocalAlbumPage({ albumKey }: { albumKey: string }) {
  const a = localGroups.value.albums.find((x) => x.key === albumKey);
  const tracks = a ? tracksOf(a.songs) : [];
  useSearchContext({ label: a?.title ?? 'Local', key: a && `localAlbum:${a.key}`, tracks: () => tracks });
  if (!a) return <GonePage testid="screen-local-album" />;
  const ctx = list(a.title, `localAlbum:${a.key}`);
  return (
    <Screen testid="screen-local-album" class="album-screen" title={a.title} subtitle="Album · on this phone" left={<BackButton testid="local-album-back" />} right={<MoreButton name={a.title} open={() => albumMenu(a)} testid="local-album-more" />} scrollKey={`local-album:${a.key}`}>
      <div class="album-head">
        <div class="dos album-cover">
          <div class="dos-frame">
            <Cover url={a.cover} size="lg" />
          </div>
          <div class="dos-shadow" aria-hidden="true" />
        </div>
        <div class="album-info">
          <h2 class="album-title" data-testid="album-title">
            {a.title}
          </h2>
          {a.artist ? (
            <button class="np-link album-artist" onClick={(e) => afterPress(e.currentTarget, () => openLocalPage('localArtist', a.artistKey))} data-testid="album-artist">
              {a.artist}
            </button>
          ) : (
            <div class="album-artist dim">Tracks with no album tag</div>
          )}
          <div class="dim small">{a.year ? `${a.year} · ${plural(tracks.length, 'track')}` : plural(tracks.length, 'track')}</div>
        </div>
      </div>
      <PlayShuffle tracks={tracks} ctx={ctx} testid="album" />
      <div data-testid="local-album-list">
        <Tracks tracks={tracks} ctx={ctx} inLocal hideAlbum />
      </div>
      <div class="list-foot end">— end of tape —</div>
    </Screen>
  );
}

/** How many albums a local artist's row shows: Global's artist shelves show 10, then "Show all". */
const ARTIST_ROW_MAX = 10;

/** One local album as a cover with its title and year; opens the album. */
function LocalAlbumCard({ album }: { album: LocalAlbum }) {
  return (
    <button
      class="shelf-btn release-btn"
      onClick={(e) => afterPress(e.currentTarget, () => openLocalPage('localAlbum', album.key))}
      {...longPressTo(() => albumMenu(album))}
      aria-label={`Open album ${album.title}${album.year ? `, ${album.year}` : ''}`}
      data-testid="local-album"
    >
      <Cover url={album.cover} size="md" />
      <span class="shelf-title" data-testid="local-album-title">
        {album.title}
      </span>
      {album.year > 0 && <span class="shelf-year">{album.year}</span>}
    </button>
  );
}

/** A local artist: Play and Shuffle, their albums newest first, then every song of theirs. */
export function LocalArtistPage({ artistKey }: { artistKey: string }) {
  const a = localGroups.value.artists.find((x) => x.key === artistKey);
  const tracks = a ? tracksOf(a.songs) : [];
  useSearchContext({ label: a?.name ?? 'Local', key: a && `localArtist:${a.key}`, tracks: () => tracks });
  if (!a) return <GonePage testid="screen-local-artist" />;
  const ctx = list(a.name, `localArtist:${a.key}`);
  return (
    <Screen testid="screen-local-artist" title={a.name} subtitle="Artist · on this phone" left={<BackButton testid="local-artist-back" />} right={<MoreButton name={a.name} open={() => artistMenu(a)} testid="local-artist-more" />} scrollKey={`local-artist:${a.key}`}>
      <PlayShuffle tracks={tracks} ctx={ctx} testid="artist" />
      {a.albums.length > 0 && (
        <section data-kind="album" data-testid="local-artist-albums">
          <div class="section-head">
            <h2 class="section-title">Albums</h2>
            {a.albums.length > ARTIST_ROW_MAX && (
              <button
                class="link-btn see-all"
                onClick={(e) => afterPress(e.currentTarget, () => openLocalPage('localAlbums', a.key))}
                aria-label={`Show all albums by ${a.name}`}
                data-testid="local-show-all"
              >
                [Show all]
              </button>
            )}
          </div>
          <ul class="shelf">
            {a.albums.slice(0, ARTIST_ROW_MAX).map((al) => (
              <li key={al.key} class="shelf-item">
                <LocalAlbumCard album={al} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <div class="section-head">
        <h2 class="section-title">Tracks</h2>
      </div>
      <div data-testid="local-artist-songs">
        <Tracks tracks={tracks} ctx={ctx} inLocal />
      </div>
      <div class="list-foot end">— end of tape —</div>
    </Screen>
  );
}

/** "Show all" of a local artist's albums: every one as a grid, newest first, as on Global. */
export function LocalArtistAlbumsPage({ artistKey }: { artistKey: string }) {
  const a = localGroups.value.artists.find((x) => x.key === artistKey);
  if (!a) return <GonePage testid="screen-local-albums" />;
  return (
    <Screen testid="screen-local-albums" title="Albums" subtitle={`${a.name} · ${plural(a.albums.length, 'album')}`} left={<BackButton testid="local-albums-back" />} scrollKey={`local-albums:${a.key}`}>
      <ul class="release-grid">
        {a.albums.map((al) => (
          <li key={al.key}>
            <LocalAlbumCard album={al} />
          </li>
        ))}
      </ul>
      <div class="list-foot end">— end of tape —</div>
    </Screen>
  );
}
