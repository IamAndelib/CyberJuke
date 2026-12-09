/**
 * Pieces for Global (YouTube Music) content: square covers, the albums shelf, the
 * artist page's discography shelves and grid, album/playlist/artist result rows, an
 * album's tracks and its ⋯ menu (held on any cover), and the error box. Never names the provider.
 */
import { ArtFrame } from './Art';
import type { ComponentChildren } from 'preact';
import {
  RELEASE_LABEL,
  groupReleases,
  shelfToken,
  isByArtist,
  isEndOfList,
  itemChannelId,
  music,
  musicErrorText,
  musicTracks,
  type MusicFilter,
  type MusicItem,
  type MusicErrorCode,
  type MusicPage,
  type Release,
  type ReleaseKind,
} from '../../data/ytmusic';
import { artistChannels } from '../../stores/artistChannels';
import type { Track } from '../../data/model';
import type { LoadError } from '../../core/errors';
import { online } from '../../core/network';
import { OFFLINE } from '../../core/offlineText';
import { plural } from '../../core/text';
import { feeds, loadAll, type Feed, type FeedLoader, type FeedOptions } from '../../stores/feed';
import { dismissToast, toast } from '../../stores/toast';
import { BRIDGE_MAX_ITEMS } from '../../player/native';
import { Icon } from '../icons';
import { OfflineState } from './OfflineGate';
import { listMenuFor, openAlbumPage, openArtistPage, openReleasesPage, type AlbumRef } from '../nav';
import { longPressTo } from './TrackRow';
import { afterPress } from '../press';

/** Square cover art (albums, playlists, artists) with the same pixel treatment as track art. */
export function Cover({ url, size = 'md', round, class: cls }: { url?: string; size?: 'sm' | 'md' | 'lg'; round?: boolean; class?: string }) {
  return (
    <ArtFrame
      url={url}
      class={`art art-cover art-${size}${round ? ' art-round' : ''}${cls ? ' ' + cls : ''}`}
      placeholder={round ? 'artists' : 'note'}
      big={size === 'lg'}
    />
  );
}

/** An album or playlist page's own name, artist and cover, once loaded (before: the AlbumRef's). */
interface AlbumMeta {
  title: string;
  subtitle: string;
  thumbnailUrl?: string;
}

/** The feed of an album's or playlist's tracks: its page reads it, and so does its menu held on a cover. */
export const albumFeedKey = (album: AlbumRef) => `album:${album.url}`;

/** An album's or playlist's tracks, a page at a time, and its own name, artist and cover. */
export function albumLoader(album: AlbumRef): FeedLoader<Track, string, AlbumMeta> {
  // An album's tracks carry its name (not a playlist's: a mix of albums), the same on every
  // page of it, so the player knows they belong together (Gapless playback and Crossfade).
  const albumName = album.kind === 'album' ? album.title : undefined;
  return async (next) => {
    if (next) {
      const p = await music.more(next);
      return { items: musicTracks(p.items, album.subtitle, albumName), cursor: p.next ?? null };
    }
    const p = await music.playlist(album.url);
    // The album's own subtitle may be empty: fall back to what the search said.
    const subtitle = p.subtitle || album.subtitle;
    return {
      items: musicTracks(p.items, subtitle, albumName),
      cursor: p.next ?? null,
      meta: { title: p.title || album.title, subtitle, thumbnailUrl: p.thumbnailUrl || album.thumbnailUrl },
    };
  };
}

/** A Global album's or playlist's every track (to the bridge's cap), its later pages loaded first ("Loading tracks…"): Play, Shuffle and its ⋯. */
export async function loadWhole<C, M>(feed: Feed<Track, C, M>): Promise<{ tracks: Track[]; complete: boolean }> {
  const loading = toast('Loading tracks…', 'wait');
  const r = await loadAll(feed, BRIDGE_MAX_ITEMS);
  dismissToast(loading);
  return { tracks: r.items, complete: r.complete };
}

