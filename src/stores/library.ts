/**
 * User library: liked tracks, recently played, favorite genres and settings.
 * Small keys live in Preferences (localStorage on the web). Liked and history are files,
 * `cyberjuke/liked.json` and `cyberjuke/history.json` (see core/storage), migrated once from
 * Preferences: they can hold members-only tracks, and that folder is kept out of backups
 * (android/app/src/main/res/xml/data_extraction_rules.xml), unlike Preferences.
 *
 * A members-only track in them has an `owner`, the account it was liked or played under, and
 * shows only while that account is signed in (as in ./playlists). Signing in or out writes
 * nothing: it only changes what shows.
 */
import { computed, signal, type Signal } from '@preact/signals';
import { isLocal, type Track } from '../data/model';
import { artistKey } from '../data/artists';
import { auth } from '../data/auth';
import { asTrack, asTracks, isObj } from '../core/guards';
import { uniqueBy } from '../core/unique';
import { jsonFile, kv, readJson, textFile, writeJson, type JsonFile, type KV } from '../core/storage';
import { addPlay, dayKey, decodeHistory, encodeHistory, pruneHistory, uniqueTracks, withinHistoryDays, type HistoryEntry } from './history';

export const THEMES = ['dark', 'light', 'c64', 'vt320', 'matrix', 'crypt', 'bubblegum', 'brutalist'] as const;
export type ThemeId = (typeof THEMES)[number];
export const THEME_LABELS: Record<ThemeId, string> = {
  dark: 'Dark',
  light: 'Light',
  c64: 'C64',
  vt320: 'VT320',
  matrix: 'Matrix',
  crypt: 'Crypt',
  bubblegum: 'Bubblegum',
  brutalist: 'Brutalist',
};

/** Audio quality: 'auto' steps between rungs as the connection allows; 'high' and 'low' are fixed. */
export type Quality = 'auto' | 'high' | 'low';
export const QUALITIES: readonly Quality[] = ['auto', 'high', 'low'];

/** The listening cache's size in MB (Settings → Recent songs cache). */
export type CacheMb = 128 | 256 | 512;
export const CACHE_SIZES: readonly CacheMb[] = [128, 256, 512];

/** Crossfade between tracks that end by themselves, in ms; 0 = Off (Settings → Crossfade). */
export type CrossfadeMs = 0 | 3000 | 6000 | 10000;
export const CROSSFADES: readonly CrossfadeMs[] = [0, 3000, 6000, 10000];

/** Minutes between checks for new tracks; 0 = only when I refresh. */
type CheckEvery = 5 | 15 | 30 | 60 | 0;
export const CHECK_EVERY_OPTIONS: readonly CheckEvery[] = [5, 15, 30, 60, 0];
export const CHECK_EVERY_LABELS: Record<CheckEvery, string> = {
  5: '5 min',
  15: '15 min',
  30: '30 min',
  60: '1 hour',
  0: 'Only when you refresh',
};

