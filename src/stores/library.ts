/**
 * User library: liked tracks, recently played, favorite genres and settings.
 * Small keys live in Preferences (localStorage on the web). Liked and history are files,
 * `cyberjuke/liked.json` and `cyberjuke/history.json` (see core/storage), migrated once from
 * Preferences: they can hold members-only tracks, and that folder is kept out of backups
 * (android/app/src/main/res/xml/data_extraction_rules.xml), unlike Preferences.
 */
import { computed, signal, type ReadonlySignal, type Signal } from '@preact/signals';
import { isLocal, type Track } from '../data/model';
import { artistKey } from '../data/artists';
import { auth } from '../data/auth';
import { asTrack, asTracks } from '../core/guards';
import { uniqueBy } from '../core/unique';
import { jsonFile, kv, readJson, writeJson, type JsonFile, type KV } from '../core/storage';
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

export interface Settings {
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
  /** Settings → Theme: the home-screen icon in the theme's colours (off: today's Dark icon). Native only. */
  matchIcon: boolean;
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
  matchIcon: false,
  version: SETTINGS_VERSION,
};

/** The old Preferences key of Liked, migrated into its file. */
const LIKED_LEGACY_KEYS = ['liked'] as const;
/** Old Preferences keys of history, migrated into the history file: timed entries, then the untimed list. */
const HISTORY_LEGACY_KEYS = ['history', 'recent'] as const;
const K_SETTINGS = 'settings';
const K_FAV_GENRES = 'favGenres';
const K_FAV_ARTISTS = 'favArtists';

/** Theme ids that were renamed or replaced, mapped to their successor. */
const THEME_MIGRATIONS: Record<string, ThemeId> = { grid: 'brutalist' };

export const liked = signal<Track[]>([]);
const likedUnreadableSignal = signal(false);
/**
 * Liked is on the phone but couldn't be read (yet): `liked` holds only this session's likes,
 * until a later read merges the rest in (loadLists). The listening cache waits for it.
 */
export const likedUnreadable: ReadonlySignal<boolean> = likedUnreadableSignal;
/** Listening history, newest first (see ./history for the retention rules). */
export const history = signal<HistoryEntry[]>([]);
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

let store: KV = kv;
let historyFile: JsonFile<unknown> = jsonFile('data', 'history', (raw) => raw, { legacyKeys: HISTORY_LEGACY_KEYS });
let likedFile: JsonFile<unknown> = jsonFile('data', 'liked', (raw) => raw, { legacyKeys: LIKED_LEGACY_KEYS });
/** Members-only likes and plays kept while signed out, per account (dropMembersOnly). */
const keptFile: JsonFile<unknown> = jsonFile('data', 'members-kept', (raw) => raw);

/** Tests: use other storage. */
export function setLibraryStorage(s: KV, history: JsonFile<unknown>, likes: JsonFile<unknown> = likedFile): void {
  store = s;
  historyFile = history;
  likedFile = likes;
}

function write(key: string, value: unknown): void {
  writeJson(store, key, value);
}

/** loadLists ran: Liked and history may be written, and later loads replace them outright. */
let loadedOnce = false;

/** Like saveHistory: not before the file was first read (that load replaces Liked anyway). */
function saveLiked(tracks: Track[]): void {
  if (loadedOnce) void likedFile.save(tracks);
}

function saveHistory(entries: HistoryEntry[]): void {
  // Before the file was first read, a write would replace the history in it: loadLists
  // merges what was played meanwhile and saves then.
  if (!loadedOnce) return;
  void historyFile.save(encodeHistory(entries));
}

/**
 * Tests: read the whole library at once. The app reads the small keys first (loadSettings,
 * before the first render) and Liked and history (loadLists) alongside, without waiting.
 */
export async function loadLibrary(): Promise<void> {
  await Promise.all([loadSettings(), loadLists()]);
}

