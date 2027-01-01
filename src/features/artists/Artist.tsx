import { signal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { artistKey } from '../../data/artists';
import type { Track } from '../../data/model';
import { mergeTracks } from '../../data/search';
import { SHELF_LABEL, SHELF_ORDER, music, shelfToken, type MusicItem, type ReleaseKind } from '../../data/ytmusic';
import { catalog } from '../../stores/catalog';
import { displayArtist, jukeboxTracksBy } from '../../stores/artists';
import { toggleFavoriteArtistWithUndo } from '../../stores/undo';
import { useFavArtist } from '../../ui/useFavs';
import { useSearchContext, type AlbumRef, openSignIn } from '../../ui/nav';
import { CatalogPending, PlayShuffle, Tracks } from '../../ui/components/TrackList';
import { list as listCtx } from '../../ui/playAll';
import { SkeletonRows } from '../../ui/components/TrackRow';
import { Screen } from '../../ui/components/Screen';
import { OfflineGate, useSeenOnline } from '../../ui/components/OfflineGate';
import { LinkRow, ListTile } from '../../ui/components/LinkRow';
import { isSignedIn } from '../../data/auth';
import { refreshCatalog, sayRefreshFailed } from '../../ui/refresh';
import { PageStar } from '../../ui/components/FavTile';
import { AlbumShelf, GlobalError, LoadMore, ReleaseShelf, releaseRef } from '../../ui/components/Music';
import {
  ARTIST_SONGS_MAX,
  MUSIC_ITEM_OPTS,
  MUSIC_TRACK_OPTS,
  albumsLoader,
  artistPageLoader,
  artistSongsLoader,
  moreByLoader,
  type ArtistPageMeta,
  type TopCursor,
} from '../../ui/musicFeeds';
import { feedKey, feeds, fillFeed, isFilling, type Feed } from '../../stores/feed';
import { useFeed } from '../../ui/usePaged';
import { plural } from '../../core/text';
import { loadByArtist } from '../../core/offlineText';
import { BackButton } from '../../ui/components/BackButton';

function ShelfSkeleton() {
  return (
    <ul class="shelf" aria-hidden="true" data-testid="album-skeleton">
      {Array.from({ length: 4 }, (_, i) => (
        <li class="shelf-item" key={i}>
          <div class="art art-md skel-block" />
          <div class="skel-line" style={{ width: '80%' }} />
        </li>
      ))}
    </ul>
  );
}

/** The Jukebox's tracks an artist page shows before [Show N more]. */
const JUKEBOX_FIRST = 5;

/** Section test ids per shelf. */
const SHELF_TESTID: Record<ReleaseKind, string> = { album: 'artist-albums', live: 'artist-live', ep: 'artist-eps', single: 'artist-singles' };

/**
 * Artist page, in order: Shared on the Jukebox; then from the artist's own page Top
 * songs, Albums, Live albums, EPs and Singles (empty shelves hidden). When the artist
 * page can't be read, the channel-filtered "More by" and Albums from search instead.
 */
export function ArtistPage({ name: raw }: { name: string }) {
  const name = displayArtist(raw);
  const key = artistKey(name);
  const jukebox = jukeboxTracksBy(name);
  const catalogReady = catalog.tracks.value.length > 0;
  const ctx = listCtx(name, `artist:${name}`);
  // The newest few, then the rest a tap away ([Show N more]: the list grows in place), so Top songs and the albums aren't buried (Spotify's "Popular").
  const [allJukebox, setAllJukebox] = useState(false);

  const page = useFeed(feedKey.artistPage(key), artistPageLoader(name), MUSIC_TRACK_OPTS);
  useArtistHere(name, page.feed);
  const meta = page.snap.meta;
  const failed = page.snap.status === 'error';
  const notFound = catalog.complete.value && !jukebox.length && meta?.resolved === false;
  // Offline, the Jukebox's tracks kept on the phone still show (dimmed, as on Home and in Search); only Global's part waits.
  const seen = useSeenOnline();

  return (
    <Screen
      testid="screen-artist"
      title={name}
      subtitle="Artist"
      scrollKey={`artist:${key}`}
      left={<BackButton testid="artist-back" />}
      right={notFound ? undefined : <ArtistFavButton name={name} />}
      // Both halves of the page: the Jukebox's tracks and the artist's own page (a fallback
      // showing after it failed gets another try).
      onRefresh={async () => {
        if (meta?.channelId) music.forget(meta.channelId);
        const [, err] = await Promise.all([refreshCatalog(), page.feed.refresh()]);
        sayRefreshFailed(err);
      }}
    >
      <OfflineGate seen={seen || catalogReady}>
        {notFound ? (
          <NotFound name={name} />
        ) : (
          <>
            <section data-testid="artist-jukebox">
              <div class="section-head">
                <h2 class="section-title">Shared on the Jukebox</h2>
                {jukebox.length > 0 && <span class="dim small">{plural(jukebox.length, 'track')}</span>}
              </div>
              {!isSignedIn.value ? (
                <ul class="list">
                  <LinkRow
                    art={<ListTile icon="share" />}
                    title="Sign in to Cyberspace"
                    sub="See what people shared"
                    onOpen={openSignIn}
                    testid="artist-signin"
                  />
                </ul>
              ) : !jukebox.length && !catalog.complete.value ? (
                // P7: a failed catalog says so and offers Retry, instead of an endless skeleton.
                <CatalogPending />
              ) : jukebox.length ? (
                <>
                  <PlayShuffle tracks={jukebox} ctx={ctx} testid="artist-jukebox" />
                  <Tracks tracks={allJukebox ? jukebox : jukebox.slice(0, JUKEBOX_FIRST)} ctx={ctx} queue={() => jukebox} />
                  {!allJukebox && jukebox.length > JUKEBOX_FIRST && (
                    <div class="list-foot">
                      <button
                        class="link-btn"
                        onClick={(e) => {
                          // The button goes: focus (TalkBack, a keyboard) moves on to the first track it shows.
                          const list = e.currentTarget.closest('section');
                          setAllJukebox(true);
                          requestAnimationFrame(() => list?.querySelectorAll<HTMLElement>('[data-testid="track-play"]')[JUKEBOX_FIRST]?.focus());
                        }}
                        data-testid="artist-jukebox-all"
                      >
                        [Show {jukebox.length - JUKEBOX_FIRST} more]
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p class="section-note dim">Nothing by {name} has been shared on the Jukebox yet.</p>
              )}
            </section>

            <OfflineGate seen={seen} body={loadByArtist('tracks and albums')}>
              {failed ? (
                <SearchSections name={name} />
              ) : page.snap.status === 'loading' ? (
                <div data-testid="artist-page-loading">
                  <section>
                    <div class="section-head">
                      <h2 class="section-title">Top tracks</h2>
                    </div>
                    <SkeletonRows n={4} />
                  </section>
                  <section>
                    <div class="section-head">
                      <h2 class="section-title">Albums</h2>
                    </div>
                    <ShelfSkeleton />
                  </section>
                </div>
              ) : meta?.resolved === false ? null : (
                <>
                  {page.snap.items.length > 0 && (
                    <section data-testid="artist-top">
                      <div class="section-head">
                        <h2 class="section-title">Top tracks</h2>
                      </div>
                      <PlayShuffle tracks={page.snap.items} ctx={ctx} testid="artist-top" />
                      <Tracks tracks={page.snap.items} ctx={ctx} />
                      {page.snap.hasMore && (
                        <LoadMore busy={page.snap.loadingMore} error={!!page.snap.error} onClick={() => page.feed.loadMore()} testid="top-load-more" />
                      )}
                    </section>
                  )}
                  {meta &&
                    SHELF_ORDER.map((kind) => (
                      <ReleaseShelf
                        key={kind}
                        kind={kind}
                        title={SHELF_LABEL[kind]}
                        releases={meta.releases[kind]}
                        artist={name}
                        token={shelfToken(kind, meta.more)}
                        channelId={meta.channelId}
                        testid={SHELF_TESTID[kind]}
                      />
                    ))}
                </>
              )}
            </OfflineGate>
          </>
        )}
      </OfflineGate>
    </Screen>
  );
}

/** Nobody by this name on the Jukebox or on Global (a local file's uploader, say): a 404 instead of empty sections. */
function NotFound({ name }: { name: string }) {
  return (
    <div class="nf" role="status" data-testid="artist-404">
      <p class="sr-only">{`No artist named “${name}” on the Jukebox or on Global.`}</p>
      <div class="nf-big" aria-hidden="true">
        404
      </div>
      <pre class="nf-term" aria-hidden="true">
        {'> locate '}
        <b>"{name}"</b>
        {'\n  jukebox ........ 0 tracks\n  global ......... no match\n  radio .......... dead air\n'}
        <span class="nf-err">{'> ERR 404: ARTIST NOT FOUND'}</span>
        {'\n> _'}
      </pre>
    </div>
  );
}

/** The artist page's star (starred here, on the grid or by an Undo: it follows). */
function ArtistFavButton({ name }: { name: string }) {
  const fav = useFavArtist(name);
  return <PageStar name={name} fav={fav} onToggle={() => toggleFavoriteArtistWithUndo(name)} testid="artist-page-fav" />;
}

/**
 * Here search on an artist page covers everything on it: the artist's Jukebox tracks,
 * Top songs, and their full song list (read the first time Search shows Here, up to
 * ARTIST_SONGS_MAX songs, cached with the page), each song once, Jukebox first; plus
 * the releases on the page by title. Results update as the song list arrives.
 */
function useArtistHere(name: string, page: Feed<Track, TopCursor, ArtistPageMeta>): void {
  const key = artistKey(name);
  /** Bumped on every change of the page or song list: Search's reads depend on it. */
  const rev = useMemo(() => signal(0), []);
  /** Search has shown Here at least once: the song list is wanted. */
  const wanted = useRef(false);
  const url = page.snapshot.meta?.songsUrl;
  const songsKey = `artistsongs:${key}`;
  const songs = url ? feeds.obtain(songsKey, artistSongsLoader(name, url), MUSIC_TRACK_OPTS) : null;

  useEffect(() => {
    if (songs) feeds.touch(songsKey);
    const bump = () => rev.value++;
    const offPage = page.subscribe(bump);
    const offSongs = songs?.subscribe(bump);
    // The list can be found only once the page has loaded: start it if Search asked already.
    if (songs && wanted.current) fillFeed(songs, ARTIST_SONGS_MAX);
    bump();
    return () => {
      offPage();
      offSongs?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `songsKey` is fixed for a given `songs` feed, and `rev` is a stable signal (written, not read).
  }, [page, songs]);

  const merged = useRef<{ inputs: Track[][]; out: Track[] } | null>(null);
  useSearchContext({
    label: name,
    key: `artist:${name}`,
    tracks: () => {
      void rev.value;
      const inputs = [jukeboxTracksBy(name), page.snapshot.items, songs?.snapshot.items ?? []];
      const m = merged.current;
      if (m && m.inputs.every((l, i) => l === inputs[i])) return m.out;
      const out = mergeTracks([inputs[0], inputs[1], inputs[2].slice(0, ARTIST_SONGS_MAX)]);
      merged.current = { inputs, out };
      return out;
    },
    load: () => {
      wanted.current = true;
      if (songs) fillFeed(songs, ARTIST_SONGS_MAX);
      rev.value++;
    },
    loading: () => {
      void rev.value;
      if (page.snapshot.status === 'loading') return true;
      return wanted.current && !!songs && isFilling(songs.snapshot, ARTIST_SONGS_MAX);
    },
    albums: () => {
      void rev.value;
      const meta = page.snapshot.meta;
      if (!meta?.resolved) return [];
      const out: AlbumRef[] = [];
      for (const kind of SHELF_ORDER) for (const r of meta.releases[kind]) out.push(releaseRef(r, name, kind));
      return out;
    },
  });
}

/** Fallback when the artist page can't be read: "More by" and Albums from channel-filtered search. */
function SearchSections({ name }: { name: string }) {
  const key = artistKey(name);
  const jukebox = jukeboxTracksBy(name);
  const more = useFeed(`moreby:${key}`, moreByLoader(name), MUSIC_TRACK_OPTS);
  const albums = useFeed<MusicItem, never>(`albums:${key}`, albumsLoader(name), MUSIC_ITEM_OPTS);
  const shared = new Set(jukebox.map((t) => t.ytId));
  const moreTracks = more.snap.items.filter((t) => !shared.has(t.ytId));
  return (
    <>
      {more.snap.meta?.resolved === false ? null : (
        <section data-testid="artist-more">
          <div class="section-head">
            <h2 class="section-title">More by {name}</h2>
          </div>
          {more.snap.status === 'loading' ? (
            <SkeletonRows n={4} />
          ) : more.snap.status === 'error' && more.snap.error ? (
            <GlobalError
              error={more.snap.error}
              onRetry={() => more.feed.retry()}
              unavailable="Couldn't load more by this artist."
              offlineBody={loadByArtist('more')}
            />
          ) : moreTracks.length ? (
            <>
              <PlayShuffle tracks={moreTracks} ctx={listCtx(name, `artist:${name}`)} testid="artist-more" />
              <Tracks tracks={moreTracks} ctx={listCtx(name, `artist:${name}`)} />
              {more.snap.hasMore && <LoadMore busy={more.snap.loadingMore} error={!!more.snap.error} onClick={() => more.feed.loadMore()} />}
            </>
          ) : (
            <p class="section-note dim">Nothing more found.</p>
          )}
        </section>
      )}

      <section data-testid="artist-albums">
        <div class="section-head">
          <h2 class="section-title">Albums</h2>
        </div>
        {albums.snap.status === 'loading' ? (
          <ShelfSkeleton />
        ) : albums.snap.status === 'error' && albums.snap.error ? (
          <GlobalError
            error={albums.snap.error}
            onRetry={() => albums.feed.retry()}
            testid="albums-error"
            unavailable="Couldn't load albums by this artist."
            offlineBody={loadByArtist('albums')}
          />
        ) : albums.snap.items.length ? (
          <AlbumShelf items={albums.snap.items} fallbackArtist={name} />
        ) : (
          <p class="section-note dim">No albums found.</p>
        )}
      </section>
    </>
  );
}
