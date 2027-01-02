/**
 * App navigation: which tab is showing, each tab's own stack of pages, and the overlays
 * (Now Playing, the ⋯ menu, the artist chooser, confirm sheets).
 *
 * Every tab has a root screen (Home, the Genres and Artists grids, Library, Signal Radio)
 * and a stack of pages pushed on top of it: artist, genre, album, "See all" and Search.
 * Settings is a screen of its own, opened from Home's top bar (and Local, a toast): shown like
 * a tab without a button in the tab bar (none is highlighted on it), left by any tab or by Back,
 * which returns where it was opened.
 * A page opens in place on the current tab, from anywhere (Home, Search, Now Playing,
 * another artist), and Back pops it, returning exactly where you were. Visited tabs
 * stay mounted (App), so their scroll and artwork survive a tab switch.
 * A button that takes you to another tab (Browse the Jukebox, On Signal Radio, a toast's
 * [Open]) is a jump: Back from where it landed returns to the tab and page you were on, as
 * Settings does (pages opened there afterwards pop first), and closes the page it landed on. A tap on the tab bar is not a jump,
 * and forgets those returns.
 */
import { computed, effect, signal, untracked, useComputed, type ReadonlySignal } from '@preact/signals';
import { createContext } from 'preact';
import { useContext, useEffect, useRef } from 'preact/hooks';
import type { Track } from '../data/model';
import type { CreditedArtist } from '../data/artists';
import type { UpItem } from '../player';
import type { ReleaseKind } from '../data/ytmusic';
import { sheetOpener } from './useModal';
import { albumRefs, rememberAlbum } from './albumRefs';

export type Tab = 'home' | 'radio' | 'genres' | 'artists' | 'library' | 'settings';
const TABS: readonly Tab[] = ['home', 'genres', 'artists', 'library', 'radio', 'settings'];

/** An album or playlist from Global search. What we know before it loads is shown at once. */
export interface AlbumRef {
  url: string;
  title: string;
  subtitle: string;
  thumbnailUrl?: string;
  kind: 'album' | 'playlist';
  /** What to call it instead of "Album" (Single, EP, Live album). */
  label?: string;
  /** Its year, when the card it was opened from showed one (an artist page's shelves): the page shows it too. */
  year?: string;
}

/** "See all" of one discography shelf on an artist page. */
export interface ReleasesRef {
  artist: string;
  /** The artist's channel: a Retry reloads their page for fresh tokens. */
  channelId: string;
  kind: ReleaseKind;
  /** Opaque, and may expire native-side (then the grid offers Retry). */
  token: string;
}

/** A page pushed onto a tab's stack. */
export type Page =
  | { kind: 'genre'; name: string }
  | { kind: 'artist'; name: string }
  | { kind: 'album'; album: AlbumRef }
  | { kind: 'releases'; release: ReleasesRef }
  | { kind: 'search' }
  /** Library's lists, each its own page (Library's root is a list of them). */
  | { kind: 'liked' }
  | { kind: 'recent' }
  | { kind: 'local' }
  /** A local album or artist (data/localGroups keys), or every album of an artist (its key). */
  | { kind: 'localAlbum'; key: string }
  | { kind: 'localArtist'; key: string }
  | { kind: 'localAlbums'; key: string }
  /** One of the person's own playlists (stores/playlists; `album` with kind playlist is Global's). */
  | { kind: 'userPlaylist'; id: string };

export interface StackEntry {
  /** Unique for the app session (the page's key). */
  id: number;
  page: Page;
  /** performance.now() when it was pushed. */
  openedAt: number;
  /** Where the tap that opened it went down (for the double-tap guard), if it was a tap. */
  tap: { x: number; y: number } | null;
  /** What had focus when it opened (a tile, the ⋯ whose menu opened it): Back gives focus back to it. */
  opener: HTMLElement | null;
}

const EMPTY_STACKS: Record<Tab, StackEntry[]> = { home: [], radio: [], genres: [], artists: [], library: [], settings: [] };

