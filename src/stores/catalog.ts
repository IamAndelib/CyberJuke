/**
 * The whole Jukebox, kept on the phone so it can be searched and ranked locally.
 *
 * Refresh rules (courtesy: someone else's database):
 *  - first launch (nothing cached): one full fetch;
 *  - cache older than 1 hour: fetch only posts newer than the newest cached one, merge;
 *  - cache older than 24 hours: full refetch (fresh save counts, drops deleted posts);
 *  - at most one fetch at a time; no polling (refreshes are triggered by app start,
 *    app resume, coming back online, or a pull-to-refresh).
 * The cache holds NSFW tracks too; `tracks` applies the setting so toggling it is instant.
 *
 * The Jukebox needs the Cyberspace login: signed out the catalog is empty, and nothing is
 * read or asked for. Signing in or out calls `reset`, which drops the saved one (another
 * account may not see the same posts) and, signed in, fetches it again in full.
 *
 * Saved as two parts: the tracks under the key (in the app, the file
 * cyberjuke/catalog-members.json, migrated once from the Preferences key of the same name)
 * and the fetch times under `<key>.meta`
 * (a small Preferences key). The tracks are written only when they changed, so an
 * hourly check that finds nothing new writes a few bytes, not the whole catalog.
 *
 * The meta also holds the catalog's format (CATALOG_FORMAT). A catalog saved by an older
 * format lacks posts the app now shows (1.2.0's has no MP3 posts) that an incremental
 * fetch would never bring, being older than its newest post: it gets one full refetch.
 */
import { computed, signal, type ReadonlySignal } from '@preact/signals';
import type { Track } from '../data/model';
import type { GenreCount } from '../data/search';
import type { CatalogLoad, TrackSource } from '../data/source';
import { AUTO_RETRY_FIRST_WAIT_MS, AUTO_RETRY_MAX_WAIT_MS } from './feed';
import { source } from '../data';
import { auth } from '../data/auth';
import { toLoadError, type LoadError } from '../core/errors';
import { online } from '../core/network';
import { isObj, isTrackFull } from '../core/guards';
import { kv, textFile, writeJson, type TextFile } from '../core/storage';
import { showNsfw } from './library';

export const CATALOG_KEY = 'catalog.v1.members';
/** The public posts 1.8.2 and before also kept, for when signed out: removed at the first start (dropPublicCatalog). */
const PUBLIC_CATALOG_KEY = 'catalog.v1';
/** Where a catalog's fetch times are kept. */
function metaKey(key: string): string {
  return key + '.meta';
}
/**
 * What a saved catalog holds; a lower (or missing) one is refetched in full. 2: Jukebox MP3
 * posts are in it.
 */
export const CATALOG_FORMAT = 2;
export const INCREMENTAL_AFTER_MS = 60 * 60 * 1000;
export const FULL_AFTER_MS = 24 * 60 * 60 * 1000;

type CatalogStatus = 'idle' | 'loading' | 'ready' | 'error';

interface CatalogStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

interface CatalogDeps {
  source: Pick<TrackSource, 'catalog'>;
  storage: CatalogStorage;
  showNsfw: () => boolean;
  now?: () => number;
  signedIn: () => boolean;
}

interface Persisted {
  v: 1;
  /** When the last full fetch finished. */
  fullAt: number;
  /** When the last fetch of any kind finished. */
  checkedAt: number;
  tracks: Track[];
}

export interface Catalog {
  /** Every known track, newest first, with the NSFW setting applied. */
  tracks: ReadonlySignal<Track[]>;
  /** Every known track, NSFW ones too. */
  all: ReadonlySignal<Track[]>;
  status: ReadonlySignal<CatalogStatus>;
  error: ReadonlySignal<LoadError | null>;
  /**
   * Bring the catalog up to date following the refresh rules. `force` skips the
   * 1-hour wait (pull-to-refresh) but still prefers an incremental fetch. `auto`: nobody
   * asked (the app is back in front, the connection reported again): after a failure it
   * backs off, as a feed does (Feed.retryFailed).
   * Never rejects; failures land in `error`/`status`.
   */
  refresh(opts?: { force?: boolean; auto?: boolean }): Promise<void>;
  /**
   * Show the saved catalog, if there is one, without any request (refresh() reads it
   * too, first). Never rejects.
   */
  restoreSaved(): Promise<void>;
  /**
   * Sign-in state changed: drop the catalog, shown and saved, and the result of any fetch
   * still running; signed in, do a full refresh.
   */
  reset(): Promise<void>;
  /** Settles once the catalog is the signed-in account's: at once, but while reset's refresh runs. */
  settled(): Promise<void>;
}

