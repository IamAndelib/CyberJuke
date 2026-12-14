/**
 * TrackSource backed by Cyberspace's API (https://api.cyberspace.online/docs): plain HTTPS,
 * read-only, always as the signed-in member (./auth). Signed out there is no Jukebox, and
 * nothing is asked for.
 *
 * Courtesy rules (someone else's server):
 *  - one request at a time per page (no prefetching beyond the visible list);
 *  - an in-memory cache with a 5 minute TTL (an explicit refresh drops pages older than 20 s);
 *  - at most LISTS_PER_MIN lists a minute, whatever asks for them (the API allows 45), the
 *    catalog only while there were fewer than CATALOG_PAGES_PER_MIN; after a 429, none for a minute;
 *  - no retry loops: one retry after a 401 (with a fresh token) and one, RETRY_DELAY_MS
 *    later, after a request that got no answer at all (a connection that breaks while the
 *    phone changes networks). Errors surface to the UI, which offers a Retry button;
 *  - every request times out (REQUEST_TIMEOUT_MS; a catalog page CATALOG_TIMEOUT_MS): a
 *    server that takes the request and never answers fails like any other error (an
 *    error with Retry, not an endless skeleton);
 *  - no polling of the feed itself: the only periodic request is the freshness check
 *    (`newerThan`: the newest FRESHNESS_LIMIT posts), run in the foreground at the user's
 *    chosen interval.
 */
import { tracksFromEntry, type ApiEntry, type Track } from './model';
import { Cache } from '../core/cache';
import { errorMessage, isOffline } from '../core/errors';
import { isObj, parseEntries } from '../core/guards';
import { mark } from '../core/marks';
import { online } from '../core/network';
import { shuffled } from '../core/shuffle';
import { uniqueBy } from '../core/unique';
import type { CatalogLoad, Cursor, Page, TrackSource } from './source';

export const API_URL = 'https://api.cyberspace.online/v1';
export const PAGE_SIZE = 24;
export const CACHE_TTL_MS = 5 * 60 * 1000;
/** Pages kept in memory at most (the oldest go first; a stale one goes when it's next asked for). */
export const CACHE_MAX_PAGES = 120;
/** A pull-to-refresh only drops cache entries older than this. */
const MIN_REFRESH_AGE_MS = 20 * 1000;
/** How many latest pages shuffle() draws from. */
const SHUFFLE_PAGES = 4;
/** Catalog page size: the most the API gives. */
export const CATALOG_PAGE_SIZE = 50;
/** Lists asked for in any minute, at most: the API allows 45. */
export const LISTS_PER_MIN = 40;
/** The catalog leaves the rest of them to what's on screen. */
export const CATALOG_PAGES_PER_MIN = 30;
const MINUTE_MS = 60_000;
/** Safety stop for catalog paging (50 * 240 = 12,000 posts). */
const CATALOG_MAX_PAGES = 240;
/** Most rows the freshness check asks for ("25+ new tracks"). */
export const FRESHNESS_LIMIT = 25;

/** A request not answered in this time fails (an error with Retry), so a hung one can't leave a skeleton forever. */
export const REQUEST_TIMEOUT_MS = 15_000;
/** A request that got no answer at all (fetch threw) is sent once more, this long later. */
export const RETRY_DELAY_MS = 1000;
/** The same for one catalog page: it's bigger, and nothing waits on it. */
const CATALOG_TIMEOUT_MS = 30_000;