export const tab = signal<Tab>('home');
/** Each tab's pages above its root, bottom first. */
export const stacks = signal<Record<Tab, StackEntry[]>>(EMPTY_STACKS);
/** The current tab's pages. */
const stack = computed(() => stacks.value[tab.value]);
/** The page showing on the current tab (null: its root). */
export const topEntry = computed<StackEntry | null>(() => stack.value.at(-1) ?? null);

export const nowPlayingOpen = signal(false);
/** A finger is moving Now Playing (swipeToClose.ts): the app behind it shows. */
export const nowPlayingDragged = signal(false);
/** Lyrics shown instead of the art (kept across tracks and reopenings). */
export const lyricsOpen = signal(false);
/** Track whose ⋯ menu is open. */
export const menuTrack = signal<Track | null>(null);

/** The Up next row the open menu was held on, or the playing song for Now Playing's ⋯, if any: a held row's menu offers a Remove for it, from queue under Queued by you, else from Up next (U3); the playing song's neither Add to queue nor a Remove (D29). */
export const menuRow = signal<UpItem | null>(null);

/**
 * The list the open menu was opened on (a row held, or its ⋯) that can let the song go, if any: a playlist's id (Remove
 * from that playlist), or [RECENTLY_PLAYED] (Remove from Recently played).
 */
export const menuPlaylist = signal<string | null>(null);
/** Recently played, as [menuPlaylist]: no playlist's id (theirs start "pl"). */
export const RECENTLY_PLAYED = '#recent';

/** The open menu was opened by a tap on a row's drag handle (Up next's, or Edit tracks'): only then it offers Move up and Move down, for TalkBack, which can't drag. */
export const menuFromGrip = signal(false);

/**
 * Opens `track`'s menu; `row` when it was held on a row of Now Playing's Up next, or is the playing song (Now Playing's ⋯);
 * `playlist` when it was opened on that playlist's page; `fromGrip` when a tap on the row's drag handle opened it.
 */
export function openMenu(track: Track, row: UpItem | null = null, playlist: string | null = null, fromGrip = false): void {
  menuRow.value = row;
  menuPlaylist.value = playlist;
  menuFromGrip.value = fromGrip;
  menuTrack.value = track;
}
/** Artist chooser (a track credits several artists), opened from Now Playing. */
export const artistChoice = signal<CreditedArtist[] | null>(null);

/** Runs `fn` now, or while a name is being typed once that is done: a sheet that comes late doesn't take its place. */
export function afterNaming(fn: () => void): void {
  if (!nameRequest.peek()) return fn();
  const stop = nameRequest.subscribe((r) => {
    if (r) return;
    queueMicrotask(() => {
      stop();
      fn();
    });
  });
}

/** A question in a confirm sheet (M3): Clear history, Sign out. */
interface ConfirmRequest {
  title: string;
  body?: string;
  /** The confirming button's label, e.g. "Clear 12 tracks". */
  confirm: string;
  run: () => void | Promise<void>;
  /** Information with an action (a station's info), not a warning: a plain dialog, its action first, then [Close]. */
  info?: boolean;
}
export const confirmRequest = signal<ConfirmRequest | null>(null);

/** A sheet asking for a name (a new playlist's, a playlist's new one). */
interface NameRequest {
  title: string;
  /** A line under the title ("With Flying Whales"). */
  note?: string;
  initial?: string;
  /** The button that takes the name ("Create", "Rename"). */
  confirm: string;
  /** Takes the trimmed, non-empty name. */
  run(name: string): void;
}
export const nameRequest = signal<NameRequest | null>(null);

export function askName(req: NameRequest): void {
  menuTrack.value = null;
  nameRequest.value = req;
}

/** What Add to playlist's sheet adds: a song, or a whole album or playlist (`from`: that playlist, not offered). */
export interface AddRequest {
  tracks: Track[];
  /** Under the sheet's title: "Title · Artist", or "Name · 12 tracks". */
  label: string;
  from?: string;
}