/** A track's post and its place in it (`<post>-<n>` for a post with several songs, data/model). */
const postOf = (id: string): [string, number] => {
  const m = /^(.+)-(\d+)$/.exec(id);
  return m ? [m[1], Number(m[2])] : [id, 0];
};

/** Newest first; at the same moment the later post first, and a post's songs in its own order, as Cyberspace lists them. */
function byNewest(a: Track, b: Track): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  const [pa, na] = postOf(a.id);
  const [pb, nb] = postOf(b.id);
  return pa !== pb ? (pa < pb ? 1 : -1) : na - nb;
}

/** Merge `incoming` into `existing` by id (incoming wins), newest first. */
export function mergeById(existing: Track[], incoming: Track[]): Track[] {
  const map = new Map<string, Track>();
  for (const t of existing) map.set(t.id, t);
  for (const t of incoming) map.set(t.id, t);
  return [...map.values()].sort(byNewest);
}

/** The saved tracks (`{ v: 1, tracks }`; older saves also carry the times). */
function parsePersisted(raw: string | null, meta: string | null): Persisted | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as unknown;
    if (!isObj(p) || p.v !== 1 || !Array.isArray(p.tracks)) return null;
    let m: Record<string, unknown> = p;
    try {
      const parsed = meta ? (JSON.parse(meta) as unknown) : null;
      if (isObj(parsed)) m = parsed;
    } catch {
      /* no times: treated as stale */
    }
    const current = (Number(m.fmt) || 0) >= CATALOG_FORMAT;
    return {
      v: 1,
      // An older format's full fetch doesn't count: the next refresh is a full one.
      fullAt: current ? Number(m.fullAt) || 0 : 0,
      checkedAt: Number(m.checkedAt) || 0,
      tracks: p.tracks.filter(isTrackFull),
    };
  } catch {
    return null;
  }
}

/** Delete a saved catalog and its fetch times. Never rejects. */
async function drop(storage: CatalogStorage, key: string): Promise<void> {
  await Promise.all([key, metaKey(key)].map((k) => storage.remove(k).catch(() => {})));
}

export function createCatalog(deps: CatalogDeps): Catalog {
  const now = deps.now ?? (() => Date.now());
  const all = signal<Track[]>([]);
  const status = signal<CatalogStatus>('idle');
  const error = signal<LoadError | null>(null);
  const tracks = computed(() => (deps.showNsfw() ? all.value : all.value.filter((t) => !t.nsfw)));
  let fullAt = 0;
  let checkedAt = 0;
  let restored: Promise<void> | null = null;
  let inflight: Promise<void> | null = null;
  /** Bumped by reset(): a fetch from before it is thrown away. */
  let gen = 0;
  /** The last reset's removals and full refresh (settled). */
  let switching: Promise<void> = Promise.resolve();

  /** A full fetch that failed part-way: the next goes on from there. */
  let partial: CatalogLoad | null = null;
  /** Stops a fetch under way (reset). */
  let stop = new AbortController();
  /** The last automatic try after a failure and the wait before the next; null = none since a fetch that worked. */
  let autoRetry: { at: number; wait: number } | null = null;

  /** The track list last saved (or restored): unchanged lists aren't written again. */
  let saved: Track[] | null = null;

  function restore(): Promise<void> {
    if (!deps.signedIn()) return Promise.resolve();
    const g = gen;
    const get = (x: string) => deps.storage.get(x).catch(() => null);
    restored ??= Promise.all([get(CATALOG_KEY), get(metaKey(CATALOG_KEY))]).then(([raw, meta]) => {
      const p = parsePersisted(raw, meta);
      if (g !== gen || !p || !p.tracks.length || all.value.length) return;
      all.value = p.tracks.slice().sort(byNewest);
      saved = all.value;
      fullAt = p.fullAt;
      checkedAt = p.checkedAt;
      status.value = 'ready';
    });
    return restored;
  }

  function persist(): void {
    if (saved !== all.value) {
      saved = all.value;
      writeJson(deps.storage, CATALOG_KEY, { v: 1, tracks: all.value });
    }
    writeJson(deps.storage, metaKey(CATALOG_KEY), { fullAt, checkedAt, fmt: CATALOG_FORMAT });
  }

  async function run(force: boolean): Promise<void> {
    const g = gen;
    await restore();
    if (g !== gen) return;
    const have = all.value.length > 0;
    const age = now() - fullAt;
    const mode = !have || age >= FULL_AFTER_MS ? 'full' : force || now() - checkedAt >= INCREMENTAL_AFTER_MS ? 'incremental' : null;
    if (!mode) return;
    try {
      if (mode === 'full') {
        partial ??= { tracks: [], cursor: null, signal: stop.signal };
        const fetched = await deps.source.catalog(undefined, partial);
        if (g !== gen) return;
        partial = null;
        all.value = mergeById([], fetched);
        fullAt = checkedAt = now();
      } else {
        const since = new Date(all.value[0].createdAt);
        const fresh = await deps.source.catalog(isNaN(since.getTime()) ? undefined : since);
        if (g !== gen) return;
        if (fresh.length) all.value = mergeById(all.value, fresh);
        checkedAt = now();
      }
      error.value = null;
      autoRetry = null;
      status.value = 'ready';
      persist();
    } catch (e) {
      if (g !== gen) return;
      error.value = toLoadError(e, !online.peek());
      // With a cache we keep showing it; only an empty catalog is an error state.
      status.value = all.value.length ? 'ready' : 'error';
    }
  }

  const api: Catalog = {
    tracks,
    all,
    status,
    error,
    refresh(opts = {}) {
      if (!deps.signedIn()) return Promise.resolve();
      if (inflight) return inflight;
      if (opts.auto && error.value) {
        const last = autoRetry;
        if (last && now() - last.at < last.wait) return Promise.resolve();
        autoRetry = { at: now(), wait: last ? Math.min(last.wait * 2, AUTO_RETRY_MAX_WAIT_MS) : AUTO_RETRY_FIRST_WAIT_MS };
      }
      if (!all.value.length) status.value = 'loading';
      const mine = run(!!opts.force).finally(() => {
        if (inflight === mine) inflight = null;
      });
      inflight = mine;
      return mine;
    },
    restoreSaved() {
      return restore();
    },
    reset() {
      gen++;
      stop.abort();
      stop = new AbortController();
      partial = null;
      autoRetry = null;
      inflight = null;
      restored = Promise.resolve();
      saved = null;
      all.value = [];
      fullAt = checkedAt = 0;
      error.value = null;
      status.value = 'idle';
      return (switching = drop(deps.storage, CATALOG_KEY).then(() => api.refresh()));
    },
    settled: () => switching,
  };
  return api;
}