interface Settings {
  theme: ThemeId;
  showNsfw: boolean;
  quality: Quality;
  checkEvery: CheckEvery;
  /**
   * Y6: YouTube requests over IPv4. 'auto' switches by itself when YouTube limits a request
   * that went out over IPv6 (remembered per kind of network for a day); 'always' and 'off'
   * force it either way. Before 1.0.0 this was an on/off `preferIpv4`.
   */
  ipv4: Ipv4Mode;
  /** C3, A1, D28: when a list ends, keep playing similar songs, and a song tapped on Home or in Search keeps going with similar ones; off, it plays alone. A station or Home's Shuffle keeps going anyway (S2). */
  autoplay: boolean;
  /** Look for a newer release by itself (daily at most; never for F-Droid installs). */
  checkUpdates: boolean;
  /** How much music the phone may keep (the listening cache): liked songs to play offline, recent and next tracks. */
  cacheMb: CacheMb;
  /** Blends the end of a track into the next (native only; the browser player ignores it). */
  crossfadeMs: CrossfadeMs;
  /**
   * Gapless playback: the next track is buffered while this one plays, so they follow without
   * a pause. Off, the next loads only when this one ends: a short pause, and a skip costs
   * little data. Crossfade always readies the next track early. Native only; the browser
   * player ignores it.
   */
  gapless: boolean;
  /** Normalise volume: loud tracks turned down to an even level (native only; the browser player ignores it). */
  normalise: boolean;
  /**
   * Save liked tracks on mobile data: liked songs are saved for offline on any network. Off (the
   * default), only on Wi-Fi; what plays is kept in the listening cache either way. Native only.
   */
  downloadOnMobileData: boolean;
  /** Settings → Local music: songs from the folders the person chose play (off until turned on). */
  localMusic: boolean;
  /** What Library → Local shows: its songs, albums or artists. */
  localView: LocalView;
  /** Up next's Queued by you shows its heading only ([+]/[-] there, QB10). */
  queueFolded: boolean;
  /** Settings → Theme: the home-screen icon in the theme's colours (off: today's Dark icon). Native only. */
  matchIcon: boolean;
  /** Settings → Theme: the theme's calmer colours (themes.css, `data-soft`). */
  softColours: boolean;
  /** The saved format's version: each migration below runs once. */
  version: number;
}

export type Ipv4Mode = 'auto' | 'always' | 'off';
export type LocalView = 'songs' | 'albums' | 'artists';
const LOCAL_VIEWS: readonly LocalView[] = ['songs', 'albums', 'artists'];
export const IPV4_MODES: readonly Ipv4Mode[] = ['auto', 'always', 'off'];

/**
 * Settings versions: 1 (none saved) had Audio quality 'high' as the default; 2 added 'auto' as
 * the new default; 3 made the update check opt-in (it was on by default).
 */
export const SETTINGS_VERSION = 3;

const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  showNsfw: false,
  quality: 'auto',
  checkEvery: 15,
  ipv4: 'auto',
  autoplay: true,
  // Opt-in (F-Droid's rule for requests the user didn't ask for).
  checkUpdates: false,
  cacheMb: 256,
  crossfadeMs: 0,
  gapless: true,
  normalise: false,
  downloadOnMobileData: false,
  localMusic: false,
  localView: 'songs',
  queueFolded: false,
  matchIcon: false,
  softColours: false,
  version: SETTINGS_VERSION,
};

/** The old Preferences key of Liked, migrated into its file. */
const LIKED_LEGACY_KEYS = ['liked'] as const;
/** Old Preferences keys of history, migrated into the history file: timed entries, then the untimed list. */
const HISTORY_LEGACY_KEYS = ['history', 'recent'] as const;
const K_SETTINGS = 'settings';
const K_FAV_GENRES = 'favGenres';
const K_FAV_ARTISTS = 'favArtists';

const trackId = (t: Track) => t.id;

/** The account signed in, if any. */
export const signedInAs = computed(() => (auth.state.value.status === 'signedIn' ? (auth.state.value.user?.uid ?? null) : null));

/** A liked track, and a members-only one's account. */
export interface Like {
  track: Track;
  owner?: string;
}
/** Every account's likes, newest first, and plays: what the files hold. */
export const allLikes = signal<Like[]>([]);
export const allPlays = signal<HistoryEntry[]>([]);
/** Whether a like or play shows now (see the header). */
const isMine = (x: Like): boolean => !x.track.membersOnly || (!!x.owner && x.owner === signedInAs.value);

/** Liked, newest first. */
export const liked = computed<Track[]>(() =>
  uniqueBy(
    allLikes.value.filter(isMine).map((x) => x.track),
    trackId,
  ),
);
/** Listening history, newest first (see ./history for the retention rules). */
export const history = computed<HistoryEntry[]>(() => pruneHistory(allPlays.value.filter(isMine), Date.now()));
/** History as a plain track list, each track once. */
export const recent = computed<Track[]>(() => uniqueTracks(history.value));
export const settings = signal<Settings>({ ...DEFAULT_SETTINGS });
/**
 * The ids of the local songs on the phone now (stores/local keeps it). A liked local song not
 * among them (its folder removed or out of reach, local music off) is hidden from Liked and
 * Recently played but kept, and comes back with its folder.
 */