/** What Add to playlist's sheet is for. */
export const addToPlaylistFor = signal<AddRequest | null>(null);

/** The sleep timer's choices are open (Now Playing's ⋯ or its countdown; features/now-playing/SleepTimer). */
export const sleepSheetOpen = signal(false);

/** The playlist whose ⋯ sheet (Add to queue, Add to playlist, Edit tracks, Rename, Delete) is open. */
export const playlistMenuFor = signal<string | null>(null);

/** An album's ⋯ sheet (Add to queue, Add to playlist): its name, cover and tracks; a local artist's too. */
export interface ListMenuRequest {
  title: string;
  kind: 'album' | 'playlist' | 'artist';
  /** What it is, said while its tracks haven't loaded: "Album", "Single", "EP", "Playlist". */
  label: string;
  tracks: Track[];
  cover?: string;
  /** With pages still to load: all of them, loaded first (`complete` false when a page failed). */
  all?: () => Promise<{ tracks: Track[]; complete: boolean }>;
}

export const listMenuFor = signal<ListMenuRequest | null>(null);

/** The playlist whose tracks are being edited (Edit tracks: ✕ and the drag handle), if any: Back ends that before leaving its page. */
export const playlistEditing = signal<string | null>(null);

/**
 * The media notification was tapped: Now Playing, over whatever was open (menus and sheets
 * close). At a cold start the player's state comes a moment after the page, so it opens once
 * there is a track, if one comes within [waitMs].
 */
export function openNowPlayingWhen(hasTrack: ReadonlySignal<boolean>, waitMs = 5000): void {
  const open = () => {
    closeOverlays();
    nowPlayingOpen.value = true;
  };
  if (hasTrack.peek()) {
    open();
    return;
  }
  let dispose = () => {};
  const timer = setTimeout(() => dispose(), waitMs);
  dispose = effect(() => {
    if (!hasTrack.value) return;
    clearTimeout(timer);
    untracked(open);
    queueMicrotask(() => dispose());
  });
}

/** Ask before doing something that can't easily be taken back. */
export function askConfirm(req: ConfirmRequest): void {
  menuTrack.value = null;
  confirmRequest.value = req;
}

// ---- Taps --------------------------------------------------------------------------

/** M9: taps on a just-opened page are ignored this long when they land where the opening tap did. */
export const OPEN_GUARD_MS = 300;
/** How close (px) a tap must be to the opening tap to count as its double. */
const OPEN_GUARD_PX = 48;

let lastDown: { x: number; y: number; t: number } | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (e) => {
      lastDown = { x: e.clientX, y: e.clientY, t: performance.now() };
    },
    { capture: true, passive: true },
  );
}

/**
 * The second half of a double tap on a tile must not hit what the new page shows in
 * the same spot (Play). True for a click within OPEN_GUARD_MS of `entry` opening, near
 * the tap that opened it. Keyboard clicks (detail 0) always go through.
 */
export function isOpeningDoubleTap(entry: StackEntry, e: MouseEvent, now = performance.now()): boolean {
  if (!entry.tap || e.detail === 0 || now - entry.openedAt >= OPEN_GUARD_MS) return false;
  return Math.hypot(e.clientX - entry.tap.x, e.clientY - entry.tap.y) < OPEN_GUARD_PX;
}

// ---- Stacks ------------------------------------------------------------------------

let nextEntryId = 1;

function setStack(t: Tab, entries: StackEntry[]): void {
  stacks.value = { ...stacks.value, [t]: entries };
  // A jump's return goes with the page it landed on, once that closes without Back (Delete playlist, the offline line's Library).
  const gone = (j: Jump) => j.to === t && j.landed !== null && !entries.some((e) => e.id === j.landed);
  if (jumps.value.some(gone)) jumps.value = jumps.value.filter((j) => !gone(j));
}