/** Liked and history, from their files. A like or play from before the first read is kept. */
export async function loadLists(): Promise<void> {
  const [l, h] = await Promise.all([likedFile.load().catch(() => null), historyFile.load().catch(() => null)]);
  // The screen shows before the first read is done: what was liked or played meanwhile
  // (the app reopened mid-song) is kept, not overwritten.
  const earlyLikes = loadedOnce ? [] : liked.value;
  const early = loadedOnce ? [] : history.value;
  loadedOnce = true;
  liked.value = mergeLiked(earlyLikes, asTracks(l));
  if (earlyLikes.length) saveLiked(liked.value);
  history.value = early.length ? mergeHistory(early, decodeHistory(h, Date.now()), Date.now()) : decodeHistory(h, Date.now());
  // Rewrites a migrated (old-shape) history in the current one, and keeps early plays; skipped when unchanged.
  if (h != null || early.length) saveHistory(history.value);
  // There but unreadable (not missing): what's liked and played now is kept in memory, and
  // the file is read again later and merged, never replaced.
  likedUnreadableSignal.value = likedFile.unreadable === true;
  if (likedFile.unreadable) retryRead(likedFile, mergeLikedFile);
  if (historyFile.unreadable) retryRead(historyFile, mergeHistoryFile);
}

/** This session's likes first (newest first), then those from the file that aren't among them. */
function mergeLiked(mine: Track[], stored: Track[]): Track[] {
  return mine.length ? [...mine, ...stored.filter((t) => !mine.some((e) => e.id === t.id))] : stored;
}

/** Whether members-only tracks may be in the lists: signed in, or the saved login couldn't be read this time (they stay, account.ts). */
export const membersAllowed = (): boolean => auth.signedIn() || auth.loginUnread();

/** Signed out, a members-only track read late stays out, as at start (dropMembersOnly). */
const openable = <T>(items: T[], track: (x: T) => Track): T[] => (membersAllowed() ? items : items.filter((x) => !track(x).membersOnly));

function mergeLikedFile(raw: unknown): void {
  const merged = openable(mergeLiked(liked.value, asTracks(raw)), (t) => t);
  liked.value = merged;
  likedUnreadableSignal.value = false;
  saveLiked(merged);
}

function mergeHistoryFile(raw: unknown): void {
  const now = Date.now();
  const merged = openable(mergeHistory(history.value, decodeHistory(raw, now), now), (e) => e.track);
  history.value = merged;
  saveHistory(merged);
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
  const stored = (s && typeof s === 'object' ? s : {}) as Partial<Settings> & { preferIpv4?: unknown };
  const { preferIpv4, ...rest } = stored;
  const merged = { ...DEFAULT_SETTINGS, ...rest };
  const migrated = THEME_MIGRATIONS[merged.theme as string];
  if (migrated) merged.theme = migrated;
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
  // The old on/off "Prefer IPv4": on is 'always'; off becomes the new default, 'auto'.
  if (!IPV4_MODES.includes(rest.ipv4 as Ipv4Mode)) merged.ipv4 = preferIpv4 === true ? 'always' : DEFAULT_SETTINGS.ipv4;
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
  // Saved before Match app icon to theme (or unknown): off.
  merged.matchIcon = merged.matchIcon === true;
  // Previews had a sort (localSort) where the view now is.
  delete (merged as { localSort?: unknown }).localSort;
  settings.value = merged;
  if (migrated || preferIpv4 !== undefined || upgraded) write(K_SETTINGS, merged);
}

/** Waits before each new attempt at reading a Liked or history file that couldn't be read. */
export const LIST_RETRY_MS = [5_000, 30_000, 120_000, 600_000];
const retries = new Map<JsonFile<unknown>, ReturnType<typeof setTimeout>>();

/** Reads [file] again after each wait while it stays unreadable; [merge] takes what it held. */
function retryRead(file: JsonFile<unknown>, merge: (raw: unknown) => void, attempt = 0): void {
  clearTimeout(retries.get(file));
  retries.delete(file);
  if (attempt >= LIST_RETRY_MS.length) return;
  retries.set(
    file,
    setTimeout(() => {
      retries.delete(file);
      void file
        .load()
        .catch(() => null)
        .then((raw) => (file.unreadable ? retryRead(file, merge, attempt + 1) : merge(raw)));
    }, LIST_RETRY_MS[attempt]),
  );
}

