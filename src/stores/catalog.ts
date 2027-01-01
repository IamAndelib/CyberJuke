/**
 * The whole Jukebox, kept on the phone so it can be searched and ranked locally.
 *
 * The whole of it is many pages, which can take minutes to read under the API's limit. So
 * nothing waits for all of it: the list fills from the newest post down, a part at a time,
 * in the background, and goes on from there after a failure or a restart.
 *
 * Refresh rules (courtesy: someone else's server):
 *  - nothing on the phone: the newest page at once, then the rest;
 *  - checked over an hour ago, or a pull to refresh: the newest page (more only if that many are new);
 *  - over a day ago: the posts of the last 30 days again (fresh save counts, deleted posts go);
 *  - over a week ago: all of them;
 *  - no polling (refreshes are triggered by app start, app resume, coming back online, or a
 *    pull-to-refresh).
 * The cache holds NSFW tracks too; `tracks` applies the setting so toggling it is instant.
 *
 * The Jukebox needs the Cyberspace login: signed out the catalog is empty, and nothing is
 * read or asked for. Signing in or out calls `reset`, which drops the saved one (another
 * account may not see the same posts) and, signed in, reads it again.
 *
 * Saved as two parts: the tracks under the key (in the app, the file
 * cyberjuke/catalog-members.json), and the times and how far the list has been read under
 * `<key>.meta` (a small Preferences key), always after the tracks they are about. The tracks
 * are written only when they changed, so an hourly check that finds nothing new writes a few
 * bytes, not the whole catalog.
 */
import { computed, signal, type ReadonlySignal } from '@preact/signals';
import type { Track } from '../data/model';
import type { GenreCount } from '../data/search';
import type { Cursor, TrackSource } from '../data/source';
import { AUTO_RETRY_FIRST_WAIT_MS, AUTO_RETRY_MAX_WAIT_MS } from './feed';
import { source } from '../data';
import { auth } from '../data/auth';
import { toLoadError, type LoadError } from '../core/errors';
import { online } from '../core/network';
import { isObj, isTrackFull } from '../core/guards';
import { kv, textFile, writeJson, type KV, type TextFile } from '../core/storage';
import { showNsfw } from './library';

export const CATALOG_KEY = 'catalog.v1.members';
/** The public posts 1.8.2 and before also kept, for when signed out: removed at the first start (dropPublicCatalog). */
const PUBLIC_CATALOG_KEY = 'catalog.v1';
/** Where a catalog's fetch times are kept. */
function metaKey(key: string): string {
  return key + '.meta';
}
export const INCREMENTAL_AFTER_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const RECENT_AFTER_MS = DAY_MS;
/** How far back the daily read goes: what Top picks shows first, and where most posts still change. */
const RECENT_MS = 30 * DAY_MS;
export const FULL_AFTER_MS = 7 * DAY_MS;
/** Pages read between updates of the list: it doesn't redraw (or save) for each. */
export const PAGES_AT_ONCE = 10;

type CatalogStatus = 'idle' | 'loading' | 'ready' | 'error';

interface CatalogDeps {
  source: Pick<TrackSource, 'catalogPage'>;
  storage: KV;
  showNsfw: () => boolean;
  now?: () => number;
  signedIn: () => boolean;
}

/** A read of the list from the newest post down to `since`, under way. */
interface Sweep {
  since: number;
  /** Where its next page starts. */
  cursor: Cursor | null;
  /** Read down to here (ms): the list is up to date above it. */
  to: number;
  done: boolean;
}

interface Persisted {
  /** When the whole list was last read; 0 while it never was. */
  fullAt: number;
  /** When its last 30 days were. */
  recentAt: number;
  /** When its newest posts were. */
  checkedAt: number;
  /** A read of the whole list that isn't finished. */
  whole: Sweep | null;
  tracks: Track[];
}

