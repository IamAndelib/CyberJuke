// Styles, in cascade order: tokens and themes, base, the shell, shared components, then
// each feature's own. Later files may build on earlier ones, never the other way round.
import '../styles/fonts.css';
import '../styles/tokens.css';
import '../styles/themes.css';
import '../styles/base.css';
import './shell.css';
import '../ui/ui.css';
import '../features/home/home.css';
import '../features/radio/radio.css';
import '../features/genres/genres.css';
import '../features/artists/artists.css';
import '../features/search/search.css';
import '../features/library/library.css';
import '../features/settings/settings.css';
import '../features/now-playing/now-playing.css';
// Buttons in the app's chrome act on a tap even while a list is still gliding.
import '../ui/tapThrough';
import { installPress } from '../ui/press';
import { render } from 'preact';
import { computed, effect } from '@preact/signals';
import { Capacitor } from '@capacitor/core';
import { installRenderCounter } from '../core/renderCount';
import { describeError } from '../core/errors';
import { onUnsaved } from '../core/storage';
import { toastLater } from '../stores/toast';
import { logError } from '../core/log';
import { TEST_HOOKS } from '../core/testHooks';
import { mark } from '../core/marks';
import { STATIONS } from '../player/radio';
import { loadLists, loadSettings, settings } from '../stores/library';
import { onReconnect, online, watchNetwork } from '../core/network';
import { catalog, dropPublicCatalog } from '../stores/catalog';
import { startFreshness } from '../stores/newTracks';
import { startAccount } from '../stores/account';
import { auth } from '../data/auth';
import { openLibrary, openNowPlayingWhen, openSignIn } from '../ui/nav';
import { retryWatchedFeeds } from '../stores/feed';
import { JukePlayer } from '../player/native';
import { hasCurrent, setOpenLibrary, startPlayerPrefs, startQueuePurge } from '../player';
import { startLocal } from '../stores/local';
import { loadPlaylists } from '../stores/playlists';
import { loadAlbumRefs } from '../ui/albumRefs';
import { recordHeard } from '../player/heard';
import { startListeningCache } from '../player/listeningCache';
import { startUpdates } from '../stores/updates';
import { playFrom, radio, tuneStation } from '../ui/playAll';
import { startBlockEvents } from '../player/blockEvents';
import { source } from '../data';
import { App, Overlays } from './App';
import { BootError } from './BootError';
import { wireBack } from './back';
import { firstScreenShown, keepAppIcon, keepTheme, styleSystemBars } from './windowChrome';
import { Home } from '../features/home/Home';
import { Library } from '../features/library/Library';
import { Screen } from '../ui/components/Screen';
import { whenIdle } from '../core/idle';
import { TrackRow } from '../ui/components/TrackRow';
import { artGen } from '../ui/components/Art';
import { MiniPlayer, NowPlaying, SignalSource } from '../features/now-playing/PlayerUI';
import { UpNext, UpRow } from '../features/now-playing/UpNext';
import { ArtistGrid, ArtistTile, ArtistTiles } from '../features/artists/Artists';
import { ArtistPage } from '../features/artists/Artist';
import { GenreDetail, GenreGrid, GenreTile, GenreTiles } from '../features/genres/Genres';

const native = Capacitor.isNativePlatform();

/** Nothing fails silently: anything not handled where it happened is logged here. */
function catchStrays(): void {
  window.addEventListener('unhandledrejection', (e) => {
    logError('unhandled rejection', e.reason);
  });
  window.addEventListener('error', (e) => {
    logError('uncaught error', e.error ?? e.message);
  });
}

function applyTheme(): void {
  // Only the look: another setting changing mustn't restyle the page or call the status bar. Its id is the theme's, with "soft" after it
  // under Soft colours; the window, the splash, the widget and the icon go by it.
  const look = computed(() => settings.value.theme + (settings.value.softColours ? 'soft' : ''));
  effect(() => {
    const id = look.value;
    const { theme, softColours } = settings.peek();
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.toggleAttribute('data-soft', softColours);
    const cs = getComputedStyle(root);
    const bg = cs.getPropertyValue('--color-bg').trim();
    const dark = cs.getPropertyValue('--scheme').trim() !== 'light';
    root.style.colorScheme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
    styleSystemBars(dark);
    keepTheme(id, bg);
  });
  // The icon: its own effect, so turning Match app icon to theme on or off doesn't restyle the page.
  const icon = computed(() => (settings.value.matchIcon ? look.value : 'dark'));
  effect(() => keepAppIcon(icon.value));
}

/** A tap on the media notification opens Now Playing. */
function wireNotificationTap(): void {
  if (!native) return;
  JukePlayer.addListener('openNowPlaying', () => openNowPlayingWhen(hasCurrent)).catch((e) => logError('openNowPlaying', e));
}

/**
 * CI hook: start playing the newest track (signed out, a station) on launch. Native honours the launch extra
 * only on debuggable builds; the browser's ?autoplay=latest exists in dev/test builds only.
 */
