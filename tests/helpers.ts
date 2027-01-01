/** Shared steps and waits for the e2e specs. Waits are on a condition; the few timed ones say what they wait out (pastOpenGuard, gesture pacing). */
import { expect, type Locator, type Page } from '@playwright/test';
import { FAKE_TRACK_MS, setImagesOffline } from './fixtures/youtube';
import { LOCAL_FILE_PREFIX } from '../src/core/storage';
import { OPEN_GUARD_MS } from '../src/ui/nav';
import { HOLD_MS } from '../src/ui/rowDrag';

export { FAKE_TRACK_MS };

/**
 * The screen showing has its rows. Visited tabs and covered pages stay mounted (hidden),
 * so only what's visible counts.
 */
export async function waitForTracks(page: Page): Promise<void> {
  await expect(page.locator('[data-testid="track-row"]:visible').first()).toBeVisible();
  await expect(page.locator('[data-testid="skeleton"]:visible')).toHaveCount(0);
}

type Sized = { limit?: number } | null | undefined;
// data/cyberspace.ts's PAGE_SIZE, CATALOG_PAGE_SIZE and FRESHNESS_LIMIT. Not imported: that module reads
// import.meta.env through its imports, which Playwright's Node doesn't have.
const PAGE_SIZE = 24;
const CATALOG_PAGE_SIZE = 50;
const FRESHNESS_LIMIT = 25;
/**
 * A Latest page (PAGE_SIZE rows), not a catalog page (CATALOG_PAGE_SIZE) or the freshness
 * check (FRESHNESS_LIMIT): the size tells them apart.
 */
export const isFeedQuery = (q: Sized): boolean => q?.limit === PAGE_SIZE;
/** Where the catalog's times are kept (stores/catalog.ts): `fullAt` is set once all of it has been read. */
export const CATALOG_META = 'CapacitorStorage.catalog.v1.members.meta';
/** A catalog page, as the idle load asks for. */
export const isCatalogQuery = (q: Sized): boolean => q?.limit === CATALOG_PAGE_SIZE;
/** The freshness check's query (the newest tracks, to see if there are new ones). */
export const isFreshnessQuery = (q: Sized): boolean => q?.limit === FRESHNESS_LIMIT;

/** The key a local file has in the browser build's localStorage (the app files' stand-in), e.g. `data/cyberjuke/liked.json`. */
export const fileKey = (path: string): string => `${LOCAL_FILE_PREFIX}${path}`;

/** An answer to the freshness check: `n` posts newer than any other, `nsfw` of them NSFW. */
export const newerPosts = (n: number, nsfw = 0) => ({
  data: Array.from({ length: n }, (_, i) => ({
    postId: `new${i}`,
    createdAt: new Date(Date.now() + 3600_000 - i * 1000).toISOString(),
    isNSFW: i >= n - nsfw,
    attachments: [{ type: 'audio', origin: 'youtube', src: `https://youtu.be/new${String(i).padStart(8, '0')}` }],
  })),
  cursor: null,
});

/**
 * Up next's rows of what is next, in play order, of one heading's run if given ('list', 'queued', 'autoplay'): Queued
 * by you (on top, as Spotify's), then the rows after the playing one. The other rows are the tracks that played.
 */
export const nextRows = (page: Page, section?: 'list' | 'queued' | 'autoplay') => {
  const queued = '[data-testid="upnext-row"][data-section="queued"]';
  const after = `[data-testid="upnext-playing"] ~ [data-testid="upnext-row"]${section ? `[data-section="${section}"]` : ''}`;
  return page.locator(section === 'queued' ? queued : section ? after : `${queued}, ${after}`);
};

/** The queue as the app exposes it to the tests (src/player/index.ts): the next tracks by kind, and the whole queue's ids. */
export const queueState = (page: Page) => page.evaluate(() => window.__cyberjukeQueue());

/** Preact renders counted per component since the page loaded or the last `resetRenders` (src/core/renderCount.ts). */
export const renders = (page: Page) => page.evaluate(() => ({ ...window.__cyberjukeRenders.counts }));
export const resetRenders = (page: Page) => page.evaluate(() => window.__cyberjukeRenders.reset());

/**
 * Next until nothing of the list is left ahead in Up next: its last song plays. (A tap on a row
 * further down plays it but keeps what it jumps over, so it doesn't get there.)
 */
export async function toListEnd(page: Page): Promise<void> {
  // By the queue, not the rows Up next has rendered so far; each Next moves to another entry (its place and track).
  const now = async () => {
    const q = await queueState(page);
    return { left: q.list.length, at: `${q.index}:${q.current?.id}` };
  };
  for (let q = await now(); q.left > 0; q = await now()) {
    await page.getByTestId('np-next').click();
    await expect.poll(async () => (await now()).at).not.toBe(q.at);
  }
}

