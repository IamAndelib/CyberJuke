import { music } from '../../data/ytmusic';
import { openArtistPage, useSearchContext, type AlbumRef } from '../../ui/nav';
import { afterPress } from '../../ui/press';
import { PlayShuffle, Tracks } from '../../ui/components/TrackList';
import { SkeletonRows } from '../../ui/components/TrackRow';
import { Screen } from '../../ui/components/Screen';
import { OfflineGate } from '../../ui/components/OfflineGate';
import { loadThis } from '../../core/offlineText';
import { plural } from '../../core/text';
import { Cover, GlobalError, LoadMore, openAlbumMenu, releaseLabel } from '../../ui/components/Music';
import { MUSIC_TRACK_OPTS, albumFeedKey, albumLoader, loadWhole } from '../../ui/musicFeeds';
import { useFeed } from '../../ui/usePaged';
import { list } from '../../ui/playAll';
import { BackButton } from '../../ui/components/BackButton';
import { Icon } from '../../ui/icons';
import { sayRefreshFailed } from '../../ui/refresh';
import { signal } from '@preact/signals';
import { useEffect, useMemo } from 'preact/hooks';
import { fillFeed, isFilling } from '../../stores/feed';
import { BRIDGE_MAX_ITEMS } from '../../player/native';

/** Album or playlist from Global: cover, title, artist, Play/Shuffle and the track list; ⋯ adds it to the queue or a playlist. */
export function AlbumPage({ album }: { album: AlbumRef }) {
  // Its feed, its list (a played track's PlayContext key) and its scroll place share one key.
  const key = albumFeedKey(album);
  const { feed, snap } = useFeed(key, albumLoader(album), MUSIC_TRACK_OPTS);
  const meta = snap.meta ?? album;
  const kindWord = album.kind === 'album' ? 'album' : 'playlist';
  const kindLabel = releaseLabel(album);
  const tracks = snap.items;
  // Here searches all of it: the pages not loaded yet load once Search shows Here, and Search reads them as they come
  // (`rev`, bumped on every change of the list), as on an artist page.
  const rev = useMemo(() => signal(0), []);
  useEffect(() => feed.subscribe(() => rev.value++), [feed, rev]);
  useSearchContext({
    label: meta.title,
    key,
    tracks: () => (void rev.value, feed.snapshot.items),
    load: () => fillFeed(feed, BRIDGE_MAX_ITEMS),
    loading: () => (void rev.value, isFilling(feed.snapshot, BRIDGE_MAX_ITEMS)),
  });
  const ctx = list(meta.title, key);

  return (
    <Screen
      testid="screen-album"
      class="album-screen"
      title={meta.title}
      subtitle={kindLabel}
      scrollKey={key}
      left={
        <BackButton testid="album-back" />
      }
      onRefresh={async () => {
        music.forget(album.url);
        sayRefreshFailed(await feed.refresh());
      }}
      right={
        <button
          class="icon-btn"
          disabled={!tracks.length}
          onClick={() => openAlbumMenu(album)}
          aria-label={`More options for ${meta.title}`}
          aria-haspopup="dialog"
          data-testid="album-more"
        >
          <Icon name="more" />
        </button>
      }
    >
      <div class="album-head">
        <div class="dos album-cover">
          <div class="dos-frame">
            <Cover url={meta.thumbnailUrl} size="lg" />
          </div>
          <div class="dos-shadow" aria-hidden="true" />
        </div>
        <div class="album-info">
          <h2 class="album-title" data-testid="album-title">
            {meta.title}
          </h2>
          {meta.subtitle && album.kind === 'playlist' && <div class="album-artist dim">{meta.subtitle}</div>}
          {meta.subtitle && album.kind === 'album' && (
            <button class="np-link album-artist" onClick={(e) => afterPress(e.currentTarget, () => openArtistPage(meta.subtitle))} data-testid="album-artist">
              {meta.subtitle}
            </button>
          )}
          <div class="dim small">
            {kindLabel}
            {album.year && ` · ${album.year}`}
            {snap.status === 'ready' && ` · ${snap.hasMore ? `${tracks.length}+ tracks` : plural(tracks.length, 'track')}`}
          </div>
        </div>
      </div>
      <OfflineGate body={loadThis(kindWord)}>
        <PlayShuffle tracks={tracks} ctx={ctx} testid="album" whole={snap.hasMore ? () => loadWhole(feed) : undefined} />
        {snap.status === 'loading' ? (
          <SkeletonRows n={6} />
        ) : snap.status === 'error' && snap.error ? (
          <GlobalError error={snap.error} onRetry={() => feed.retry()} unavailable={`Couldn't load this ${kindWord}.`} offlineBody={loadThis(kindWord)} />
        ) : (
          <>
            <Tracks tracks={tracks} ctx={ctx} />
            {snap.hasMore ? (
              <LoadMore busy={snap.loadingMore} error={!!snap.error} onClick={() => feed.loadMore()} />
            ) : (
              tracks.length > 0 && <div class="list-foot end">— end of tape —</div>
            )}
          </>
        )}
      </OfflineGate>
    </Screen>
  );
}