export const localHere = signal<ReadonlySet<string>>(new Set());
/** The NSFW setting alone: a theme change doesn't touch what depends on it (the catalog, the search index). */
export const showNsfw = computed(() => settings.value.showNsfw);
/**
 * What Library shows: the NSFW setting applied, as the catalog does, and local songs only while
 * on the phone. Liked and the history keep every track, so either coming back brings them back.
 */
const shown = computed(() => {
  const nsfw = showNsfw.value;
  const here = localHere.value;
  return (t: Track) => (nsfw || !t.nsfw) && (!isLocal(t) || here.has(t.id));
});
export const likedShown = computed(() => liked.value.filter(shown.value));
export const historyShown = computed(() => {
  const show = shown.value;
  return history.value.filter((e) => show(e.track));
});
export const recentShown = computed(() => recent.value.filter(shown.value));
/** Favorite genres, in the order they were added. */
export const favoriteGenres = signal<string[]>([]);
/** Favorite artists (display names), in the order they were added. Matched by artistKey. */
export const favoriteArtists = signal<string[]>([]);

// Lookups for the stars and hearts: a component reads its own item through these (with
// useComputed), so a change re-renders only the stars whose state flipped.
/** Liked track ids. */
export const likedIds = computed(() => new Set(liked.value.map((t) => t.id)));

/**
 * Liked isn't all here: its file hasn't been read, or couldn't be (`liked` holds only this
 * session's likes until a later read merges the rest in), or the saved login couldn't, so whose
 * members-only likes to show isn't known. The listening cache waits for it: native deletes the
 * saved audio of what it doesn't hear of.
 */
export const likedUnreadable = computed(() => likesList.unread.value || (!signedInAs.value && auth.loginUnread()));

let store: KV = kv;
let historyFile: JsonFile<unknown> = jsonFile('data', 'history', (raw) => raw, { legacyKeys: HISTORY_LEGACY_KEYS });
let likedFile: JsonFile<unknown> = jsonFile('data', 'liked', (raw) => raw, { legacyKeys: LIKED_LEGACY_KEYS });
/** Up to 1.8: whose members-only tracks the two lists held, and every other account's own, kept apart. */
const ownerFile = textFile('data', 'account-owner');
const keptFile = textFile('data', 'members-kept');

/** Tests: use other storage. */
export function setLibraryStorage(s: KV, history: JsonFile<unknown>, likes: JsonFile<unknown> = likedFile): void {
  store = s;
  historyFile = history;
  likedFile = likes;
}

function write(key: string, value: unknown): void {
  writeJson(store, key, value);
}

/** One account's in 1.8's members-kept: likes with where each one was, and plays. */
interface Kept {
  uid: string;
  likes: Removed<Track>[];
  plays: HistoryEntry[];
}
interface Old {
  /** Whose members-only tracks the lists hold, if it says. */
  owner: string | null;
  kept: Kept[];
  /** Either file is there. */
  found: boolean;
}

function parseKept(text: string | null): Kept[] {
  let raw: unknown = null;
  try {
    raw = JSON.parse(text ?? 'null');
  } catch {
    /* corrupt: nothing kept */
  }
  const accounts = isObj(raw) && isObj(raw.accounts) ? raw.accounts : {};
  return Object.entries(accounts).map(([uid, a]) => {
    const { liked, plays } = isObj(a) ? a : {};
    const likes = (Array.isArray(liked) ? (liked as Removed<unknown>[]) : []).flatMap((r) => {
      const item = asTrack(r?.item);
      return item ? [{ index: r.index, next: r.next, prev: r.prev, item }] : [];
    });
    return { uid, likes, plays: decodeHistory(plays, Date.now()) };
  });
}

/** What 1.8 kept beside the lists; null while it can't be read. */
async function readOld(): Promise<Old | null> {
  const [owner, kept] = await Promise.all([ownerFile.read(), keptFile.read()]);
  if (ownerFile.unreadable || keptFile.unreadable) return null;
  return { owner, kept: parseKept(kept), found: owner != null || kept != null };
}