function samePage(a: Page, b: Page): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'genre':
    case 'artist':
      return a.name === (b as typeof a).name;
    case 'album':
      return a.album.url === (b as typeof a).album.url;
    case 'releases': {
      const r = (b as typeof a).release;
      return a.release.token === r.token && a.release.kind === r.kind;
    }
    case 'search':
    case 'liked':
    case 'recent':
    case 'local':
      return true;
    case 'localAlbum':
    case 'localArtist':
    case 'localAlbums':
      return a.key === (b as typeof a).key;
    case 'userPlaylist':
      return a.id === (b as typeof a).id;
  }
}

function closeOverlays(): void {
  menuTrack.value = null;
  artistChoice.value = null;
  confirmRequest.value = null;
  nameRequest.value = null;
  playlistMenuFor.value = null;
  listMenuFor.value = null;
  addToPlaylistFor.value = null;
  sleepSheetOpen.value = false;
  nowPlayingOpen.value = false;
}

// ---- Focus -------------------------------------------------------------------------

/** What has focus now, to give back after Back; a menu's item stands for what opened the menu (a row's ⋯). */
function focused(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || a === document.body) return null;
  return a.closest('.sheet') ? sheetOpener() : a;
}

/** Frames to wait for a closing menu to stop holding the app inert. */
const FOCUS_FRAMES = 20;

/**
 * Once the page on top of tab `t` shows (TalkBack, a keyboard): focus `el`, once it's no longer
 * inert (a menu closing holds the app inert a moment). Without one, or when it has gone or stays
 * out of reach (in Now Playing, closed now), the page's title: focus never drops to nothing.
 */
function focusPage(t: Tab, el: HTMLElement | null = null, frames = FOCUS_FRAMES): void {
  if (typeof requestAnimationFrame === 'undefined') return;
  requestAnimationFrame(() => {
    const target = el?.isConnected ? el : document.querySelector<HTMLElement>(`[data-pane="${t}"] > .page.top h1.topbar-title`);
    if (!target) return;
    if (!target.closest('[inert]')) target.focus({ preventScroll: true });
    else if (frames > 0) focusPage(t, el, frames - 1);
    else if (el) focusPage(t);
  });
}

/** Focus the current tab's page title (once it isn't inert): for an action whose opener is gone, such as Close player. */
export function focusCurrentPage(): void {
  focusPage(tab.value);
}

/** Open a page on top of the current tab (closing Now Playing and menus first); focus goes to its title. */
function pushPage(page: Page): void {
  const opener = focused();
  closeOverlays();
  const t = tab.value;
  let cur = stacks.value[t];
  const top = cur.at(-1);
  if (top && samePage(top.page, page)) return;
  const now = performance.now();
  const tap = lastDown && now - lastDown.t < 1000 ? { x: lastDown.x, y: lastDown.y } : null;
  if (page.kind === 'search') {
    // One Search at a time: a Search lower down (or on another tab) gives way.
    let next = stacks.value;
    for (const k of TABS) {
      if (next[k].some((e) => e.page.kind === 'search')) next = { ...next, [k]: next[k].filter((e) => e.page.kind !== 'search') };
    }
    stacks.value = next;
    cur = next[t];
  }
  setStack(t, [...cur, { id: nextEntryId++, page, openedAt: now, tap, opener }]);
  focusPage(t);
}

/** Close the page on top of the current tab; focus goes back to what opened it. Returns false at the tab's root. */
export function popPage(): boolean {
  const cur = stack.value;
  if (!cur.length) return false;
  setStack(tab.value, cur.slice(0, -1));
  focusPage(tab.value, cur.at(-1)!.opener);
  return true;
}

/** Back to the tab's root screen. */
export function popToRoot(t: Tab = tab.value): void {
  if (stacks.value[t].length) setStack(t, []);
}