export function postsUrl(limit: number, cursor: Cursor | null = null): string {
  return `${API_URL}/posts?audio=1&limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
}

/** The API's error code (`{ error: { code } }`), or undefined for any other body. */
export function apiErrorCode(json: unknown): string | undefined {
  const e = isObj(json) ? json.error : undefined;
  return isObj(e) && typeof e.code === 'string' ? e.code : undefined;
}

export class CyberspaceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly offline = false,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'CyberspaceError';
  }
}

/** What the source needs from the Cyberspace login (./auth). */
interface SourceAuth {
  token(): Promise<string | null>;
  /** A new token, unless `rejected` has been replaced already. */
  refreshNow(rejected: string): Promise<string | null>;
}

interface CyberspaceSourceOptions {
  /** The Cyberspace login every request carries. */
  auth: SourceAuth;
  /** Whether NSFW tracks should be returned. Read on every call. Default: hide. */
  showNsfw?: () => boolean;
  fetch?: typeof fetch;
  now?: () => number;
  /** How long a request may take, the ID token it waits for included. Default REQUEST_TIMEOUT_MS. */
  timeoutMs?: number;
}

type Entries = NonNullable<ReturnType<typeof parseEntries>>;

/** Resolves `ms` later, or rejects as soon as `signal` aborts (its timer cleared). */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    if (signal?.aborted) return stop();
    signal?.addEventListener('abort', stop, { once: true });
  });
}

/** `p`, or a rejection as soon as `signal` aborts (for a wait that can't be cancelled itself). */
function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason);
    if (signal.aborted) return stop();
    signal.addEventListener('abort', stop, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

const tracksOf = (entries: ApiEntry[]): Track[] => entries.flatMap(tracksFromEntry);

export class CyberspaceSource implements TrackSource {
  /** Raw Latest pages by cursor (fresh for CACHE_TTL_MS, at most CACHE_MAX_PAGES; loads in progress shared). */
  private readonly cache: Cache<string, Page>;
  private readonly showNsfw: () => boolean;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private readonly auth: SourceAuth;
  private readonly timeoutMs: number;
  /** When each list of the last minute was asked for. */
  private sent: number[] = [];
  /** Observer for the newest post shown on the Latest feed (freshness baseline). */
  onLatest: ((newest: string) => void) | undefined;
  /**
   * One genre's tracks, NSFW included (the catalog filtered for an exact genre match).
   * Wired by the app (stores/account.ts); without it a genre is empty.
   */
  genreTracks: ((genre: string) => Promise<Track[]>) | undefined;

  constructor(opts: CyberspaceSourceOptions) {
    this.auth = opts.auth;
    this.timeoutMs = opts.timeoutMs ?? REQUEST_TIMEOUT_MS;
    this.showNsfw = opts.showNsfw ?? (() => false);
    this.fetchFn = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
    this.now = opts.now ?? (() => Date.now());
    this.cache = new Cache({ ttlMs: CACHE_TTL_MS, max: CACHE_MAX_PAGES, dropStale: true, now: this.now });
  }

  async latest(cursor?: Cursor | null): Promise<Page> {
    const p = await this.raw(cursor ?? null);
    return { tracks: this.filter(p.tracks), cursor: p.cursor };
  }

  async byGenre(genre: string): Promise<Page> {
    return { tracks: this.filter((await this.genreTracks?.(genre)) ?? []), cursor: null };
  }

  async shuffle(n: number): Promise<Track[]> {
    const all: Track[] = [];
    let cursor: Cursor | null = null;
    for (let i = 0; i < SHUFFLE_PAGES; i++) {
      const p: Page = await this.raw(cursor);
      all.push(...this.filter(p.tracks));
      cursor = p.cursor;
      if (!cursor) break;
    }
    return shuffled(uniqueBy(all, (t) => t.id)).slice(0, Math.max(0, n));
  }

  /**
   * Every post (or every post newer than `since`: pages are read newest first until one
   * reaches it), NSFW included: the caller filters, so toggling the setting needs no
   * refetch. Not cached here; the catalog store persists the result, de-duplicates calls,
   * and gives an interrupted `load` again.
   */
  async catalog(since?: Date, load: CatalogLoad = { tracks: [], cursor: null }): Promise<Track[]> {
    const after = since?.getTime() ?? -Infinity;
    for (let i = 0; i < CATALOG_MAX_PAGES; i++) {
      await this.turn(CATALOG_PAGES_PER_MIN, load.signal);
      const p = await this.request(postsUrl(CATALOG_PAGE_SIZE, load.cursor), Math.max(this.timeoutMs, CATALOG_TIMEOUT_MS)).catch((e: unknown) => {
        // The post the next page starts after may be gone: from the top next time.
        if (e instanceof CyberspaceError && (e.status === 400 || e.status === 404)) Object.assign(load, { tracks: [], cursor: null });
        throw e;
      });
      if (load.signal?.aborted) throw load.signal.reason;
      const newer = p.entries.filter((e) => !(Date.parse(e.createdAt) <= after));
      load.tracks.push(...tracksOf(newer));
      load.cursor = p.cursor;
      if (!p.cursor || newer.length < p.entries.length) break;
    }
    return load.tracks;
  }

  /**
   * The freshness check: how many posts are newer than `since` (an ISO timestamp), at
   * most FRESHNESS_LIMIT, and the newest one's timestamp, of those the app can show (no NSFW
   * ones while the setting hides them). Never cached.
   */
  async newerThan(since: string): Promise<{ count: number; newest: string | null }> {
    const { entries } = await this.request(postsUrl(FRESHNESS_LIMIT));
    // Compared as times: the API gives milliseconds, a list saved by 1.8.2 or before microseconds.
    const newer = entries.filter((e) => Date.parse(e.createdAt) > Date.parse(since) && (this.showNsfw() || !e.isNSFW) && tracksFromEntry(e).length > 0);
    return { count: newer.length, newest: newer[0]?.createdAt ?? null };
  }

  /** Drop every cached page (the new-tracks pill: the next Latest load is fresh). */
  invalidateAll(): void {
    this.cache.clear();
  }

  invalidate(): void {
    this.cache.dropOlderThan(MIN_REFRESH_AGE_MS);
  }

  private filter(tracks: Track[]): Track[] {
    return this.showNsfw() ? tracks.slice() : tracks.filter((t) => !t.nsfw);
  }

  private raw(cursor: Cursor | null): Promise<Page> {
    return this.cache.load(
      cursor ?? '',
      async () => {
        const p = await this.request(postsUrl(PAGE_SIZE, cursor));
        return { tracks: tracksOf(p.entries), cursor: p.cursor };
      },
      {
        stored: (page) => {
          if (cursor == null && page.tracks[0]?.createdAt) this.onLatest?.(page.tracks[0].createdAt);
        },
      },
    );
  }

  /** Waits until fewer than `most` lists were asked for in the last minute; `take`: and counts this one. */
  private async turn(most: number, signal?: AbortSignal, take = false): Promise<void> {
    for (;;) {
      const now = this.now();
      this.sent = this.sent.filter((t) => t > now - MINUTE_MS);
      if (this.sent.length < most) {
        if (take) this.sent.push(now);
        return;
      }
      const wait = this.sent[this.sent.length - most] + MINUTE_MS - now;
      // Longer than a request may take: said at once, not after a skeleton.
      if (take && wait >= this.timeoutMs) throw new CyberspaceError('Too many requests', 429, false, 'RATE_LIMITED');
      await delay(wait, signal);
    }
  }

  private async get(url: string, token: string, signal: AbortSignal): Promise<{ res: Response; json: unknown }> {
    await this.turn(LISTS_PER_MIN, signal, true);
    let res: Response;
    try {
      // Never from or to the WebView's cache (the address is the same for every account), nor on to another address.
      const init: RequestInit = { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', redirect: 'error', signal };
      res = await untilAborted(this.fetchFn(url, init), signal);
    } catch {
      throw new CyberspaceError('Network unavailable', 0, true);
    }
    if (res.status === 429) this.sent = Array<number>(LISTS_PER_MIN).fill(this.now());
    try {
      return { res, json: await untilAborted(res.json() as Promise<unknown>, signal) };
    } catch {
      // An error's status says enough (a 401 with no body still means a new token).
      if (!res.ok && !signal.aborted) return { res, json: null };
      throw new CyberspaceError(`Bad response (${res.status})`, res.status);
    }
  }

  private async token(get: () => Promise<string | null>, signal: AbortSignal): Promise<string> {
    let t: string | null;
    try {
      t = await untilAborted(get(), signal);
    } catch (e) {
      throw new CyberspaceError(errorMessage(e, 'Network unavailable'), 0, isOffline(e));
    }
    if (!t) throw new CyberspaceError('Signed out of Cyberspace', 401);
    return t;
  }

  /**
   * Ask for a page: the ID token it needs, the request and its answer, all within `timeoutMs`.
   * A request that got no answer at all (fetch threw: the connection broke, a handover's
   * gap) is sent once more RETRY_DELAY_MS later, inside the same budget. A timeout, an HTTP
   * error or a second failure surfaces as it is.
   */
  private async request(url: string, timeoutMs = this.timeoutMs): Promise<Entries> {
    mark('request');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      try {
        return await this.answer(url, ctl.signal);
      } catch (e) {
        // Only a request that got no answer at all, and only while the app thinks it is online:
        // offline, the answer is known, and a second request would just cost a second.
        if (!(e instanceof CyberspaceError && e.offline) || !online.peek()) throw e;
        await delay(RETRY_DELAY_MS, ctl.signal);
        return await this.answer(url, ctl.signal);
      }
    } catch (e) {
      // Too slow is not offline: the list says it couldn't load, with Retry.
      if (ctl.signal.aborted) throw new CyberspaceError("Cyberspace didn't answer in time", 0);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  private async answer(url: string, signal: AbortSignal): Promise<Entries> {
    const token = await this.token(() => this.auth.token(), signal);
    let { res, json } = await this.get(url, token, signal);
    // An ID token the server no longer accepts, or from before the email was verified: refresh once and retry once.
    if (res.status === 401 || apiErrorCode(json) === 'EMAIL_NOT_VERIFIED')
      ({ res, json } = await this.get(url, await this.token(() => this.auth.refreshNow(token), signal), signal));
    mark('response');
    const page = res.ok ? parseEntries(json) : null;
    if (!page) throw new CyberspaceError(`Request failed (${res.status})`, res.status, false, apiErrorCode(json));
    return page;
  }
}
