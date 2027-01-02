import { effect, useComputed } from '@preact/signals';
import { memo } from 'preact/compat';
import { useEffect, useRef } from 'preact/hooks';
import { playerShown } from '../ui/playerShown';
import { BlockToasts } from '../ui/components/BlockToasts';
import { OFFLINE_REASON_ID, OfflineLine } from '../ui/components/OfflineLine';
import { Icon, type IconName } from '../ui/icons';
import {
  PageKey,
  goBack,
  isOpeningDoubleTap,
  nowPlayingDragged,
  nowPlayingOpen,
  pageKey,
  popToRoot,
  selectTab,
  stacks,
  tab,
  topEntry,
  type Page,
  type StackEntry,
  type Tab,
} from '../ui/nav';
import { MiniPlayer, NowPlaying } from '../features/now-playing/PlayerUI';
import { ArtistChooser, TrackMenu } from '../features/now-playing/TrackMenu';
import { SleepSheet } from '../features/now-playing/SleepTimer';
import { Toasts } from '../ui/components/Toasts';
import { holdInert, releaseInert } from '../ui/inert';
import { ConfirmSheet } from '../ui/components/ConfirmSheet';
import { screenToTop } from '../ui/components/Screen';
import { SearchFab } from '../features/search/SearchFab';
import { scrollToTop } from '../ui/scrollToTop';
import { reducedMotion } from '../core/motion';
import { AlbumPage } from '../features/artists/Album';
import { ArtistPage } from '../features/artists/Artist';
import { ArtistGrid } from '../features/artists/Artists';
import { GenreDetail, GenreGrid } from '../features/genres/Genres';
import { HomeTab } from '../features/home/Home';
import { Radio } from '../features/radio/Radio';
import { Library, LikedPage, RecentPage } from '../features/library/Library';
import { LocalAlbumPage, LocalArtistAlbumsPage, LocalArtistPage, LocalPage } from '../features/library/Local';
import { PlaylistMenu, PlaylistPage } from '../features/library/Playlist';
import { NameSheet } from '../ui/components/NameSheet';
import { AddToPlaylistSheet } from '../ui/components/AddToPlaylistSheet';
import { ListMenu } from '../ui/components/ListMenu';
import { ReleasesPage } from '../features/artists/Releases';
import { Search } from '../features/search/Search';
import { Settings } from '../features/settings/Settings';

const TAB_ITEMS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'genres', label: 'Genres', icon: 'genres' },
  { id: 'artists', label: 'Artists', icon: 'artists' },
  { id: 'library', label: 'Library', icon: 'library' },
  { id: 'radio', label: 'Radio', icon: 'radio' },
];

/** P5: a second tap on the active tab within this long pops to its root. */
const RETAP_MS = 700;
/** Scrolled further than this, a re-tap scrolls up first (less: it is at the top). */
const AT_TOP_PX = 2;