/** A jump to another tab, kept until Back returns from it: from where, to where, the page it landed on (null: the tab's root), and what had focus. */
interface Jump {
  from: Tab;
  to: Tab;
  landed: number | null;
  opener: HTMLElement | null;
}
const jumps = signal<Jump[]>([]);
/** The jump Back returns from on the tab showing, if any. */
const pendingJump = computed(() => {
  const j = jumps.value.at(-1);
  return j?.to === tab.value ? j : null;
});

/** A tap on the tab bar: switch tab (its pages stay as they were), and forget the jumps' returns. */
export function selectTab(t: Tab): void {
  jumps.value = [];
  tab.value = t;
}

/**
 * Go to tab `t` from a button in the app (`land` then opens what it shows there). Back from where
 * it lands returns to the tab and page you were on.
 */
export function jumpToTab(t: Tab, land?: () => void): void {
  const from = tab.value;
  const opener = focused();
  closeOverlays();
  tab.value = t;
  land?.();
  if (from !== t) jumps.value = [...jumps.value, { from, to: t, landed: stacks.value[t].at(-1)?.id ?? null, opener }];
}

/**
 * Back where a jump landed (no page opened over it since): to the tab it came from, closing the page it landed on, so
 * that tab is back at its root. False elsewhere.
 */
function returnFromJump(): boolean {
  const j = pendingJump.value;
  if (!j || (topEntry.value?.id ?? null) !== j.landed) return false;
  jumps.value = jumps.value.slice(0, -1);
  if (j.landed !== null) setStack(j.to, []);
  tab.value = j.from;
  focusPage(j.from, j.opener);
  return true;
}

/** A page's ← arrow: as Back, it returns from a jump that landed on this page, else closes it. */
export function pageBack(): void {
  if (!returnFromJump()) popPage();
}

/** Artist page on the current tab. */
export function openArtistPage(name: string): void {
  pushPage({ kind: 'artist', name });
}

/** Genre page on the current tab. */
export function openGenrePage(name: string): void {
  pushPage({ kind: 'genre', name });
}

/** One of Library's lists, as its own page over Library's list (Library's rows). */
export function openLibraryPage(kind: 'liked' | 'recent' | 'local'): void {
  pushPage({ kind });
}

/** One of the person's own playlists, on the current tab. */
export function openUserPlaylist(id: string): void {
  pushPage({ kind: 'userPlaylist', id });
}

/**
 * A page of Library's, from anywhere: from another tab, a jump over Library's list, so Back returns to that tab; on
 * the Library tab already, over the page showing, so Back returns to it.
 */
function openInLibrary(page: Page): void {
  if (tab.value === 'library') pushPage(page);
  else
    jumpToTab('library', () => {
      popToRoot('library');
      pushPage(page);
    });
}

/** Library's list, from anywhere (the offline line, at the top and in Now Playing, and the offline toast's button). */
export function openLibrary(): void {
  jumpToTab('library', () => popToRoot('library'));
}

/** Library → Local, from anywhere (Now Playing's "On this phone"). */
export const openLocalList = (): void => openInLibrary({ kind: 'local' });

/** One of your playlists on the Library tab, from anywhere ("Created X"'s [Open]). */
export const openPlaylistInLibrary = (id: string): void => openInLibrary({ kind: 'userPlaylist', id });

/** The station the Radio tab scrolls to and focuses once it shows (openStation); the Radio tab clears it. */
export const stationToShow = signal<string | null>(null);

/** The Radio tab at its list, at station `id` (Now Playing's "On Signal Radio"). What plays doesn't change. */
export function openStation(id: string): void {
  jumpToTab('radio', () => popToRoot('radio'));
  stationToShow.value = id;
}

/** A local album or artist, or an artist's albums ("Show all"), over Library → Local. */
export function openLocalPage(kind: 'localAlbum' | 'localArtist' | 'localAlbums', key: string): void {
  pushPage({ kind, key });
}