interface Catalog {
  /** Every known track, newest first, with the NSFW setting applied. */
  tracks: ReadonlySignal<Track[]>;
  /** Every known track, NSFW ones too. */
  all: ReadonlySignal<Track[]>;
  status: ReadonlySignal<CatalogStatus>;
  error: ReadonlySignal<LoadError | null>;
  /** The whole Jukebox has been read (not only its newest posts so far). */
  complete: ReadonlySignal<boolean>;
  /**
   * Bring the newest posts in following the refresh rules, and read on in the background
   * what else is due: settles once the newest are in, never waiting for the rest. `force`
   * skips the 1-hour wait (pull-to-refresh). `auto`: nobody asked (the app is back in
   * front, the connection reported again): after a failure it backs off, as a feed does
   * (Feed.retryFailed). Never rejects; failures land in `error`/`status`.
   */
  refresh(opts?: { force?: boolean; auto?: boolean }): Promise<void>;
  /**
   * Show the saved catalog, if there is one, without any request (refresh() reads it
   * too, first). Never rejects.
   */
  restoreSaved(): Promise<void>;
  /**
   * Sign-in state changed: drop the catalog, shown and saved, and whatever is being read;
   * signed in, read it again.
   */
  reset(): Promise<void>;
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

/** The saved tracks (`{ v: 1, tracks }`), their times (none: treated as stale) and how far they go. */
function parsePersisted(raw: string | null, meta: string | null): Persisted | null {
  const p = parseJson(raw);
  if (!isObj(p) || p.v !== 1 || !Array.isArray(p.tracks)) return null;
  const m = parseJson(meta);
  const at = (k: string) => (isObj(m) && Number(m[k])) || 0;
  const w = isObj(m) && isObj(m.whole) ? m.whole : null;
  const whole = w && typeof w.cursor === 'string' && typeof w.to === 'number' ? { since: -Infinity, cursor: w.cursor, to: w.to, done: false } : null;
  // 1.8.3 and before read the whole list each time: its last 30 days with it.
  return { fullAt: at('fullAt'), recentAt: at('recentAt') || at('fullAt'), checkedAt: at('checkedAt'), whole, tracks: p.tracks.filter(isTrackFull) };
}

function parseJson(text: string | null): unknown {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/** Delete a saved catalog and its fetch times. Never rejects. */
async function drop(storage: KV, key: string): Promise<void> {
  await Promise.all([key, metaKey(key)].map((k) => storage.remove(k).catch(() => {})));
}

const madeAt = (t: Track): number => Date.parse(t.createdAt) || 0;
/** A read that begins at the newest post. What a pull adds above `list` meanwhile stays. */
const fromTop = (since: number, list: Track[] = []): Sweep => ({ since, cursor: null, to: list.length ? madeAt(list[0]) + 1 : Infinity, done: false });

export function createCatalog(deps: CatalogDeps): Catalog {
  const now = deps.now ?? (() => Date.now());
  const all = signal<Track[]>([]);
  const status = signal<CatalogStatus>('idle');
  const error = signal<LoadError | null>(null);
  const complete = signal(false);
  const tracks = computed(() => (deps.showNsfw() ? all.value : all.value.filter((t) => !t.nsfw)));
  let fullAt = 0;
  let recentAt = 0;
  let checkedAt = 0;
  let whole: Sweep | null = null;
  let restored: Promise<void> | null = null;
  /** The newest posts being read, and the rest in the background. */
  let inflight: Promise<void> | null = null;
  let background: Promise<void> | null = null;
  /** Aborted (and replaced) by reset(): what was being read stops, and is thrown away. */
  let stop = new AbortController();
  /** Nothing has been read since the last failure. */
  let failed = false;
  /** The last automatic try after a failure and the wait before the next; null = none since a read that worked. */
  let autoRetry: { at: number; wait: number } | null = null;

  /** The track list last saved (or restored): unchanged lists aren't written again. */
  let saved: Track[] | null = null;
  /** The saves asked for, one after another. */
  let saving: Promise<void> = Promise.resolve();

  function restore(): Promise<void> {
    if (!deps.signedIn()) return Promise.resolve();
    const { signal: stopped } = stop;
    const get = (x: string) => deps.storage.get(x).catch(() => null);
    restored ??= Promise.all([get(CATALOG_KEY), get(metaKey(CATALOG_KEY))]).then(([raw, meta]) => {
      const p = parsePersisted(raw, meta);
      if (stopped.aborted || !p || !p.tracks.length || all.value.length) return;
      all.value = p.tracks.slice().sort(byNewest);
      saved = all.value;
      ({ fullAt, recentAt, checkedAt, whole } = p);
      complete.value = fullAt > 0;
      status.value = 'ready';
    });
    return restored;
  }

  /**
   * The tracks first, and how far they go only once they're saved: on a full phone, or cut short, the saved list
   * must not pass for more than it is. Tracks that weren't saved go with the next save.
   */
  function persist(): void {
    const { signal: stopped } = stop;
    const list = all.value;
    const meta = { fullAt, recentAt, checkedAt, whole: whole?.cursor ? { cursor: whole.cursor, to: whole.to } : null };
    saving = saving.then(async () => {
      if (stopped.aborted) return;
      if (saved !== list) {
        try {
          await deps.storage.set(CATALOG_KEY, JSON.stringify({ v: 1, tracks: list }));
        } catch {
          return; // the file has logged why
        }
        if (stopped.aborted) return;
        saved = list;
      }
      writeJson(deps.storage, metaKey(CATALOG_KEY), meta);
    });
  }

  /**
   * Read the next `pages` pages of `s`: they take the place of what the list had of that
   * time. A failure part-way changes nothing: the list never has a gap it doesn't know of.
   */
  async function read(s: Sweep, pages: number, urgent: boolean): Promise<void> {
    const { signal: stopped } = stop;
    const batch: Track[] = [];
    let { cursor, to } = s;
    let done = false;
    for (let i = 0; i < pages && !done; i++) {
      const p = await deps.source.catalogPage(cursor, { urgent, signal: stopped });
      if (stopped.aborted) throw stopped.reason;
      batch.push(...p.tracks);
      cursor = p.cursor;
      to = p.oldest ?? to;
      done = !cursor || to <= s.since;
    }
    // Past the last page there is nothing older.
    const from = cursor ? to : -Infinity;
    const kept = all.value.filter((t) => madeAt(t) <= from || madeAt(t) >= s.to);
    const next = mergeById(kept, batch);
    const had = new Map(all.value.map((x) => [x.id, x]));
    // The same list stays the same: nothing on screen redraws, and it isn't saved again.
    if (next.length !== all.value.length || batch.some((x) => JSON.stringify(x) !== JSON.stringify(had.get(x.id)))) all.value = next;
    Object.assign(s, { cursor, to, done });
    failed = false;
    autoRetry = null;
    if (all.value.length) status.value = 'ready';
  }

  /** How long ago `at` was; a time in the future (the phone's clock was ahead once) counts as past too, or nothing would be due until then. */
  const since = (at: number) => Math.abs(now() - at);

  /** The newest posts, if asked for or due. With nothing on the phone, or a list too old to top up: the first page of the whole list. */
  async function newest(force: boolean): Promise<void> {
    const age = since(checkedAt);
    if (!all.value.length || age >= FULL_AFTER_MS) {
      const s = fromTop(-Infinity);
      await read(s, 1, true);
      whole = s;
      // Between that page and what was there, posts may be missing until the read is done.
      fullAt = 0;
      complete.value = false;
    } else if (force || age >= INCREMENTAL_AFTER_MS) await read(fromTop(madeAt(all.value[0])), Infinity, true);
    else return;
    checkedAt = now();
    persist();
  }

  /** What else is due, read while nobody waits. */
  async function rest(): Promise<void> {
    if (!whole && since(fullAt) >= FULL_AFTER_MS) whole = fromTop(-Infinity, all.value);
    const s = whole ?? (since(recentAt) >= RECENT_AFTER_MS ? fromTop(now() - RECENT_MS, all.value) : null);
    if (!s) return;
    try {
      while (!s.done) {
        await read(s, PAGES_AT_ONCE, false);
        if (!s.done) persist();
      }
    } catch (e) {
      // The post its next page starts after may be gone: from the top, next time.
      const gone = [400, 404].includes((e as { status?: number } | null)?.status ?? 0);
      if (gone && whole === s) {
        whole = null;
        persist();
      }
      throw e;
    }
    if (whole === s) {
      whole = null;
      fullAt = now();
      complete.value = true;
    }
    recentAt = now();
    persist();
  }

  async function run(force: boolean): Promise<void> {
    const { signal: stopped } = stop;
    await restore();
    if (stopped.aborted) return;
    try {
      await newest(force);
      error.value = null;
      status.value = 'ready';
    } catch (e) {
      if (stopped.aborted) return;
      failed = true;
      error.value = toLoadError(e, !online.peek());
      // With a cache we keep showing it; only an empty catalog is an error state.
      status.value = all.value.length ? 'ready' : 'error';
      return;
    }
    if (background) return;
    const mine = rest()
      .catch((e: unknown) => {
        if (stopped.aborted) return;
        failed = true;
        // What is missing may be what someone looks for: that place says so (CatalogPending).
        if (!complete.value) error.value = toLoadError(e, !online.peek());
      })
      .finally(() => {
        if (background === mine) background = null;
      });
    background = mine;
  }

  const api: Catalog = {
    tracks,
    all,
    status,
    error,
    complete,
    refresh(opts = {}) {
      if (!deps.signedIn()) return Promise.resolve();
      if (inflight) return inflight;
      if (opts.auto && failed) {
        const last = autoRetry;
        if (last && now() - last.at < last.wait) return Promise.resolve();
        autoRetry = { at: now(), wait: last ? Math.min(last.wait * 2, AUTO_RETRY_MAX_WAIT_MS) : AUTO_RETRY_FIRST_WAIT_MS };
      }
      if (!all.value.length) status.value = 'loading';
      // What isn't there yet is being looked for again, not missing.
      if (!complete.value) error.value = null;
      const mine = run(!!opts.force).finally(() => {
        if (inflight === mine) inflight = null;
      });
      inflight = mine;
      return mine;
    },
    restoreSaved: restore,
    reset() {
      stop.abort();
      stop = new AbortController();
      const { signal: stopped } = stop;
      whole = background = autoRetry = null;
      failed = false;
      restored = Promise.resolve();
      saved = null;
      all.value = [];
      fullAt = recentAt = checkedAt = 0;
      complete.value = false;
      error.value = null;
      status.value = deps.signedIn() ? 'loading' : 'idle';
      // Under way from now: a refresh asked for meanwhile is this one.
      const mine = drop(deps.storage, CATALOG_KEY)
        .then(() => (!stopped.aborted && deps.signedIn() ? run(false) : undefined))
        .finally(() => {
          if (inflight === mine) inflight = null;
        });
      return (inflight = mine);
    },
  };
  return api;
}

// ---- Ranking helpers -----------------------------------------------------------------

export type SavedRange = 'month' | 'all';
const monthAgo = (now: number) => new Date(now - RECENT_MS).toISOString();

/**
 * "Top picks": tracks with at least one save, optionally in one genre and within
 * the last 30 days, by saves, then replies, then newest.
 */
export function mostSaved(tracks: Track[], opts: { genre?: string | null; range: SavedRange; now?: number }): Track[] {
  const cutoff = opts.range === 'month' ? monthAgo(opts.now ?? Date.now()) : '';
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
  [CATALOG_KEY]: textFile('data', 'catalog-members'),
  [PUBLIC_CATALOG_KEY]: textFile('data', 'catalog-public'),
};

/** Where the app's catalog is kept (exported for the tests). `set` rejects when a list isn't saved. */
export const catalogStorage: KV = {
  get: (key) => (CATALOG_FILES[key] ? CATALOG_FILES[key].read() : kv.get(key)),
  set: async (key, value) => {
    if (!CATALOG_FILES[key]) return kv.set(key, value);
    if (!(await CATALOG_FILES[key].write(value))) throw new Error('not saved');
  },
  remove: (key) => (CATALOG_FILES[key] ? CATALOG_FILES[key].remove() : kv.remove(key)),
};

/** The app's catalog. */
export const catalog = createCatalog({
  source,
  storage: catalogStorage,
  showNsfw: () => showNsfw.value,
  signedIn: () => auth.signedIn(),
});

export const dropPublicCatalog = (): Promise<void> => drop(catalogStorage, PUBLIC_CATALOG_KEY);