/** Load the app and wait for Home's first page. */
export async function start(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await waitForTracks(page);
}

export async function openSearch(page: Page): Promise<void> {
  await page.getByTestId('search-fab').click();
  await expect(page.getByTestId('search')).toBeVisible();
  await expect(page.getByTestId('search-input')).toBeFocused();
}

/**
 * Settings: the button at the top right of Home (Settings is a page over Home, not a tab).
 * From another tab, Home first (where Settings may still be open); showing already, nothing.
 */
export async function openSettings(page: Page): Promise<void> {
  const settings = page.getByTestId('screen-settings');
  if (await settings.isVisible()) return;
  const home = page.getByTestId('tab-home');
  if ((await home.getAttribute('aria-current')) !== 'page') await home.click();
  await page.getByTestId('open-settings').click();
  await expect(settings).toBeVisible();
}

/** How many lines an element's text takes (its text's line boxes): 1 when it doesn't wrap. */
export const lineCount = (l: Locator) =>
  l.evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
  });

/** Two animation frames: layout, observers and rAF work from the last change have run. */
export async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
}

export const scrollTopOf = (page: Page, testid: string) => page.getByTestId(testid).evaluate((el) => el.scrollTop);

/** Scroll a screen and wait until the position holds for a frame (content may grow meanwhile). */
export async function scrollTo(page: Page, testid: string, y: number): Promise<void> {
  const el = page.getByTestId(testid);
  await el.evaluate((e, v) => e.scrollTo(0, v), y);
  await expect
    .poll(async () => {
      const a = await el.evaluate((e) => e.scrollTop);
      await nextFrame(page);
      return a === (await el.evaluate((e) => e.scrollTop));
    })
    .toBe(true);
}

/** Every visible toast has gone. */
export async function toastsGone(page: Page): Promise<void> {
  await expect(page.getByTestId('toast')).toHaveCount(0, { timeout: 10_000 });
}

/**
 * A tap where something was just opened, this soon after, is the double tap's second half and is
 * ignored (nav.ts OPEN_GUARD_MS): wait it out, so the test's next tap is a new one.
 */
export const pastOpenGuard = (page: Page) => page.waitForTimeout(OPEN_GUARD_MS + 50);

/** Play the i-th row and open Now Playing, waiting for the sheet to finish sliding in. */
export async function playAndOpen(page: Page, i = 0): Promise<void> {
  await page.getByTestId('track-play').nth(i).click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await openNowPlaying(page);
}

export async function openNowPlaying(page: Page): Promise<void> {
  await page.getByTestId('mini-open').click();
  const np = page.getByTestId('now-playing');
  await expect(np).toHaveClass(/open/);
  await expect.poll(() => np.evaluate((el) => getComputedStyle(el).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
}

/** Calls the fake JukeMusic plugin received (and shares), of one method if `name` is given. */
export const musicCalls = (page: Page, name?: string) => page.evaluate((n) => window.__cyberjukeMusicCalls.filter((c) => !n || c[0] === n), name);
/** Calls the web player made that the native plugin would receive, of one method if `name` is given. */
export const playerCalls = (page: Page, name?: string) => page.evaluate((n) => (window.__cyberjukePlayerCalls ?? []).filter((c) => !n || c[0] === n), name);

/** What the page told the Android window (windowChrome.ts), of one kind: 'bars', 'theme' (`id background`), 'icon' (the theme whose app icon is wanted) or 'firstScreen'. */
export const windowChrome = (page: Page, kind: 'bars' | 'theme' | 'icon' | 'firstScreen') =>
  page.evaluate((k) => window.__cyberjukeWindowChrome.filter(([c]) => c === k).map(([, v]) => v), kind);
/** Android back, as native sends it to the page while its back callback is on (app/back.ts). */
export const androidBack = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event('backbutton')));
/** What the page told native about back (true: it has something to close) and each move to the background, in order. */
export const backCalls = (page: Page) => page.evaluate(() => window.__cyberjukeBack.slice());

/** How much of the current track native reports loaded ahead, in ms (0: the track the app reopens on). */
export const bufferedAhead = (page: Page, ms: number) => page.evaluate((v) => window.__cyberjukeBufferedAhead(v), ms);