/** The account signed in at this start, null for none, undefined when the saved login couldn't be read. */
let atStart: string | null | undefined;

/**
 * [list] with its members-only tracks that have no owner (from before 1.9) given [uid]. With none
 * signed in they can't be given to anyone, and go; not known, they wait for a start that knows.
 */
function withOwner<T extends Like>(list: T[], uid = atStart): T[] {
  const orphan = (x: T) => x.track.membersOnly && !x.owner;
  if (uid === undefined || !list.some(orphan)) return list;
  return uid ? list.map((x) => (orphan(x) ? { ...x, owner: uid } : x)) : list.filter((x) => !orphan(x));
}

/** Waits before each new attempt at reading a Liked or history file that couldn't be read. */
export const LIST_RETRY_MS = [5_000, 30_000, 120_000, 600_000];

interface ListSpec<T> {
  file: () => JsonFile<unknown>;
  all: Signal<T[]>;
  /** The file's version since its members-only tracks have owners. */
  version: number;
  decode(raw: unknown): T[];
  encode(all: T[]): unknown;
  /** What an older file held, with what 1.8 kept apart put back in. */
  migrate(raw: unknown, old: Old): T[];
  merge(mine: T[], stored: T[]): T[];
}

/**
 * Liked or history, in its file. What's liked or played before the file is read is merged with it,
 * and one that is there but can't be read is never replaced: it's read again later.
 */
function savedList<T extends Like>(l: ListSpec<T>) {
  /** Read, so it may be written; a later load replaces the list outright. */
  let read = false;
  /** True until all of it is here. */
  const unread = signal(true);
  let retry: ReturnType<typeof setTimeout>;
  const save = async (): Promise<boolean> => read && l.file().save(l.encode(l.all.value));
  /** Resolves to whether the file holds all there is, in today's shape. */
  async function load(old: Promise<Old | null>, attempt = 0): Promise<boolean> {
    clearTimeout(retry);
    const file = l.file();
    const [raw, before] = await Promise.all([file.load().catch(() => null), old]);
    const mine = read ? [] : l.all.value;
    const current = isObj(raw) && raw.v === l.version;
    read = !file.unreadable && (current || !!before);
    if (!read) {
      unread.value = true;
      l.all.value = mine;
      if (attempt < LIST_RETRY_MS.length) retry = setTimeout(() => void load(readOld(), attempt + 1), LIST_RETRY_MS[attempt]);
      return false;
    }
    const held = current ? l.decode(raw) : [];
    const stored = current ? withOwner(held) : l.migrate(raw, before!);
    l.all.value = mine.length ? l.merge(mine, stored) : stored;
    // Only now: whoever waits for it must not take what was there before for all of it.
    unread.value = false;
    const same = !mine.length && (current ? stored === held : raw == null && !stored.length);
    return same || save();
  }
  return { load, save, unread };
}

const sameLike = (a: Like, b: Like): boolean => a.track.id === b.track.id && a.owner === b.owner;

const likesList = savedList<Like>({
  file: () => likedFile,
  all: allLikes,
  version: 2,
  decode: (raw) => {
    const { liked: stored } = raw as { liked?: unknown };
    return (Array.isArray(stored) ? (stored as unknown[]) : []).flatMap((x) => {
      const track = asTrack(x);
      return track ? [{ track, ...(isObj(x) && typeof x.owner === 'string' && { owner: x.owner }) }] : [];
    });
  },
  encode: (all) => ({ v: 2, liked: all.map(({ track, owner }) => (owner ? { ...track, owner } : track)) }),
  migrate: (raw, old) => {
    let all = withOwner(
      asTracks(raw).map((track): Like => ({ track })),
      old.owner || atStart,
    );
    for (const { uid, likes } of old.kept)
      for (const r of likes) {
        const item = { track: r.item, owner: uid };
        if (!all.some((x) => sameLike(x, item))) all = putBack(all, { ...r, item }, (x) => x.track.id);
      }
    return all;
  },
  merge: (mine, stored) => [...mine, ...stored.filter((x) => !mine.some((m) => sameLike(m, x)))],
});