// ---- Ranking helpers -----------------------------------------------------------------

export type SavedRange = 'month' | 'all';
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * "Top picks": tracks with at least one save, optionally in one genre and within
 * the last 30 days, by saves, then replies, then newest.
 */
export function mostSaved(tracks: Track[], opts: { genre?: string | null; range: SavedRange; now?: number }): Track[] {
  const cutoff = opts.range === 'month' ? new Date((opts.now ?? Date.now()) - MONTH_MS).toISOString() : '';
  return tracks
    .filter((t) => (t.saves ?? 0) > 0 && (opts.genre == null || t.genre === opts.genre) && (!cutoff || t.createdAt >= cutoff))
    .sort((a, b) => (b.saves ?? 0) - (a.saves ?? 0) || (b.replies ?? 0) - (a.replies ?? 0) || byNewest(a, b));
}

/** Genres in `tracks`, most-used first (ties alphabetical). */
export function genreCounts(tracks: Track[]): GenreCount[] {
  const counts = new Map<string, number>();
  for (const t of tracks) if (t.genre) counts.set(t.genre, (counts.get(t.genre) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// ---- App instance --------------------------------------------------------------------

/** The track lists are files; everything else (the times) small keys. */
const CATALOG_FILES: Record<string, TextFile> = {
  [CATALOG_KEY]: textFile('data', 'catalog-members', { legacyKeys: [CATALOG_KEY] }),
  [PUBLIC_CATALOG_KEY]: textFile('data', 'catalog-public', { legacyKeys: [PUBLIC_CATALOG_KEY] }),
};

const appStorage: CatalogStorage = {
  get: (key) => (CATALOG_FILES[key] ? CATALOG_FILES[key].read() : kv.get(key)),
  set: (key, value) => (CATALOG_FILES[key] ? CATALOG_FILES[key].write(value) : kv.set(key, value)),
  remove: (key) => (CATALOG_FILES[key] ? CATALOG_FILES[key].remove() : kv.remove(key)),
};

/** The app's catalog. */
export const catalog = createCatalog({
  source,
  storage: appStorage,
  showNsfw: () => showNsfw.value,
  signedIn: () => auth.signedIn(),
});

export const dropPublicCatalog = (): Promise<void> => drop(appStorage, PUBLIC_CATALOG_KEY);