/** A track as `__cyberjukeQueue` reports it. */
export interface QueueTrack {
  id: string;
  title: string;
  artist: string;
  genre: string;
  by: string;
  source: string;
  nsfw: boolean;
}
export interface QueueState {
  context: { label: string; mode: 'radio' | 'song' | 'list' } | null;
  current: QueueTrack | null;
  index: number;
  seed: QueueTrack | null;
  queued: QueueTrack[];
  list: QueueTrack[];
  autoplay: QueueTrack[];
  /** The whole queue's ids, in play order. */
  queue: string[];
}
export interface BlockHook {
  blocked(e: { until: number; reason: string }): void;
  unblocked(): void;
  extractorBroken(e: { message: string }): void;
}
type ShowToast = (text: string, ms?: number, action?: { label: string; run: () => void }) => number;

declare global {
  interface Window {
    /** The app's test hooks (core/testHooks.ts exposeForTests), as the specs read them. */
    __cyberjukeQueue: () => QueueState;
    __cyberjukeRenders: { counts: Record<string, number>; reset(): void };
    __cyberjukeBlock: BlockHook;
    __cyberjukeToast: ShowToast;
    __cyberjukeFreshness: { check(): Promise<void>; refreshLatest(): Promise<void> };
    __cyberjukeCache: { saved(ids: string[]): void };
    __cyberjukeHaptics?: string[];
    __cyberjukeWindowChrome: [string, string][];
    __cyberjukeBack: (boolean | 'background')[];
    __cyberjukeGestureExclusion: unknown[];
    __cyberjukeBufferedAhead(ms: number): void;
    __cyberjukeLyricsMode: string;
    /** The fake JukeMusic plugin's calls, and a hook that lets held artist song pages answer (fixtures/music.ts). */
    __cyberjukeMusicCalls: unknown[][];
    __cyberjukeReleaseSongPages(): void;
    /** The fake JukeLocal plugin's record (fixtures/local.ts). */
    __localFake: { added: string[]; removed: string[]; disabled: number };
    /** toastsSeen, and the fake YouTube player's seek count. */
    __toastsSeen?: string[];
    __ytSeeks?: number;
    /** recordOpens: the URLs window.open was asked for. */
    __opened?: string[];
    /** The fixture's hook: fake the page's visibility (setVisibility). */
    __cyberjukeVisibility: (state: 'hidden' | 'visible') => void;
    /** The fake YouTube player's hook (fakeYt). */
    __cyberjukeYt: { stall(): void; resume(): void; end(): void; error(code: number): void };
    /** The web player's test hooks (trackError, waitingForNetwork). */
    __cyberjukeTrackError: (e: { skipped?: boolean; kind?: string; resumes?: boolean }) => void;
    __cyberjukeWaitingForNetwork: (on: boolean) => void;
  }
}

/** Record window.open instead of opening anything (read them with [opened]). */
export async function recordOpens(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const urls: string[] = (window.__opened = []);
    window.open = ((url: string) => {
      urls.push(String(url));
      return null;
    }) as typeof window.open;
  });
}
export const opened = (page: Page) => page.evaluate(() => window.__opened ?? []);

/** Says which liked songs native has saved whole (the browser build's stand-in, `__cyberjukeCache`). */
export async function saved(page: Page, audioIds: string[]): Promise<void> {
  await page.evaluate((ids) => window.__cyberjukeCache.saved(ids), audioIds);
}

/** The device loses (or gets back) its connection: the browser's, the stub backend's and the image hosts'. */
export async function setOffline(page: Page, backend: { offline: boolean }, off: boolean): Promise<void> {
  backend.offline = off;
  setImagesOffline(page, off);
  await page.context().setOffline(off);
}

/** The app goes to the background or comes back: `document.visibilityState` and its event (the fixture's hook). */
export const setVisibility = (page: Page, state: 'hidden' | 'visible') => page.evaluate((s) => window.__cyberjukeVisibility(s), state);

/**
 * Fake the page's clock (before the app loads): its timers, Date and performance. Time
 * still passes at its usual pace, and `runFor` runs a long stretch of it in an instant: the
 * fake player ends its tracks, the app's timers fire, in order. A request in flight when
 * `runFor` starts hits its timeout like any other timer, so let requests settle first.
 */
export const clockStart = (page: Page) => page.clock.install();

/** Run `ms` of the faked clock (clockStart), firing everything due in it. */
export const runFor = (page: Page, ms: number) => page.clock.runFor(ms);

/**
 * Hours of listening on the faked clock, a track at a time: each jump lands at the end of the
 * track playing (`fastForward`: what was due in between fires once, as after the phone's
 * sleep), then the next one starts; exactly `ceil(ms / (FAKE_TRACK_MS + 200))` tracks end. The
 * clock is paused meanwhile, so the stretch is as long as asked whatever the test's own pace.
 * `runFor` would fire the player's position poll once a second of the night (minutes of test
 * time); the music, the history and the app's hourly habits come out the same.
 */