const playsList = savedList<HistoryEntry>({
  file: () => historyFile,
  all: allPlays,
  version: 3,
  decode: (raw) => decodeHistory(raw, Date.now()),
  encode: encodeHistory,
  migrate: (raw, old) =>
    old.kept.reduce((all, { uid, plays }) => mergePlays(all, withOwner(plays, uid)), withOwner(decodeHistory(raw, Date.now()), old.owner || atStart)),
  merge: mergePlays,
});

/**
 * Tests: read the whole library at once. The app reads the small keys first (loadSettings,
 * before the first render) and Liked and history (loadLists) alongside, without waiting.
 */
export async function loadLibrary(): Promise<void> {
  await Promise.all([loadSettings(), loadLists()]);
}

/** Liked and history, from their files; the login must be [restored] by the time they're taken in. */
export async function loadLists(restored: Promise<unknown> = Promise.resolve()): Promise<void> {
  const login = restored.then(() => (atStart = signedInAs.peek() ?? (auth.loginUnread() ? undefined : null)));
  const old = Promise.all([readOld(), login]).then(([o]) => o);
  const saved = await Promise.all([likesList.load(old), playsList.load(old)]);
  // 1.8's two files go once both lists have what was in them.
  if (saved.every(Boolean) && (await old)?.found) await Promise.all([keptFile.remove(), ownerFile.remove()]);
}

/** The settings and favourites: small keys, read before the first render (the theme, the NSFW setting). */
export async function loadSettings(): Promise<void> {
  const [s, g, a] = await Promise.all([
    readJson<Partial<Settings>>(store, K_SETTINGS, {}),
    readJson<unknown>(store, K_FAV_GENRES, []),
    readJson<unknown>(store, K_FAV_ARTISTS, []),
  ]);
  favoriteGenres.value = Array.isArray(g) ? [...new Set(g.filter((x): x is string => typeof x === 'string' && x.trim() !== ''))] : [];
  const artists: string[] = [];
  const seenArtists = new Set<string>();
  for (const x of Array.isArray(a) ? a : []) {
    if (typeof x !== 'string') continue;
    const k = artistKey(x);
    if (!k || seenArtists.has(k)) continue;
    seenArtists.add(k);
    artists.push(x.trim());
  }
  favoriteArtists.value = artists;
  const rest = (s && typeof s === 'object' ? s : {}) as Partial<Settings>;
  const merged = { ...DEFAULT_SETTINGS, ...rest };
  if (!THEMES.includes(merged.theme)) merged.theme = DEFAULT_SETTINGS.theme;
  const savedVersion = typeof rest.version === 'number' && Number.isInteger(rest.version) && rest.version > 0 ? rest.version : 1;
  // Version 2: 'high' was the default, so a saved 'high' can't be told from a choice: it
  // becomes the new default, Auto, once. A saved 'low' was always a choice and stays.
  const upgraded = savedVersion < SETTINGS_VERSION && Object.keys(rest).length > 0;
  if (savedVersion < 2 && merged.quality === 'high') merged.quality = 'auto';
  // Version 3: the update check was on by default, so a saved "on" can't be told from a choice
  // either: off, once. Turned on again since, it stays on.
  if (savedVersion < 3) merged.checkUpdates = false;
  if (!QUALITIES.includes(merged.quality)) merged.quality = DEFAULT_SETTINGS.quality;
  merged.version = Math.max(savedVersion, SETTINGS_VERSION);
  merged.showNsfw = merged.showNsfw === true;
  if (!IPV4_MODES.includes(rest.ipv4 as Ipv4Mode)) merged.ipv4 = DEFAULT_SETTINGS.ipv4;
  merged.autoplay = merged.autoplay !== false;
  merged.checkUpdates = merged.checkUpdates === true;
  if (!CHECK_EVERY_OPTIONS.includes(merged.checkEvery)) merged.checkEvery = DEFAULT_SETTINGS.checkEvery;
  // Saved before the listening cache (or unknown): the default size.
  if (!CACHE_SIZES.includes(merged.cacheMb)) merged.cacheMb = DEFAULT_SETTINGS.cacheMb;
  // Saved before Crossfade (or unknown): Off.
  if (!CROSSFADES.includes(merged.crossfadeMs)) merged.crossfadeMs = DEFAULT_SETTINGS.crossfadeMs;
  // Saved before Gapless playback (or unknown): on.
  merged.gapless = merged.gapless !== false;
  // Saved before Normalise volume (or unknown): off.
  merged.normalise = merged.normalise === true;
  // Saved before Save liked tracks on mobile data (or unknown): off.
  merged.downloadOnMobileData = merged.downloadOnMobileData === true;
  // Saved before Local music (or unknown): off, showing its songs.
  merged.localMusic = merged.localMusic === true;
  if (!LOCAL_VIEWS.includes(merged.localView)) merged.localView = DEFAULT_SETTINGS.localView;
  // Saved before Queued by you could fold (or unknown): open.
  merged.queueFolded = merged.queueFolded === true;
  // Saved before Match app icon to theme (or unknown): off.
  merged.matchIcon = merged.matchIcon === true;
  // Saved before Soft colours (or unknown): off.
  merged.softColours = merged.softColours === true;
  settings.value = merged;
  if (upgraded) write(K_SETTINGS, merged);
}