async function maybeAutoplay(): Promise<void> {
  let want: string | undefined;
  if (native) {
    want = (await JukePlayer.getLaunchOptions().catch(() => ({}) as { autoplay?: 'latest' })).autoplay;
  } else if (TEST_HOOKS) {
    want = new URLSearchParams(location.search).get('autoplay') ?? undefined;
  }
  if (want !== 'latest') return;
  // Signed out (the emulator test is): a station's song, from YouTube as the Jukebox's are.
  if (!auth.signedIn()) return tuneStation(STATIONS[0]);
  const page = await source.latest();
  if (page.tracks.length) await playFrom(page.tracks, 0, radio('Home · Latest'));
}

/** Longest that background work waits for Home's first page (a slow or hung request). */
const FIRST_PAGE_WAIT_MS = 5000;

/**
 * Run `fn` once Home's first page has settled (answered or failed), or after
 * FIRST_PAGE_WAIT_MS, whichever comes first: the catalog's download and the update
 * check don't compete with the request the first screen waits for.
 */
function afterFirstPage(first: Promise<unknown>, fn: () => void): void {
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    fn();
  };
  const timer = setTimeout(go, FIRST_PAGE_WAIT_MS);
  first.then(go, go);
}

/**
 * Show the saved catalog (genre chips, Top picks, the Shuffle pool) once the first
 * screen has painted: a file read, no request. Its network refresh waits for Home's
 * first page (`firstPage`, see afterFirstPage), then follows the app back to the
 * foreground or back online. The store's own rules decide whether that means a request
 * (at most hourly) or nothing.
 */
function startCatalog(firstPage: Promise<unknown>): void {
  whenIdle(() => void catalog.restoreSaved().then(dropPublicCatalog), 1500, 300);
  afterFirstPage(firstPage, () => {
    const kick = () => void catalog.refresh({ auto: true });
    whenIdle(kick, 1500, 300);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') kick();
    });
    onReconnect(kick);
  });
}

async function boot(): Promise<void> {
  mark('boot');
  // e2e: the boot-failure screen.
  if (TEST_HOOKS && localStorage.getItem('__cyberjukeFailBoot')) throw new Error('Simulated boot failure');
  installPress();
  installRenderCounter({
    App,
    Overlays,
    Home,
    Library,
    Screen,
    TrackRow,
    MiniPlayer,
    NowPlaying,
    SignalSource,
    UpNext,
    UpRow,
    ArtistGrid,
    ArtistTiles,
    ArtistTile,
    ArtistPage,
    GenreGrid,
    GenreTiles,
    GenreTile,
    GenreDetail,
  });
  // Read before the first render: the settings and favourites (small keys) and a saved
  // Cyberspace login. Liked and history, files that can be large, are read alongside
  // and may arrive just after it.
  onUnsaved(() => toastLater("Couldn't save: is your phone full? The app will try again."));
  const settingsRead = loadSettings().catch((e) => logError('loadSettings', e));
  const restored = auth.restore();
  const listsRead = loadLists(restored).catch((e) => logError('loadLists', e));
  void loadPlaylists().catch((e) => logError('loadPlaylists', e));
  void loadAlbumRefs().catch((e) => logError('loadAlbumRefs', e));
  await restored;
  // The listening cache hears Liked and its size once they're read (not an empty list or the
  // default size first).
  void Promise.all([settingsRead, listsRead]).then(startListeningCache);
  if (native) void listsRead.then(() => recordHeard()).catch((e) => logError('recordHeard', e));
  setOpenLibrary(openLibrary);
  // Sign-ins and sign-outs are followed from here on (restore() may already be refreshing the login).
  startAccount(openSignIn);
  // Home's first page is asked for now, not after the first render, and Home's list gets this same request when it mounts (the source shares
  // a load in progress). Always from the network: nothing of Latest is kept on disk.
  const firstPage = auth.signedIn() ? source.latest(null) : Promise.resolve();
  firstPage.catch(() => {
    /* Home's list shows the failure */
  });
  await settingsRead;
  mark('storage');
  startQueuePurge();
  startPlayerPrefs();
  applyTheme();
  watchNetwork();
  // Back online (or told again that we are), and back in the foreground: lists on screen
  // that failed to load try again, and so does art that failed.
  onReconnect(() => {
    retryWatchedFeeds();
    artGen.value++;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    retryWatchedFeeds();
    // Still offline, the art would only fail again.
    if (online.peek()) artGen.value++;
  });
  wireBack();
  wireNotificationTap();
  startBlockEvents();
  const root = document.getElementById('app')!;
  render(
    <>
      <App />
      <Overlays />
    </>,
    root,
  );
  mark('render');
  firstScreenShown();
  startCatalog(firstPage);
  afterFirstPage(
    firstPage,
    () => void startUpdates(native ? { appInfo: () => JukePlayer.getAppInfo(), latestTag: async () => (await JukePlayer.latestRelease()).tag } : undefined),
  );
  startFreshness();
  startLocal();
  maybeAutoplay().catch((e) => logError('autoplay', e));
}

catchStrays();
boot().catch((e) => {
  logError('boot', e);
  const root = document.getElementById('app');
  if (root) render(<BootError detail={describeError(e)} onRetry={() => location.reload()} />, root);
  firstScreenShown();
});