/** Both lists of plays, newest first; a track played twice on one day is listed once, at its newest play. */
function mergeHistory(a: HistoryEntry[], b: HistoryEntry[], now: number): HistoryEntry[] {
  const merged = uniqueBy(
    [...a, ...b].sort((x, y) => y.playedAt - x.playedAt),
    (e) => e.track.id + '|' + dayKey(e.playedAt),
  );
  return pruneHistory(merged, now);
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

const trackId = (t: Track) => t.id;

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

/** Toggle like; returns the new liked state. */
export function toggleLike(track: Track): boolean {
  const was = isLiked(track.id);
  liked.value = was ? liked.value.filter((t) => t.id !== track.id) : [track, ...liked.value];
  saveLiked(liked.value);
  return !was;
}

/** Unlike; returns what Undo needs (null if it wasn't liked). */
export function unlike(id: string): Removed<Track> | null {
  const index = liked.value.findIndex((t) => t.id === id);
  if (index < 0) return null;
  const r = removedFrom(liked.value, index, trackId);
  liked.value = liked.value.filter((t) => t.id !== id);
  saveLiked(liked.value);
  return r;
}

/** Undo an unlike: the track goes back where it was in Liked (not a members-only one after signing out). */
export function restoreLike(r: Removed<Track>): void {
  if (isLiked(r.item.id) || (r.item.membersOnly && !membersAllowed())) return;
  liked.value = putBack(liked.value, r, trackId);
  saveLiked(liked.value);
}

export function addRecent(track: Track, now = Date.now()): void {
  const next = addPlay(history.value, track, now);
  if (next === history.value) return;
  history.value = next;
  saveHistory(next);
}

/** Takes every play of track [id] out of the history; returns them (for Undo, restoreHistory). */
export function removeRecent(id: string): HistoryEntry[] {
  const gone = history.value.filter((e) => e.track.id === id);
  if (!gone.length) return gone;
  history.value = history.value.filter((e) => e.track.id !== id);
  saveHistory(history.value);
  return gone;
}

/** Clear history; returns the entries that were there (for Undo). */
export function clearRecent(): HistoryEntry[] {
  const old = history.value;
  history.value = [];
  saveHistory([]);
  return old;
}

/**
 * Undo a clear: the old entries come back, merged with anything played since (a
 * track played again today is listed once, at its newest play).
 */
export function restoreHistory(old: HistoryEntry[], now = Date.now()): void {
  // Signed out since: members-only plays don't come back (S8).
  if (!membersAllowed()) old = old.filter((e) => !e.track.membersOnly);
  if (!old.length) return;
  history.value = mergeHistory(history.value, old, now);
  saveHistory(history.value);
}

/** One account's members-only records put away at a sign-out: likes with where each one was, and plays. */
interface KeptAccount {
  liked: Removed<Track>[];
  plays: HistoryEntry[];
}

function asRemovedTracks(x: unknown): Removed<Track>[] {
  const out: Removed<Track>[] = [];
  for (const r of Array.isArray(x) ? (x as Partial<Removed<unknown>>[]) : []) {
    const item = asTrack(r?.item);
    if (!item || typeof r.index !== 'number') continue;
    out.push({ item, index: r.index, ...(typeof r.next === 'string' && { next: r.next }), ...(typeof r.prev === 'string' && { prev: r.prev }) });
  }
  return out;
}

/** The kept file by account uid; anything unreadable reads as nothing kept. */
function asKept(raw: unknown, now: number): Map<string, KeptAccount> {
  const out = new Map<string, KeptAccount>();
  const o = raw as { v?: unknown; accounts?: unknown } | null;
  if (!o || o.v !== 1 || !o.accounts || typeof o.accounts !== 'object') return out;
  for (const [uid, a] of Object.entries(o.accounts as Record<string, { liked?: unknown; plays?: unknown } | null>)) {
    const entry = { liked: asRemovedTracks(a?.liked), plays: withinHistoryDays(decodeHistory(a?.plays, now), now) };
    if (entry.liked.length || entry.plays.length) out.set(uid, entry);
  }
  return out;
}

async function loadKept(now: number): Promise<Map<string, KeptAccount>> {
  return asKept(await keptFile.load().catch(() => null), now);
}

/** Writes what is kept; plays past the history's days go (no account keeps them longer). */
async function saveKept(kept: Map<string, KeptAccount>, now: number): Promise<void> {
  const accounts: Record<string, { liked: Removed<Track>[]; plays: unknown }> = {};
  for (const [uid, a] of kept) {
    const plays = withinHistoryDays(a.plays, now);
    if (a.liked.length || plays.length) accounts[uid] = { liked: a.liked, plays: encodeHistory(plays) };
  }
  if (Object.keys(accounts).length) await keptFile.save({ v: 1, accounts });
  else await keptFile.remove();
}

/** The kept file's reads and writes, one at a time, in call order. */
let keptJob: Promise<void> = Promise.resolve();
const queueKept = (job: () => Promise<void>): Promise<void> => (keptJob = keptJob.then(job, job));

const membersDropped = new Set<() => void>();

/**
 * Called after every dropMembersOnly (a sign-out, or starting signed out), once Liked and
 * history hold no members-only track: the listening cache drops their audio. Returns an
 * unsubscribe.
 */
export function onMembersOnlyDropped(cb: () => void): () => void {
  membersDropped.add(cb);
  return () => membersDropped.delete(cb);
}

/**
 * Signed out of Cyberspace: members-only tracks leave Liked and history (they can't be
 * opened signed out). [uid], the account just signed out: its members-only likes and plays
 * are kept on the phone for it, apart from every other account's (in a file outside
 * backups, like Liked and history), and come back when it signs in again
 * (returnMembersOnly). Unknown (null), they go for good.
 */
export function dropMembersOnly(uid: string | null = null): void {
  const all = liked.value;
  const likes = uid ? all.flatMap((t, i) => (t.membersOnly ? [removedFrom(all, i, trackId)] : [])) : [];
  const plays = uid ? history.value.filter((e) => e.track.membersOnly) : [];
  if (all.some((t) => t.membersOnly)) {
    liked.value = all.filter((t) => !t.membersOnly);
    saveLiked(liked.value);
  }
  if (history.value.some((e) => e.track.membersOnly)) {
    history.value = history.value.filter((e) => !e.track.membersOnly);
    saveHistory(history.value);
  }
  for (const cb of membersDropped) cb();
  if (!uid || (!likes.length && !plays.length)) return;
  void queueKept(async () => {
    const now = Date.now();
    const kept = await loadKept(now);
    // Signed out twice without signing in again in between: both sign-outs' records are kept.
    const before = kept.get(uid);
    kept.set(uid, {
      liked: [...likes, ...(before?.liked ?? []).filter((r) => !likes.some((x) => x.item.id === r.item.id))],
      plays: mergeHistory(plays, before?.plays ?? [], now),
    });
    await saveKept(kept, now);
  });
}

/**
 * Signed in as [uid]: its members-only likes from before its last sign-out go back where
 * they were, and its plays back into history (those still within its days). Every other
 * account's stay kept for it.
 */
export function returnMembersOnly(uid: string): Promise<void> {
  return queueKept(async () => {
    const now = Date.now();
    const kept = await loadKept(now);
    const mine = kept.get(uid);
    if (!mine) return;
    kept.delete(uid);
    await saveKept(kept, now);
    let list = liked.value;
    // In their old order: each finds the neighbour it had, or the one put back before it.
    for (const r of mine.liked) if (!list.some((t) => t.id === r.item.id)) list = putBack(list, r, trackId);
    if (list !== liked.value) {
      liked.value = list;
      saveLiked(list);
    }
    if (mine.plays.length) {
      history.value = mergeHistory(history.value, mine.plays, now);
      saveHistory(history.value);
    }
  });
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