/** Album or playlist page on the current tab, remembered as it was opened (albumRefs: "Playing from" reopens it so). */
export function openAlbumPage(album: AlbumRef): void {
  rememberAlbum(album);
  pushPage({ kind: 'album', album });
}

/**
 * The page a list played from (its play context's key, as each list's page sets it), for Now Playing's
 * "Playing from …": `liked`, `recent`, `local`, `genre:<name>`, `artist:<name>`, `localAlbum:<key>`,
 * `localArtist:<key>`, `playlist:<id>` (one of yours), `album:<album|playlist>:<url>` (Global's,
 * albumRefs.albumFeedKey; reopened as it was opened). A radio or a song's radio, no key, or another key: null, text only.
 */
export function contextPage(ctx: { label: string; mode: string; key?: string } | null): Page | null {
  const key = ctx?.mode === 'list' ? ctx.key : undefined;
  if (key === 'liked' || key === 'recent' || key === 'local') return { kind: key };
  const [, kind, rest] = /^(\w+):(.+)$/s.exec(key ?? '') ?? [];
  switch (kind) {
    case 'genre':
    case 'artist':
      return { kind, name: rest };
    case 'localAlbum':
    case 'localArtist':
      return { kind, key: rest };
    case 'playlist':
      return { kind: 'userPlaylist', id: rest };
    case 'album': {
      const [, of, url] = /^(album|playlist):(.+)$/.exec(rest) ?? [];
      return of ? { kind: 'album', album: albumRefs.value[key!] ?? { url, title: ctx!.label, subtitle: '', kind: of as 'album' | 'playlist' } } : null;
    }
  }
  return null;
}

/**
 * "Playing from …" tapped: that list's page (contextPage). Library's own lists (Liked, Recently played, Local, your
 * playlists) open in Library, as "On this phone" and "Created"'s [Open] do; the rest on the current tab, as Go to album.
 */
export function openContextPage(page: Page): void {
  if (page.kind === 'liked' || page.kind === 'recent' || page.kind === 'local' || page.kind === 'userPlaylist') openInLibrary(page);
  else pushPage(page);
}

/** The tab Settings was opened from: leaving it goes back there, to the page that was showing. */
let settingsFrom: Tab = 'home';
/** What had focus when Settings opened (its button, Local's [Folders]): leaving gives it focus back. */
let settingsOpener: HTMLElement | null = null;

/**
 * Settings, its own screen (Home's top bar button, Local's [Folders], a toast's Settings):
 * no tab is highlighted while it shows.
 */
export function openSettings(): void {
  signingIn = false;
  closeOverlays();
  // Settings itself, not a page left open on it (an artist, from Now Playing).
  popToRoot('settings');
  if (tab.value !== 'settings') {
    settingsFrom = tab.value;
    settingsOpener = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }
  tab.value = 'settings';
}

/** Settings → Account's sign-in form is unfolded. */
export const signInOpen = signal(false);
/** Settings was opened to sign in. */
let signingIn = false;

/** The sign-in form in Settings → Account (a prompt's Sign in); Back returns to the prompt. */
export function openSignIn(): void {
  openSettings();
  signingIn = true;
  signInOpen.value = true;
}

/** The sign-in form was asked for by a prompt: ready to type. */
export const openedToSignIn = (): boolean => signingIn;

/** Signed in: the form folds away, and a prompt that led to it shows its page again. */
export function signInDone(): void {
  signInOpen.value = false;
  if (signingIn && tab.value === 'settings') closeSettings();
  signingIn = false;
}

/** Leave Settings for where it was opened from (its Back arrow, Back, Escape). */
export function closeSettings(): void {
  tab.value = settingsFrom;
  // Once that tab shows again (TalkBack, a keyboard): its page's title if it has gone (a prompt, once signed in).
  focusPage(settingsFrom, settingsOpener);
  settingsOpener = null;
}

/** "See all" grid of one shelf, over the artist page. */
export function openReleasesPage(release: ReleasesRef): void {
  pushPage({ kind: 'releases', release });
}

