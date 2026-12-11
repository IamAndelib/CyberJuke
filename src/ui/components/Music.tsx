/**
 * Pieces for Global (YouTube Music) content: square covers, the albums shelf, the
 * artist page's discography shelves and grid, album/playlist/artist result rows, an
 * album's tracks and its ⋯ menu (held on any cover), and the error box. Never names the provider.
 */
import { ArtFrame } from './Art';
import { RELEASE_LABEL, itemChannelId, musicErrorText, type MusicItem, type MusicErrorCode, type Release, type ReleaseKind } from '../../data/ytmusic';
import { artistChannels } from '../../stores/artistChannels';
import type { LoadError } from '../../core/errors';
import { online } from '../../core/network';
import { OFFLINE } from '../../core/offlineText';
import { plural } from '../../core/text';
import { feeds } from '../../stores/feed';
import { Icon } from '../icons';
import { OfflineState } from './OfflineGate';
import { listMenuFor, openAlbumPage, openArtistPage, openReleasesPage, type AlbumRef } from '../nav';
import { longPressTo } from './TrackRow';
import { afterPress } from '../press';
import { MUSIC_TRACK_OPTS, albumFeedKey, albumLoader, loadWhole } from '../musicFeeds';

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

/** What a release is called on its page and menu: its own label (Single, EP…), else Album or Playlist. */
export const releaseLabel = (r: AlbumRef): string => r.label ?? (r.kind === 'album' ? 'Album' : 'Playlist');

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
    label: releaseLabel(album),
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
export function AlbumShelf({ items, fallbackArtist }: { items: MusicItem[]; fallbackArtist?: string }) {
  return (
    <ul class="shelf" data-testid="album-shelf">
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
  return {
    url: r.url,
    title: r.title,
    subtitle: artist,
    thumbnailUrl: r.thumbnailUrl,
    kind: 'album',
    label: RELEASE_LABEL[kind],
    ...(r.year && { year: r.year }),
  };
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
export function CoverRow({ items }: { items: AlbumRef[] }) {
  return (
    <ul class="shelf shelf-sm" data-testid="here-releases">
      {items.map((r) => (
        <li key={r.url} class="shelf-item">
          <button
            class="shelf-btn release-btn"
            {...longPressTo(() => openAlbumMenu(r))}
            onClick={(e) => afterPress(e.currentTarget, () => openAlbumPage(r))}
            aria-label={`Open ${releaseLabel(r).toLowerCase()} ${r.title}`}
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

export function LoadMore({ busy, onClick, error, testid = 'load-more' }: { busy: boolean; onClick: () => void; error?: boolean; testid?: string }) {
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
        {busy ? 'Loading…' : error ? 'Retry' : 'Load more'}
      </button>
    </div>
  );
}