/**
 * An album's or playlist's ⋯ (Add to queue, Add to playlist): from its page, or held on its cover or row anywhere.
 * What hasn't loaded yet (from a cover: all of it) loads first, into the feed its page shows.
 */
export function openAlbumMenu(album: AlbumRef): void {
  const feed = feeds.get(albumFeedKey(album), albumLoader(album), MUSIC_TRACK_OPTS);
  const s = feed.snapshot;
  listMenuFor.value = {
    title: s.meta?.title ?? album.title,
    kind: album.kind,
    label: album.label ?? (album.kind === 'album' ? 'Album' : 'Playlist'),
    tracks: s.items,
    cover: s.meta?.thumbnailUrl ?? album.thumbnailUrl,
    ...((s.status !== 'ready' || s.hasMore) && { all: () => loadWhole(feed) }),
  };
}

function albumRef(item: MusicItem, fallbackArtist = ''): AlbumRef {
  return {
    url: item.url,
    title: item.title,
    subtitle: item.subtitle || fallbackArtist,
    thumbnailUrl: item.thumbnailUrl,
    kind: item.kind === 'album' ? 'album' : 'playlist',
  };
}

/** Horizontal row of album covers. */
export function AlbumShelf({ items, fallbackArtist, testid = 'album-shelf' }: { items: MusicItem[]; fallbackArtist?: string; testid?: string }) {
  return (
    <ul class="shelf" data-testid={testid}>
      {items.map((it) => (
        <li key={it.url} class="shelf-item">
          <button
            class="shelf-btn"
            {...longPressTo(() => openAlbumMenu(albumRef(it, fallbackArtist)))}
            onClick={(e) => afterPress(e.currentTarget, () => openAlbumPage(albumRef(it, fallbackArtist)))}
            data-testid="album-card"
            aria-label={`Open album ${it.title}`}
          >
            <Cover url={it.thumbnailUrl} size="md" />
            <span class="shelf-title">{it.title}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function releaseRef(r: Release, artist: string, kind: ReleaseKind = r.kind): AlbumRef {
  return { url: r.url, title: r.title, subtitle: artist, thumbnailUrl: r.thumbnailUrl, kind: 'album', label: RELEASE_LABEL[kind], ...(r.year && { year: r.year }) };
}

/** One release: square cover, title, year. Opens the album page. */
function ReleaseCard({ release, artist, kind }: { release: Release; artist: string; kind: ReleaseKind }) {
  const label = RELEASE_LABEL[kind];
  return (
    <button
      class="shelf-btn release-btn"
      {...longPressTo(() => openAlbumMenu(releaseRef(release, artist, kind)))}
      onClick={(e) => afterPress(e.currentTarget, () => openAlbumPage(releaseRef(release, artist, kind)))}
      data-testid="release-card"
      data-kind={kind}
      aria-label={`Open ${label.toLowerCase()} ${release.title}${release.year ? `, ${release.year}` : ''}`}
    >
      <Cover url={release.thumbnailUrl} size="md" />
      <span class="shelf-title" data-testid="release-title">
        {release.title}
      </span>
      {release.year && (
        <span class="shelf-year" data-testid="release-year">
          {release.year}
        </span>
      )}
    </button>
  );
}

/**
 * One discography shelf on the artist page (Albums, Live albums, EPs, Singles): a
 * horizontal row of covers, and "See all" when the artist page offers the full list.
 * Hidden when empty.
 */
export function ReleaseShelf({
  kind,
  title,
  releases,
  artist,
  token,
  channelId,
  testid,
}: {
  kind: ReleaseKind;
  title: string;
  releases: Release[];
  artist: string;
  token?: string;
  channelId?: string;
  testid: string;
}) {
  if (!releases.length) return null;
  return (
    <section data-testid={testid} data-kind={kind}>
      <div class="section-head">
        <h2 class="section-title">{title}</h2>
        {token && channelId && (
          <button
            class="link-btn see-all"
            onClick={(e) => afterPress(e.currentTarget, () => openReleasesPage({ artist, channelId, kind, token }))}
            aria-label={`Show all ${title.toLowerCase()} by ${artist}`}
            data-testid="see-all"
          >
            [Show all]
          </button>
        )}
      </div>
      <ul class="shelf" data-testid="release-shelf">
        {releases.map((r) => (
          <li key={r.url} class="shelf-item">
            <ReleaseCard release={r} artist={artist} kind={kind} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Every release of one shelf as a grid ("See all"). */
export function ReleaseGrid({ releases, artist, kind }: { releases: Release[]; artist: string; kind: ReleaseKind }) {
  return (
    <ul class="release-grid" data-testid="release-grid">
      {releases.map((r) => (
        <li key={r.url}>
          <ReleaseCard release={r} artist={artist} kind={kind} />
        </li>
      ))}
    </ul>
  );
}

/** Releases matching a Here search: a row of small covers that open the album page. */
export function CoverRow({ items, testid = 'here-releases' }: { items: AlbumRef[]; testid?: string }) {
  return (
    <ul class="shelf shelf-sm" data-testid={testid}>
      {items.map((r) => (
        <li key={r.url} class="shelf-item">
          <button
            class="shelf-btn release-btn"
            {...longPressTo(() => openAlbumMenu(r))}
            onClick={(e) => afterPress(e.currentTarget, () => openAlbumPage(r))}
            aria-label={`Open ${(r.label ?? (r.kind === 'album' ? 'Album' : 'Playlist')).toLowerCase()} ${r.title}`}
            data-testid="here-release"
          >
            <Cover url={r.thumbnailUrl} size="md" />
            <span class="shelf-title" data-testid="release-title">
              {r.title}
            </span>
            {r.label && <span class="shelf-year">{r.label}</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** An album, playlist or artist in Global search results. */
export function MusicRow({ item }: { item: MusicItem }) {
  const isArtist = item.kind === 'artist';
  const sub = isArtist
    ? 'Artist'
    : [item.kind === 'album' ? 'Album' : 'Playlist', item.subtitle, item.itemCount ? plural(item.itemCount, 'track') : ''].filter(Boolean).join(' · ');
  return (
    <li class="row" data-testid="music-row" data-kind={item.kind}>
      <button
        class="row-main"
        // An album or playlist held: its menu, as on its page (an artist has none).
        {...(!isArtist && longPressTo(() => openAlbumMenu(albumRef(item))))}
        onClick={(e) =>
          afterPress(e.currentTarget, () => {
            if (!isArtist) return openAlbumPage(albumRef(item));
            // The channel is known already: the artist page needs no lookup.
            artistChannels.remember(item.title, itemChannelId(item));
            openArtistPage(item.title);
          })
        }
        aria-label={`${isArtist ? 'Open artist' : item.kind === 'album' ? 'Open album' : 'Open playlist'} ${item.title}`}
        data-testid="music-open"
      >
        <div class="row-art">
          <Cover url={item.thumbnailUrl} size="sm" round={isArtist} />
        </div>
        <div class="row-text">
          <div class="row-title" data-testid="music-title">
            {item.title}
          </div>
          <div class="row-artist">{sub}</div>
        </div>
        <span class="row-go" aria-hidden="true">
          <Icon name="chevron" size={16} />
        </span>
      </button>
    </li>
  );
}

/** A Global list that failed: offline, the offline state; online, [ NO SIGNAL ] and why. */
export function GlobalError({
  error,
  onRetry,
  testid = 'global-error',
  unavailable,
  offlineBody = OFFLINE.global,
}: {
  error: LoadError;
  onRetry?: () => void;
  testid?: string;
  /** What offline says it needs the connection for (by default, Global search). */
  offlineBody?: string;
  /** What to say when it isn't the network or a block (by default, that Global isn't available). */
  unavailable?: string;
}) {
  if (!online.value) return <OfflineState body={offlineBody} onRedial={onRetry} alert compact />;
  const code = (error.code as MusicErrorCode) ?? 'UNAVAILABLE';
  return (
    <div class="state compact" role="alert" data-testid={testid} data-code={error.code}>
      <div class="state-glyph" aria-hidden="true">
        [ NO SIGNAL ]
      </div>
      <div class="state-title">Global isn't answering</div>
      <div class="state-body">{unavailable && code !== 'NETWORK' && code !== 'BOT_CHECK' ? unavailable : musicErrorText({ code })}</div>
      {onRetry && (
        <button class="btn" onClick={onRetry} data-testid="global-retry">
          <Icon name="refresh" size={18} /> Retry
        </button>
      )}
    </div>
  );
}

export function LoadMore({ busy, onClick, error, children = 'Load more', testid = 'load-more' }: { busy: boolean; onClick: () => void; error?: boolean; children?: ComponentChildren; testid?: string }) {
  // Offline nothing more can load: it says so, and the button is back with the connection.
  if (!online.value)
    return (
      <div class="list-foot">
        <span class="loading-text">{OFFLINE.moreLater}</span>
      </div>
    );
  return (
    <div class="list-foot">
      <button class="btn" onClick={onClick} disabled={busy} aria-busy={busy} data-testid={testid}>
        {busy ? <span class="spinner" aria-hidden="true" /> : <Icon name={error ? 'refresh' : 'down'} size={18} />}
        {busy ? 'Loading…' : error ? 'Retry' : children}
      </button>
    </div>
  );
}

// ---- Feeds ----------------------------------------------------------------------------

export const MUSIC_ITEM_OPTS: FeedOptions<MusicItem> = { id: (i) => i.kind + '|' + i.url, isEnd: isEndOfList };
export const MUSIC_TRACK_OPTS: FeedOptions<Track> = { id: (t) => t.id, isEnd: isEndOfList };

/** Global search results for one filter (raw items; songs are mapped by the caller). */
export function searchLoader(query: string, filter: MusicFilter): FeedLoader<MusicItem, string> {
  return async (next) => {
    const p = next ? await music.more(next) : await music.search(query, filter);
    return { items: p.items, cursor: p.next ?? null };
  };
}

/** "More by" stops paging after this many matches, or MORE_BY_PAGES pages. */
const MORE_BY_TARGET = 20;
const MORE_BY_PAGES = 3;

type ByCursor = { next: string; channel: string };
/** `resolved: false`: no artist matched the name exactly, so the section is hidden. */
interface MoreByMeta {
  resolved: boolean;
}

/**
 * "More by <artist>": songs whose first credited artist is this artist's channel
 * (exact, so "Ivy Queen" never shows up for "Queen"), as Tracks. Each load pages on
 * until MORE_BY_TARGET matches or MORE_BY_PAGES pages.
 */
export function moreByLoader(artist: string): FeedLoader<Track, ByCursor, MoreByMeta> {
  return async (c) => {
    const channel = c?.channel ?? (await artistChannels.get(artist));
    if (!channel) return { items: [], cursor: null, meta: { resolved: false } };
    const found: MusicItem[] = [];
    let next: string | null = c?.next ?? null;
    for (let pages = 0; pages < MORE_BY_PAGES && found.length < MORE_BY_TARGET; pages++) {
      let p: MusicPage;
      try {
        p = !c && pages === 0 ? await music.search(artist, 'songs') : await music.more(next!);
      } catch (e) {
        if (pages === 0 && !(c && isEndOfList(e))) throw e;
        if (isEndOfList(e)) next = null;
        break; // keep what we have; a later "Load more" retries from `next`
      }
      found.push(...p.items.filter((i) => i.kind === 'song' && isByArtist(i, channel, artist)));
      next = p.next ?? null;
      if (!next) break;
    }
    return { items: musicTracks(found, artist), cursor: next ? { next, channel } : null, meta: { resolved: true } };
  };
}

// ---- The artist's own page -------------------------------------------------------------

/** Top songs page through the artist's songs playlist, then that playlist's own pages. */
export type TopCursor = { playlist: string } | { next: string };

export interface ArtistPageMeta {
  /** false: no artist matched the name exactly (nothing but the Jukebox is shown). */
  resolved: boolean;
  channelId?: string;
  releases: Record<ReleaseKind, Release[]>;
  more: { albums?: string; singles?: string };
  /** The artist's full song list (a playlist), read for Here search. */
  songsUrl?: string;
}

const NO_RELEASES = (): Record<ReleaseKind, Release[]> => ({ album: [], live: [], ep: [], single: [] });

/**
 * The artist page: Top songs as Tracks (exactly the artist's, from their own page) with
 * "Load more" through the songs playlist, and the releases by shelf in meta. Rejects
 * when the page can't be read, so the caller falls back to channel-filtered search.
 */
export function artistPageLoader(artist: string): FeedLoader<Track, TopCursor, ArtistPageMeta> {
  return async (c) => {
    if (c) {
      const p = 'playlist' in c ? await music.playlist(c.playlist) : await music.more(c.next);
      return { items: musicTracks(p.items, artist), cursor: p.next ? { next: p.next } : null };
    }
    const channel = await artistChannels.get(artist);
    if (!channel) return { items: [], cursor: null, meta: { resolved: false, releases: NO_RELEASES(), more: {} } };
    const page = await music.artistPage(channel);
    return {
      items: musicTracks(page.topSongs, artist),
      cursor: page.topSongsPlaylistUrl ? { playlist: page.topSongsPlaylistUrl } : null,
      meta: {
        resolved: true,
        channelId: channel,
        releases: groupReleases(page.releases),
        more: page.more ?? {},
        songsUrl: page.topSongsPlaylistUrl,
      },
    };
  };
}

/** Most songs of an artist's full list that Here search loads. */
export const ARTIST_SONGS_MAX = 300;

/**
 * The artist's full song list for Here search: the songs playlist from their page,
 * then its own pages. Kept in the feed cache with the artist page.
 */
export function artistSongsLoader(artist: string, url: string): FeedLoader<Track, string> {
  return async (next) => {
    const p = next ? await music.more(next) : await music.playlist(url);
    return { items: musicTracks(p.items, artist), cursor: p.next ?? null };
  };
}

/**
 * "See all": one shelf's releases from the full list behind its token. Tokens are
 * opaque and can be evicted native-side (UNAVAILABLE), so a load after one that failed or
 * came back empty (a Retry) reloads the artist page first for a fresh token, and asks for
 * the list again (not from the cache: the token may be the same); without one, the
 * shelf's releases from the page itself are shown. Once some have come, it reads the cache.
 */
export function releasesLoader(ref: { channelId: string; kind: ReleaseKind; token: string }, onFreshPage?: () => void): FeedLoader<Release, never> {
  // Kept outside the closure: the feed gets a new loader on every render.
  const k = `${ref.token}|${ref.kind}`;
  return async () => {
    const n = releaseLoads.get(k) ?? 0;
    releaseLoads.set(k, n + 1);
    if (releaseLoads.size > 50) releaseLoads.delete(releaseLoads.keys().next().value!);
    let items: Release[] | null = null;
    let token = ref.token;
    if (n > 0) {
      const page = await music.artistPage(ref.channelId, true);
      onFreshPage?.();
      const fresh = shelfToken(ref.kind, page.more);
      if (fresh) token = fresh;
      else items = groupReleases(page.releases)[ref.kind];
    }
    items ??= groupReleases(await music.artistReleases(token, n > 0))[ref.kind];
    // Some came: opened again later (its feed gone), it starts over from the cache. None (or an
    // error) keeps the count, so the Retry asks afresh.
    if (items.length) releaseLoads.delete(k);
    return { items, cursor: null };
  };
}
const releaseLoads = new Map<string, number>();

/** Albums by the artist's channel (first page only); empty when the artist isn't resolved. */
export function albumsLoader(artist: string): FeedLoader<MusicItem, never> {
  return async () => {
    const channel = await artistChannels.get(artist);
    if (!channel) return { items: [], cursor: null };
    const p = await music.search(artist, 'albums');
    const albums = p.items.filter((i) => (i.kind === 'album' || i.kind === 'playlist') && isByArtist(i, channel, artist));
    return { items: albums, cursor: null };
  };
}