// ---- Search ------------------------------------------------------------------------

/** A value Search reads while it renders: a signal, or a getter (that may read signals). */
type Source<T> = ReadonlySignal<T> | (() => T);

/** The current value of a Source; read during render, so the reader re-renders when it changes. */
export function read<T>(src: Source<T>): T {
  return typeof src === 'function' ? src() : src.value;
}

/**
 * "Here" scope for Search: the place Search was opened from (a genre, an artist, an
 * album, Liked, Recently played). `tracks` is read whenever Search renders, so it may
 * grow while Search is open (an artist's full song list arriving page by page).
 */
export interface SearchContext {
  /** Shown as "Search in <label>". */
  label: string;
  /** The page's list key (PlayContext.key): a hit plays as that list. */
  key?: string;
  tracks: Source<Track[]>;
  /** Called when Search shows Here: start loading the rest (e.g. an artist's song list). */
  load?: () => void;
  /** More tracks are still on the way ("Searching all tracks…"). */
  loading?: Source<boolean>;
  /** Releases whose titles Here also matches, shown as a cover row above the tracks. */
  albums?: Source<AlbumRef[]>;
  /**
   * A scope made of several lists (Library, Signal Radio): a found song plays from the list it
   * comes from, as a tap there does. Without it, a found song plays `tracks` from that song.
   */
  play?: (track: Track) => void;
  /**
   * Genres or artists to find by name (the Genres and Artists tabs): Here then lists
   * these instead of tracks, and a tap opens the genre or artist page.
   */
  places?: Source<Place[]>;
}

/** A genre or an artist that Here can find by name. */
export interface Place {
  name: string;
  kind: 'genre' | 'artist';
  /** Tracks in it, shown for genres. */
  count?: number;
}

/** Which mounted page a component belongs to (`<tab>:root` or `<tab>:<entry id>`); set by App. */
export const PageKey = createContext<string>('');

export function pageKey(t: Tab, entry: StackEntry | null): string {
  return `${t}:${entry ? entry.id : 'root'}`;
}

/** Key of the page showing now. */
const activePageKey = computed(() => pageKey(tab.value, topEntry.value));

/** Whether the page this component sits in is the one showing (re-renders only when that flips). */
export function usePageActive(): boolean {
  const key = useContext(PageKey);
  return useComputed(() => !key || activePageKey.value === key).value;
}

/** Here contexts of mounted pages, by page key. */
const contexts = signal<Record<string, SearchContext>>({});
/** Context of the page showing (set by `useSearchContext`), used by the search button. */
export const pageSearchContext = computed<SearchContext | null>(() => contexts.value[activePageKey.value] ?? null);
/** Context of the open Search (null: no Here scope). Set by `openSearch`. */
export const searchContext = signal<SearchContext | null>(null);
export type SearchMode = 'here' | 'jukebox' | 'global';
/** Search scope; set on every open (Here when there is a context, else Jukebox, or Global while signed out). */
export const searchMode = signal<SearchMode>('jukebox');

/** What's typed in Search; kept so reopening Search shows (and selects) the last query. */
export const searchQuery = signal('');
/** The last Here scope Search was opened on. */
let lastHereLabel: string | null = null;

/**
 * Open Search on top of the current page. With a context, Search adds the Here scope
 * and opens on it; without one (Home, the Genres/Artists grids) it opens on
 * `scope` (Global while signed out: it needs no login). P9: the last query comes back (selected, so typing replaces it), except
 * that a Here scope other than the last one starts empty.
 */
export function openSearch(ctx: SearchContext | null = pageSearchContext.value, scope: 'jukebox' | 'global' = 'jukebox'): void {
  if (ctx && ctx.label !== lastHereLabel) searchQuery.value = '';
  if (ctx) lastHereLabel = ctx.label;
  searchContext.value = ctx;
  searchMode.value = ctx ? 'here' : scope;
  pushPage({ kind: 'search' });
}