/** The scroller of the page showing on a tab. */
function topScroller(t: Tab): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-pane="${t}"] > .page.top .screen`);
}

/** No re-tap yet: the first is never a second tap, however soon after the start. */
let lastRetap = -Infinity;

/**
 * P5: tapping the tab you're on scrolls its page to the top; a second tap (or a tap
 * when it's at the top already) goes back to the tab's root.
 */
function retapTab(t: Tab): void {
  const now = performance.now();
  const quick = now - lastRetap < RETAP_MS;
  lastRetap = now;
  const el = topScroller(t);
  if (el && el.scrollTop > AT_TOP_PX && !quick) {
    toTopOf(el);
    return;
  }
  if (stacks.value[t].length) popToRoot(t);
  else if (el && el.scrollTop > AT_TOP_PX) toTopOf(el);
}

/** The screen's own back-to-top: the click guard knows it runs (M6), and a touch stops it. */
function toTopOf(el: HTMLElement): void {
  if (!screenToTop(el)) scrollToTop(el, { reduced: reducedMotion() });
}

function TabBar() {
  const cur = tab.value;
  return (
    <nav class="tabbar" aria-label="Main">
      {TAB_ITEMS.map((t) => (
        <button
          key={t.id}
          class={'tab' + (cur === t.id ? ' on' : '')}
          aria-current={cur === t.id ? 'page' : undefined}
          onClick={() => {
            if (cur === t.id) retapTab(t.id);
            // A tab-bar tap also forgets where Back would return after a jump.
            selectTab(t.id);
          }}
          data-testid={`tab-${t.id}`}
        >
          <Icon name={t.icon} size={24} />
          <span class="tab-label">{t.label}</span>
        </button>
      ))}
    </nav>
  );
}

function TabRoot({ t }: { t: Tab }) {
  switch (t) {
    case 'home':
      return <HomeTab />;
    case 'radio':
      return <Radio />;
    case 'genres':
      return <GenreGrid />;
    case 'artists':
      return <ArtistGrid />;
    case 'library':
      return <Library />;
    case 'settings':
      return <Settings />;
  }
}

function PageView({ page }: { page: Page }) {
  switch (page.kind) {
    case 'genre':
      return <GenreDetail genre={page.name} />;
    case 'artist':
      return <ArtistPage name={page.name} />;
    case 'album':
      return <AlbumPage album={page.album} />;
    case 'releases':
      return <ReleasesPage key={page.release.token + '|' + page.release.kind} release={page.release} />;
    case 'search':
      return <Search />;
    case 'liked':
      return <LikedPage />;
    case 'recent':
      return <RecentPage />;
    case 'local':
      return <LocalPage />;
    case 'localAlbum':
      return <LocalAlbumPage albumKey={page.key} />;
    case 'localArtist':
      return <LocalArtistPage artistKey={page.key} />;
    case 'localAlbums':
      return <LocalArtistAlbumsPage artistKey={page.key} />;
    case 'userPlaylist':
      return <PlaylistPage id={page.id} />;
  }
}

/** A page's content; never re-rendered by its frame (only by its own signals and state). */
const PageContent = memo(function PageContent({ t, entry }: { t: Tab; entry: StackEntry | null }) {
  return entry ? <PageView page={entry.page} /> : <TabRoot t={t} />;
});

/**
 * One page of a tab: the root or a pushed page. Only the top page shows (SM7): a page that
 * gets covered stays mounted (scroll, artwork, loaded lists), hidden with content-visibility
 * and inert in the same render as the page that covers it, so no frame shows both. Uncovered
 * again, it shows in the render that takes the page over it away.
 */
const PageFrame = memo(function PageFrame({ t, entry, top }: { t: Tab; entry: StackEntry | null; top: boolean }) {
  const k = pageKey(t, entry);
  return (
    <div
      class={'page' + (top ? ' top' : ' covered')}
      inert={top ? undefined : true}
      aria-hidden={top ? undefined : true}
      onClickCapture={(e) => {
        // M9: the second tap of a double tap on a tile doesn't land on the new page.
        if (entry && isOpeningDoubleTap(entry, e)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <PageKey.Provider value={k}>
        <PageContent t={t} entry={entry} />
      </PageKey.Provider>
    </div>
  );
});

/** One tab: its root and its pages. Kept mounted once visited (SM7), hidden when not showing. */
const TabPane = memo(function TabPane({ t, active }: { t: Tab; active: boolean }) {
  // Only this tab's stack: a push on another tab doesn't re-render this one.
  const entries = useComputed(() => stacks.value[t]).value;
  return (
    <div class={'tab-pane' + (active ? ' on' : '')} data-pane={t} inert={active ? undefined : true} aria-hidden={active ? undefined : true}>
      <PageFrame key="root" t={t} entry={null} top={!entries.length} />
      {entries.map((e, i) => (
        <PageFrame key={e.id} t={t} entry={e} top={i === entries.length - 1} />
      ))}
    </div>
  );
});

/** Now Playing's hold on the app's `inert` (ui/inert.ts). */
const NOW_PLAYING = {};
/** Longest Now Playing's opening transition takes, if no transitionend comes (now-playing.css). */
const NP_OPEN_MAX_MS = 450;

/**
 * SM5: the app behind Now Playing becomes inert once the sheet has finished opening, and
 * stops being inert two frames after it starts closing. Either change is a style pass over
 * the whole app: in the sheet's first frame it would hold the start of the slide (a visible
 * hitch); two frames on, the slide is already running on its own layer.
 * It isn't drawn either, from then until the sheet moves again: a long list left open there made every
 * sheet and the keyboard over Now Playing stutter (half a second for 2,000 songs).
 */
function useInertUnderNowPlaying(app: { current: HTMLElement | null }): void {
  useEffect(() => {
    let cancel: (() => void) | null = null;
    const dispose = effect(() => {
      const open = nowPlayingOpen.value;
      const dragged = nowPlayingDragged.value;
      cancel?.();
      cancel = null;
      const el = app.current;
      if (!el) return;
      if (!open || dragged) el.style.contentVisibility = '';
      if (!open) {
        if (reducedMotion()) {
          releaseInert(el, NOW_PLAYING);
          return;
        }
        let f2 = 0;
        const f1 = requestAnimationFrame(() => {
          f2 = requestAnimationFrame(() => {
            cancel = null;
            if (!nowPlayingOpen.peek()) releaseInert(el, NOW_PLAYING);
          });
        });
        cancel = () => {
          cancelAnimationFrame(f1);
          cancelAnimationFrame(f2);
          // Opened again before then: it never stopped being inert, and needn't.
        };
        return;
      }
      if (dragged) return;
      const np = document.querySelector<HTMLElement>('.np');
      let timer = 0;
      let frame = 0;
      const settle = () => {
        cancel?.();
        cancel = null;
        if (!nowPlayingOpen.peek()) return;
        holdInert(el, NOW_PLAYING);
        el.style.contentVisibility = 'hidden';
      };
      const onEnd = (e: TransitionEvent) => {
        if (e.target === np) settle();
      };
      np?.addEventListener('transitionend', onEnd);
      if (reducedMotion()) frame = requestAnimationFrame(settle);
      else timer = window.setTimeout(settle, NP_OPEN_MAX_MS);
      cancel = () => {
        np?.removeEventListener('transitionend', onEnd);
        clearTimeout(timer);
        cancelAnimationFrame(frame);
      };
    });
    return () => {
      cancel?.();
      dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `app` is a stable ref object.
  }, []);
}

export function App() {
  const cur = tab.value;
  // Only whether the mini player shows: playback itself never re-renders the app.
  const hasPlayer = playerShown.value;
  const topKind = useComputed(() => topEntry.value?.page.kind ?? null).value;
  // The search button shows over every page but Search and Settings.
  const showFab = cur !== 'settings' && topKind !== 'search';
  const visited = useRef(new Set<Tab>());
  visited.current.add(cur);
  const app = useRef<HTMLDivElement>(null);
  useInertUnderNowPlaying(app);

  // Escape closes overlays on the web (Android back is wired in main.tsx).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') goBack(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div ref={app} class={'app' + (hasPlayer ? ' has-player' : '') + (showFab ? ' has-fab' : '')}>
      <OfflineLine class="offline-banner" testid="offline-banner" announceBack id={OFFLINE_REASON_ID} />
      <main class="main">
        {TAB_ITEMS.filter((t) => visited.current.has(t.id)).map((t) => (
          <TabPane key={t.id} t={t.id} active={t.id === cur} />
        ))}
        {/* Settings has no tab button, and is mounted only while it shows (fresh each time). */}
        {cur === 'settings' && <TabPane key="settings" t="settings" active />}
        {showFab && <SearchFab />}
      </main>
      <MiniPlayer />
      <TabBar />
    </div>
  );
}

export function Overlays() {
  return (
    <>
      <NowPlaying />
      <BlockToasts />
      <TrackMenu />
      <SleepSheet />
      <ArtistChooser />
      <PlaylistMenu />
      <ListMenu />
      <AddToPlaylistSheet />
      <NameSheet />
      <ConfirmSheet />
      <Toasts />
    </>
  );
}