/** Both lists of plays, newest first; a track an account played twice on one day is listed once, at its newest play. */
function mergePlays(a: HistoryEntry[], b: HistoryEntry[]): HistoryEntry[] {
  return uniqueBy(
    [...a, ...b].sort((x, y) => y.playedAt - x.playedAt),
    (e) => [e.track.id, dayKey(e.playedAt), e.owner].join('|'),
  );
}

/**
 * Where an item sat in a list before it was removed, so Undo can put it back there:
 * before the item that followed it (`next`), else after the one before it (`prev`),
 * else at `index`. Neighbours are matched by key, so other changes meanwhile (another
 * removal, a new like on top) don't shift it.
 */
export interface Removed<T> {
  item: T;
  index: number;
  next?: string;
  prev?: string;
}

export function removedFrom<T>(list: T[], index: number, key: (x: T) => string): Removed<T> {
  const r: Removed<T> = { item: list[index], index };
  if (index + 1 < list.length) r.next = key(list[index + 1]);
  if (index > 0) r.prev = key(list[index - 1]);
  return r;
}

export function putBack<T>(list: T[], r: Removed<T>, key: (x: T) => string): T[] {
  let i = r.next != null ? list.findIndex((x) => key(x) === r.next) : -1;
  if (i < 0 && r.prev != null) {
    const p = list.findIndex((x) => key(x) === r.prev);
    if (p >= 0) i = p + 1;
  }
  if (i < 0) i = Math.max(0, Math.min(r.index, list.length));
  return [...list.slice(0, i), r.item, ...list.slice(i)];
}

/**
 * A favourites list kept in [sig] and saved under [storageKey]: matched by [key], stored as [clean]
 * (a name with no key is no favourite). `keys` is the set of keys, for lookups in the UI.
 */
function favList(sig: Signal<string[]>, storageKey: string, key: (name: string) => string, clean: (name: string) => string) {
  const keys = computed(() => new Set(sig.value.map(key)));
  const is = (name: string): boolean => {
    const k = key(name);
    return !!k && keys.value.has(k);
  };
  const save = (): void => write(storageKey, sig.value);
  /** Toggle; returns the new state. New favourites go last. */
  const toggle = (name: string): boolean => {
    const k = key(name);
    if (!k) return false;
    const was = is(name);
    sig.value = was ? sig.value.filter((x) => key(x) !== k) : [...sig.value, clean(name)];
    save();
    return !was;
  };
  /** Remove; returns what Undo needs (null if it wasn't a favourite). */
  const remove = (name: string): Removed<string> | null => {
    const k = key(name);
    const index = k ? sig.value.findIndex((x) => key(x) === k) : -1;
    if (index < 0) return null;
    const r = removedFrom(sig.value, index, key);
    toggle(name);
    return r;
  };
  /** Undo: put a removed favourite back where it was. */
  const restore = (r: Removed<string>): void => {
    if (is(r.item)) return;
    sig.value = putBack(sig.value, r, key);
    save();
  };
  return { keys, is, toggle, remove, restore };
}