export async function playOn(page: Page, ms: number): Promise<void> {
  // A few seconds ahead: on a busy machine a second can pass before the pause is set.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5000);
  // A track still starting up (the fake player's 150 ms) plays first.
  await runFor(page, 200);
  for (let left = ms; left > 0; left -= FAKE_TRACK_MS + 200) {
    await page.clock.fastForward(FAKE_TRACK_MS);
    await runFor(page, 200);
  }
  await page.clock.resume();
}

/** How many tracks end during `playOn(page, ms)`. */
export const tracksEndedIn = (ms: number) => Math.ceil(ms / (FAKE_TRACK_MS + 200));

/** Record every message shown from now on (toastsSeen), also those gone again by the time a test looks. */
export const recordToasts = (page: Page) =>
  page.evaluate(() => {
    const seen: string[] = (window.__toastsSeen = []);
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('[data-testid="toast"]')) {
        const text = el.textContent ?? '';
        if (seen.at(-1) !== text) seen.push(text);
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
export const toastsSeen = (page: Page) => page.evaluate(() => window.__toastsSeen ?? []);

/**
 * The fake YouTube player (the fixture's hook): the current track stalls, resumes, ends, or fails
 * with a player error `code` (100, 101, 150: removed, private or not embeddable; the app skips it).
 */
export const fakeYt = (page: Page, action: 'stall' | 'resume' | 'end' | 'error', code = 150) =>
  page.evaluate(([a, c]) => (a === 'error' ? window.__cyberjukeYt.error(c) : window.__cyberjukeYt[a]()), [action, code] as const);

/**
 * Home has settled after the start: the whole catalog has been read (the 50-row pages that follow
 * the first screen) and the genre chips are its 24. Before a test counts
 * requests or drops them (`failNext`), and before it reads a chip then taps it.
 */
export async function homeSettled(page: Page, backend: { queries: { limit?: number }[] }): Promise<void> {
  await expect.poll(() => backend.queries.some(isCatalogQuery)).toBe(true);
  await expect
    .poll(() => page.evaluate((k) => (JSON.parse(localStorage.getItem(k) ?? '{}') as { fullAt?: number }).fullAt ?? 0, CATALOG_META))
    .toBeGreaterThan(0);
  await expect(page.getByTestId('genre-chip')).toHaveCount(24);
}

/** The Genres tab with the whole Jukebox read: every genre has all its tracks, and its tile its place. */
export async function openGenres(page: Page): Promise<void> {
  await page.getByTestId('tab-genres').click();
  await expect(page.getByTestId('screen-genres').locator('.topbar-sub')).toContainText('genres on the Jukebox');
}

/** What native would report in a `trackError` about the current track (the web player's hook). */
export const trackError = (page: Page, e: { skipped?: boolean; kind?: string; resumes?: boolean }) => page.evaluate((v) => window.__cyberjukeTrackError(v), e);

/** Native waits for the network (or no longer does): the web player's hook for that state. */
export const waitingForNetwork = (page: Page, on: boolean) => page.evaluate((v) => window.__cyberjukeWaitingForNetwork(v), on);

export const setLyricsMode = (page: Page, mode: string) => page.evaluate((m) => (window.__cyberjukeLyricsMode = m), mode);

/** Seed localStorage before the app starts, once per test (not again on reload). */
export async function seedStorage(page: Page, items: Record<string, unknown>): Promise<void> {
  await page.addInitScript((it) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    for (const [k, v] of Object.entries(it)) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
  }, items);
}

/** A full phone: nothing can be written to the app's files any more. */
export async function fillPhone(page: Page): Promise<void> {
  await page.evaluate((files) => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k.startsWith(files)) throw new Error('full');
      set.call(this, k, v);
    };
  }, LOCAL_FILE_PREFIX);
}

/** Settings as the app stores them (Capacitor Preferences on the web). */
export const SETTINGS_KEY = 'CapacitorStorage.settings';

/**
 * Assert that `read()` keeps returning the same value for `ms` (something that must
 * NOT happen within a time window, e.g. auto-scroll staying paused).
 */
export async function expectStable<T>(read: () => Promise<T>, ms: number): Promise<T> {
  const first = await read();
  const end = Date.now() + ms;
  while (Date.now() < end) expect((await read()) as unknown).toEqual(first);
  return first;
}