/**
 * Register the screen's Here context while it is mounted: the search button then opens
 * Search scoped to it. Pass null when the screen has nothing to scope to (yet).
 * The latest `ctx` is used, so its getters may close over current render values, and
 * a signal or a getter reading signals keeps an open Search up to date as it grows.
 */
export function useSearchContext(ctx: SearchContext | null): void {
  const page = useContext(PageKey);
  const latest = useRef(ctx);
  latest.current = ctx;
  const label = ctx?.label ?? null;
  // The page's list key: Here's hits play as the page's list (a playlist's id, an album's address), not one of its name.
  const listKey = ctx?.key;
  useEffect(() => {
    if (label == null) return;
    const mine: SearchContext = {
      label,
      ...(listKey ? { key: listKey } : {}),
      tracks: () => (latest.current ? read(latest.current.tracks) : []),
      load: () => latest.current?.load?.(),
      loading: () => (latest.current?.loading ? read(latest.current.loading) : false),
      albums: () => (latest.current?.albums ? read(latest.current.albums) : []),
      ...(latest.current?.places ? { places: () => (latest.current?.places ? read(latest.current.places) : []) } : {}),
      ...(latest.current?.play ? { play: (t: Track) => latest.current?.play?.(t) } : {}),
    };
    contexts.value = { ...contexts.value, [page]: mine };
    return () => {
      if (contexts.value[page] !== mine) return;
      const next = { ...contexts.value };
      delete next[page];
      contexts.value = next;
    };
  }, [label, listKey, page]);
}

// ---- Back --------------------------------------------------------------------------

/**
 * Whether Android back has something to close: what goBack() closes (where a jump landed, it
 * returns; at a tab's root other than Home, it goes to Home). Native hands back
 * to the page only while this is true.
 */
export const canGoBack = computed(
  () =>
    confirmRequest.value != null ||
    nameRequest.value != null ||
    playlistMenuFor.value != null ||
    listMenuFor.value != null ||
    addToPlaylistFor.value != null ||
    sleepSheetOpen.value ||
    menuTrack.value != null ||
    artistChoice.value != null ||
    nowPlayingOpen.value ||
    stack.value.length > 0 ||
    tab.value !== 'home' ||
    pendingJump.value != null,
);

/**
 * Close the topmost thing: a sheet, then lyrics, then Now Playing, then a playlist's editing, then the page on top
 * of the current tab (where a jump landed: the tab it came from), then Settings (to where it was opened). With `switchTab` (Android back), a tab's root other than Home goes back to Home. Returns false when there is nothing left to close.
 */
export function goBack(switchTab = true): boolean {
  if (confirmRequest.value) {
    confirmRequest.value = null;
    return true;
  }
  if (nameRequest.value) {
    nameRequest.value = null;
    return true;
  }
  if (playlistMenuFor.value) {
    playlistMenuFor.value = null;
    return true;
  }
  if (listMenuFor.value) {
    listMenuFor.value = null;
    return true;
  }
  if (addToPlaylistFor.value) {
    addToPlaylistFor.value = null;
    return true;
  }
  if (sleepSheetOpen.value) {
    sleepSheetOpen.value = false;
    return true;
  }
  if (menuTrack.value) {
    menuTrack.value = null;
    return true;
  }
  if (artistChoice.value) {
    artistChoice.value = null;
    return true;
  }
  if (nowPlayingOpen.value) {
    if (lyricsOpen.value) lyricsOpen.value = false;
    else nowPlayingOpen.value = false;
    return true;
  }
  const top = topEntry.value?.page;
  if (top?.kind === 'userPlaylist' && top.id === playlistEditing.value) {
    playlistEditing.value = null;
    return true;
  }
  if (returnFromJump() || popPage()) return true;
  if (tab.value === 'settings') {
    closeSettings();
    return true;
  }
  if (switchTab && tab.value !== 'home') {
    tab.value = 'home';
    return true;
  }
  return false;
}