const sameText = (x: string) => x;
export const favGenres = favList(favoriteGenres, K_FAV_GENRES, sameText, sameText);
export const favArtists = favList(favoriteArtists, K_FAV_ARTISTS, artistKey, (x) => x.trim());
/** Favorite genre names. */
export const favGenreSet = favGenres.keys;
/** Favorite artists by artistKey. */
export const favArtistKeys = favArtists.keys;

export function isLiked(id: string): boolean {
  return likedIds.value.has(id);
}

/** The account a like or play of [track] is kept under (none for any but a members-only one); null: nobody's, signed out. */
const ownerOf = (track: Track): string | undefined | null => (track.membersOnly ? signedInAs.value : undefined);

/** Toggle like; returns the new liked state. */
export function toggleLike(track: Track): boolean {
  const was = isLiked(track.id);
  const owner = ownerOf(track);
  if (!was && owner === null) return false;
  allLikes.value = was ? allLikes.value.filter((x) => x.track.id !== track.id || !isMine(x)) : [{ track, ...(owner && { owner }) }, ...allLikes.value];
  void likesList.save();
  return !was;
}

/** The history as it shows becomes [mine]; other accounts' plays wait on, while still within its days. */
function setHistory(mine: HistoryEntry[]): Promise<boolean> {
  allPlays.value = [
    ...mine,
    ...withinHistoryDays(
      allPlays.value.filter((e) => !isMine(e)),
      Date.now(),
    ),
  ];
  return playsList.save();
}

export function addRecent(track: Track, now = Date.now()): void {
  const owner = ownerOf(track);
  if (owner === null) return;
  const next = addPlay(history.value, track, now, owner);
  if (next !== history.value) void setHistory(next);
}

/** What played while the app was closed (player/heard), at its time; resolves to whether it is saved. */
export async function addHeard(plays: HistoryEntry[]): Promise<boolean> {
  const mine = plays.flatMap((p) => {
    const owner = ownerOf(p.track);
    return owner === null ? [] : [{ ...p, ...(owner && { owner }) }];
  });
  return !mine.length || setHistory(mergePlays(history.value, mine));
}

/** Takes every play of track [id] out of the history; returns them (for Undo, restoreHistory). */
export function removeRecent(id: string): HistoryEntry[] {
  const gone = history.value.filter((e) => e.track.id === id);
  if (gone.length) void setHistory(history.value.filter((e) => e.track.id !== id));
  return gone;
}

/** Clear history; returns the entries that were there (for Undo). */
export function clearRecent(): HistoryEntry[] {
  const old = history.value;
  void setHistory([]);
  return old;
}

/**
 * Undo a clear: the old entries come back, merged with anything played since (a
 * track played again today is listed once, at its newest play).
 */
export function restoreHistory(old: HistoryEntry[]): void {
  // Signed out since: members-only plays don't come back (S8).
  old = old.filter(isMine);
  if (old.length) void setHistory(mergePlays(history.value, old));
}

export function updateSettings(patch: Partial<Settings>): void {
  settings.value = { ...settings.value, ...patch };
  write(K_SETTINGS, settings.value);
}

/** Liked and Recently played by id, Liked's copy first: native's queue ids resolve through it at each track change. */
const knownById = computed(() => {
  const byId = new Map<string, Track>();
  for (const t of [...liked.value, ...recent.value]) if (!byId.has(t.id)) byId.set(t.id, t);
  return byId;
});

/** Look up a track we know about locally (used to resolve ids from native state). */
export function knownTrack(id: string): Track | undefined {
  return knownById.value.get(id);
}