/** Gesture pacing: real time between touch moves, so velocity math sees a real drag. */
const pace = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A one-finger drag through CDP touch events (real touchstart/move/end). With
 * `stamped`, the events carry timestamps `ms` apart in total, so velocity math sees
 * exactly that duration however slow the machine is (no real waiting).
 */
export async function touchDrag(page: Page, x: number, y0: number, y1: number, ms: number, steps = 12, stamped = false): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const pt = (y: number) => [{ x, y, id: 1 }];
  const t0 = Date.now() / 1000;
  const at = (i: number) => (stamped ? { timestamp: t0 + (ms / 1000) * (i / steps) } : {});
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(y0), ...at(0) });
  for (let i = 1; i <= steps; i++) {
    if (ms && !stamped) await pace(ms / steps);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(y0 + ((y1 - y0) * i) / steps), ...at(i) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], ...at(steps) });
  await cdp.detach();
}

/** A sideways finger drag from (x0, y) to (x1, y) over `ms` (touch events, like a phone). */
export async function touchSwipe(page: Page, x0: number, x1: number, y: number, ms: number, steps = 10): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const pt = (x: number) => [{ x, y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x0) });
  for (let i = 1; i <= steps; i++) {
    if (ms) await pace(ms / steps);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x0 + ((x1 - x0) * i) / steps) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** A finger tap (touch events, not a mouse click) at the middle of `l`. */
export async function touchTap(page: Page, l: Locator): Promise<void> {
  const b = (await l.boundingBox())!;
  const pt = [{ x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 }];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

export const box = async (l: Locator) => (await l.boundingBox())!;

export const cssVar = (page: Page, name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

/** Screenshots go to test-results/screenshots (never committed). */
export async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `test-results/screenshots/${name}.png` });
}

/**
 * Library → one of its lists, as its own page: the Library tab at its list (a tap on the tab
 * again goes back to it from a page), then that list's row.
 */
export async function openLibrary(page: Page, which: 'liked' | 'recent' | 'local'): Promise<void> {
  const tab = page.getByTestId('tab-library');
  await tab.click();
  const row = page.getByTestId(`lib-${which}`);
  if (!(await row.isVisible())) await tab.click();
  await row.click();
  await expect(page.getByTestId(`screen-${which}`)).toBeVisible();
  await pastOpenGuard(page);
}

/** A finger held on `target` (left of its middle, clear of any button at its end) until `opens` shows, then lifted: a long press. */
export async function hold(target: Locator, opens: Locator): Promise<void> {
  const page = target.page();
  await target.scrollIntoViewIfNeeded();
  const b = (await target.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + Math.min(40, b.width / 2), y: b.y + b.height / 2, id: 1 }] });
  await expect(opens).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** An Up next row one place up or down from the keyboard: ↑ or ↓ on its focused handle. */
export async function nudge(row: Locator, key: 'ArrowUp' | 'ArrowDown'): Promise<void> {
  await row.getByTestId('upnext-drag').focus();
  await row.page().keyboard.press(key);
}

/** A hold on a row's handle long enough to pick its row up (rowDrag's HOLD_MS, and a margin). */
export const HELD_MS = HOLD_MS + 100;

/**
 * Drags a row's handle (Up next's, a playlist's Edit tracks') `dy` px with a finger, from the middle of the view, where the list
 * doesn't scroll along: `held` still until the row is picked up, else moved at once; moved in steps and lifted.
 */
export async function dragHandle(row: Locator, dy: number, held = true): Promise<void> {
  const page = row.page();
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const b = (await row.locator('[data-role="grip"]').boundingBox())!;
  const x = b.x + b.width / 2;
  const y0 = b.y + b.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0, id: 1 }] });
  if (held) await expect(page.locator('.row.dragging')).toHaveCount(1);
  for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + (dy * i) / 12, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** The requests for Latest's pages after the first. */
export const laterPages = (backend: { queries: { limit?: number; cursor?: string | null }[] }): number =>
  backend.queries.filter((q) => isFeedQuery(q) && q.cursor).length;

/** Scroll Home's Latest to its end until it has asked for its next page. */
export async function toNextPage(page: Page, backend: Parameters<typeof laterPages>[0]): Promise<void> {
  const asked = laterPages(backend);
  await expect
    .poll(async () => {
      await scrollTo(page, 'screen-home', 1e6);
      return laterPages(backend);
    })
    .toBeGreaterThan(asked);
}

/** Android's text size, in percent: every size in the page's styles grows, those set in vw or cqi too. */
export const textSize = (page: Page, percent: number) =>
  page.evaluate((size) => {
    for (const el of [document.documentElement, document.body]) el.style.setProperty('-webkit-text-size-adjust', `${size}%`);
  }, percent);
