/** Global's feeds: an album's or playlist's tracks, Global search, an artist's page, songs, releases and albums, each a page at a time. */
import { groupReleases, shelfToken, isByArtist, isEndOfList, music, musicTracks, type MusicFilter, type MusicItem, type MusicPage, type Release, type ReleaseKind } from '../data/ytmusic';
import { artistChannels } from '../stores/artistChannels';
import type { Track } from '../data/model';
import { loadAll, type Feed, type FeedLoader, type FeedOptions } from '../stores/feed';
import { dismissToast, toast } from '../stores/toast';
import { BRIDGE_MAX_ITEMS } from '../player/native';
import type { AlbumRef } from './nav';

/** An album or playlist page's own name, artist and cover, once loaded (before: the AlbumRef's). */
interface AlbumMeta {
  title: string;
  subtitle: string;
  thumbnailUrl?: string;
}

/** The feed of an album's or playlist's tracks: its page reads it, and so does its menu held on a cover. */
export const albumFeedKey = (album: AlbumRef) => `album:${album.kind}:${album.url}`;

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
