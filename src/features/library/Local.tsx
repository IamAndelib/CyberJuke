/** Library → Local: the phone's own music, as songs, albums and artists, and a local album's and artist's pages. */
import { computed } from '@preact/signals';
import { localAlbumsOrder, localArtistsOrder, localSongsOrder } from '../../stores/prefs';
import { UNKNOWN_ARTIST } from '../../data/model';
import { settings, updateSettings, type LocalView } from '../../stores/library';
import { UNKNOWN_ALBUM_KEY, byMostSongs, type LocalAlbum, type LocalArtist } from '../../data/localGroups';
import { groupAZ } from '../../ui/azSections';
import { Rail, RailRow, type RailItem } from '../../ui/components/Rail';
import { Cover } from '../../ui/components/Music';
import {
  addFolder,
  localFolderList,
  localLoading,
  localScan,
  localGroups,
  localTracks,
  lookAgain,
  newestLocal,
  scanningName,
  tracksOf,
  turnOn,
  unreachableFolders,
} from '../../stores/local';
import { SkeletonRows, longPressTo } from '../../ui/components/TrackRow';
import { Icon } from '../../ui/icons';
import { BackButton } from '../../ui/components/BackButton';
import { EmptyState, PlayShuffle, Tracks } from '../../ui/components/TrackList';
import { Screen } from '../../ui/components/Screen';
import { listMenuFor, openLocalPage, openSettings, useSearchContext } from '../../ui/nav';
import { list } from '../../ui/playAll';
import { afterPress } from '../../ui/press';
import { plural } from '../../core/text';
import { AZSections, OrderRow, SongsAZ } from './lists';

export const LOCAL_CTX = list('Local', 'local');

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
      <Rail
        items={VIEWS}
        value={settings.value.localView}
        onChange={(v) => updateSettings({ localView: v })}
        kind="radio"
        variant="filter"
        label="Show"
        testid="local-view"
      />
    </RailRow>
  );
}

/** A local album's or artist's ⋯ (Add to queue, Add to playlist), from its page or held on its cover or row. */
const albumMenu = (a: LocalAlbum) => (listMenuFor.value = { title: a.title, kind: 'album', label: 'Album', tracks: tracksOf(a.songs), cover: a.cover });
const artistMenu = (a: LocalArtist) =>
  (listMenuFor.value = { title: a.name, kind: 'artist', label: 'Artist', tracks: tracksOf(a.songs), cover: artistCover(a) });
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
const artistCounts = (a: LocalArtist) =>
  a.albums.length ? `${plural(a.albums.length, 'album')} · ${plural(a.songs.length, 'track')}` : plural(a.songs.length, 'track');

/** Artist rows; a tap opens the artist, a hold their ⋯. */
function ArtistRows({ artists }: { artists: LocalArtist[] }) {
  return (
    <ul class="list lib-list">
      {artists.map((a) => (
        <li key={a.key} class="row lib-row">
          <button
            class="row-main"
            onClick={(e) => afterPress(e.currentTarget, () => openLocalPage('localArtist', a.key))}
            {...longPressTo(() => artistMenu(a))}
            data-testid="local-artist"
          >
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

/** Local's view: its count and its order. */
function LocalOrderRow({ view }: { view: LocalView }) {
  const g = localGroups.value;
  const count =
    view === 'albums' ? plural(g.albums.length, 'album') : view === 'artists' ? plural(g.artists.length, 'artist') : plural(localTracks.value.length, 'track');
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
export const orderedLocal = computed(() => (localSongsOrder.value === 'newest' ? newestLocal.value : azLocal.value));

/** Library → Local: the songs in the folders chosen in Settings, as songs, albums or artists; + adds a folder, pull down looks again. */
export function LocalPage() {
  const tracks = orderedLocal.value;
  const scan = localScan.value;
  const view = settings.value.localView;
  useSearchContext({ label: 'Local', key: 'local', tracks: () => orderedLocal.value });
  const looking = scan && (
    <p class="local-status" role="status" data-testid="local-status">{`Looking in ${scanningName.value}… ${plural(scan.found, 'track')} so far`}</p>
  );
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
    <Screen
      testid="screen-local-album"
      class="album-screen"
      title={a.title}
      subtitle="Album · on this phone"
      left={<BackButton testid="local-album-back" />}
      right={<MoreButton name={a.title} open={() => albumMenu(a)} testid="local-album-more" />}
      scrollKey={`local-album:${a.key}`}
    >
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
            <button
              class="np-link album-artist"
              onClick={(e) => afterPress(e.currentTarget, () => openLocalPage('localArtist', a.artistKey))}
              data-testid="album-artist"
            >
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
    <Screen
      testid="screen-local-artist"
      title={a.name}
      subtitle="Artist · on this phone"
      left={<BackButton testid="local-artist-back" />}
      right={<MoreButton name={a.name} open={() => artistMenu(a)} testid="local-artist-more" />}
      scrollKey={`local-artist:${a.key}`}
    >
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
    <Screen
      testid="screen-local-albums"
      title="Albums"
      subtitle={`${a.name} · ${plural(a.albums.length, 'album')}`}
      left={<BackButton testid="local-albums-back" />}
      scrollKey={`local-albums:${a.key}`}
    >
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
