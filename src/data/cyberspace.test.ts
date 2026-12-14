import { describe, expect, it, vi } from 'vitest';
import page from './__fixtures__/entries-sample.json';
import {
  API_URL,
  apiErrorCode,
  CACHE_MAX_PAGES,
  CACHE_TTL_MS,
  CATALOG_PAGE_SIZE,
  CATALOG_PAGES_PER_MIN,
  CyberspaceError,
  CyberspaceSource,
  FRESHNESS_LIMIT,
  LISTS_PER_MIN,
  PAGE_SIZE,
  postsUrl,
  REQUEST_TIMEOUT_MS,
  RETRY_DELAY_MS,
} from './cyberspace';
import type { ApiEntry } from './model';
import { online } from '../core/network';

const entries = page.data as ApiEntry[];
const LAST = { ...page, cursor: null };

/** An entry built from the sample's first one. */
const entry = (postId: string, createdAt: string, extra: Partial<ApiEntry> = {}): ApiEntry => ({ ...entries[0], postId, createdAt, isNSFW: false, ...extra });

/** `n` entries, a minute apart, newest first. */
const many = (n: number): ApiEntry[] => Array.from({ length: n }, (_, i) => ({ ...entry(`p${i}`, minutesAgo(i)), isNSFW: i % 12 === 5 }));
const minutesAgo = (i: number) => new Date(Date.UTC(2026, 9, 5) - i * 60_000).toISOString();

function mockFetch(answer: unknown, status = 200) {
  return vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(answer), { status }));
}

/** The API's list over `all`: `limit` entries after the `cursor` post, and the next cursor. */
function listing(all: ApiEntry[]) {
  return vi.fn(async (url: string, _init: RequestInit) => {
    const q = new URL(url).searchParams;
    const start = q.get('cursor') ? all.findIndex((e) => e.postId === q.get('cursor')) + 1 : 0;
    const data = all.slice(start, start + Number(q.get('limit')));
    return new Response(JSON.stringify({ data, cursor: start + data.length < all.length ? data.at(-1)!.postId : null }));
  });
}

function fakeAuth(tokens: (string | null)[] = ['tok-1', 'tok-2', 'tok-3']) {
  let i = 0;
  return { token: vi.fn(async () => tokens[i]), refreshNow: vi.fn(async () => tokens[++i]) };
}

const make = (fetch: unknown, opts: Partial<ConstructorParameters<typeof CyberspaceSource>[0]> = {}) =>
  new CyberspaceSource({ auth: fakeAuth(), fetch: fetch as typeof globalThis.fetch, ...opts });
const bearer = (call: [string, RequestInit]) => (call[1].headers as Record<string, string>).Authorization;

describe('the requests', () => {
  it('asks the API for entries with audio, by page size and cursor', () => {
    expect(postsUrl(24)).toBe(`${API_URL}/posts?audio=1&limit=24`);
    expect(postsUrl(50, 'a/b&c')).toBe(`${API_URL}/posts?audio=1&limit=50&cursor=a%2Fb%26c`);
  });

  it('Latest is one GET with the login, NSFW hidden by default', async () => {
    const f = mockFetch(page);
    const p = await make(f).latest();
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe(postsUrl(PAGE_SIZE));
    expect(f.mock.calls[0][1].method ?? 'GET').toBe('GET');
    expect(bearer(f.mock.calls[0])).toBe('Bearer tok-1');
    expect(p.tracks).toHaveLength(11);
    expect(p.tracks.some((t) => t.nsfw)).toBe(false);
    expect(p.cursor).toBe(page.cursor);
  });

  it('signed out it asks for nothing', async () => {
    const f = mockFetch(page);
    const src = make(f, { auth: fakeAuth([null]) });
    for (const ask of [src.latest(), src.catalog(), src.newerThan(minutesAgo(0))]) await expect(ask).rejects.toMatchObject({ status: 401, offline: false });
    expect(f).not.toHaveBeenCalled();
  });

  it('shows NSFW when the setting allows', async () => {
    let show = false;
    const src = make(mockFetch(page), { showNsfw: () => show });
    expect((await src.latest()).tracks).toHaveLength(11);
    show = true;
    expect((await src.latest()).tracks).toHaveLength(12);
  });

  it('on 401 refreshes the token and retries once', async () => {
    const auth = fakeAuth();
    const f = vi.fn(async (_u: string, init: RequestInit) =>
      bearer(['', init]) === 'Bearer tok-1' ? new Response('{"error":{"code":"UNAUTHORIZED"}}', { status: 401 }) : new Response(JSON.stringify(page)),
    );
    expect((await make(f, { auth }).latest()).tracks.length).toBeGreaterThan(0);
    expect(auth.refreshNow).toHaveBeenCalledTimes(1);
    expect(f.mock.calls.map(bearer)).toEqual(['Bearer tok-1', 'Bearer tok-2']);
  });

  it('a 401 without a body refreshes the token too', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockImplementation(mockFetch(page));
    expect((await make(f).latest()).tracks.length).toBeGreaterThan(0);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('a second 401 is an error (only one retry)', async () => {
    const f = mockFetch({ error: { code: 'UNAUTHORIZED', message: 'x' } }, 401);
    await expect(make(f).latest()).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('an email verified since the login: a new token, and the list', async () => {
    const auth = fakeAuth();
    const f = vi.fn(async (_u: string, init: RequestInit) =>
      bearer(['', init]) === 'Bearer tok-1' ? new Response('{"error":{"code":"EMAIL_NOT_VERIFIED"}}', { status: 403 }) : new Response(JSON.stringify(page)),
    );
    expect((await make(f, { auth }).latest()).tracks.length).toBeGreaterThan(0);
    const still = mockFetch({ error: { code: 'EMAIL_NOT_VERIFIED', message: 'x' } }, 403);
    await expect(make(still).latest()).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });
    expect(still).toHaveBeenCalledTimes(2);
  });

  it("never reads or fills the WebView's cache, and follows no redirect with the token", async () => {
    const f = mockFetch(page);
    await make(f).latest();
    expect(f.mock.calls[0][1]).toMatchObject({ cache: 'no-store', redirect: 'error' });
  });

  it("raises CyberspaceError on the API's errors and junk, with its code, and caches neither", async () => {
    const f = mockFetch({ error: { code: 'INTERNAL_ERROR', message: 'x' } }, 500);
    const src = make(f);
    await expect(src.latest()).rejects.toBeInstanceOf(CyberspaceError);
    await expect(src.latest()).rejects.toMatchObject({ status: 500, code: 'INTERNAL_ERROR', offline: false });
    expect(f).toHaveBeenCalledTimes(2);
    await expect(make(mockFetch({ x: 1 })).latest()).rejects.toMatchObject({ name: 'CyberspaceError' });
    expect((await make(mockFetch({ data: [1, { postId: 5 }, null], cursor: 7 })).latest()).tracks).toEqual([]);
    expect(apiErrorCode('<html>')).toBeUndefined();
  });

  it('flags network failures as offline', async () => {
    const f = async () => Promise.reject(new TypeError('Failed to fetch'));
    await expect(make(f).latest()).rejects.toMatchObject({ offline: true });
  });
});

describe('the page cache', () => {
  it('caches for the TTL and shares a load in progress', async () => {
    let now = 1_000_000;
    const f = mockFetch(page);
    const src = make(f, { now: () => now });
    await Promise.all([src.latest(), src.latest(), src.latest()]);
    now += CACHE_TTL_MS - 1;
    await src.latest();
    expect(f).toHaveBeenCalledTimes(1);
    now += 2;
    await src.latest();
    expect(f).toHaveBeenCalledTimes(2);
  });

  it(`keeps a page per cursor, at most ${CACHE_MAX_PAGES}; the oldest go first`, async () => {
    // Two seconds apart: within the lists a minute may have.
    let now = 0;
    const f = mockFetch(page);
    const src = make(f, { now: () => (now += 1000) });
    for (let i = 0; i <= CACHE_MAX_PAGES; i++) await src.latest(`c${i}`);
    await src.latest(`c${CACHE_MAX_PAGES}`);
    expect(f).toHaveBeenCalledTimes(CACHE_MAX_PAGES + 1);
    await src.latest('c0');
    expect(f).toHaveBeenCalledTimes(CACHE_MAX_PAGES + 2);
  });

  it('invalidate() only drops pages older than the minimum refresh age, invalidateAll() every one', async () => {
    let now = 0;
    const f = mockFetch(page);
    const src = make(f, { now: () => now });
    await src.latest();
    src.invalidate();
    await src.latest();
    expect(f).toHaveBeenCalledTimes(1);
    now += 60_000;
    src.invalidate();
    await src.latest();
    expect(f).toHaveBeenCalledTimes(2);
    src.invalidateAll();
    await src.latest();
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('reports the newest post of each first Latest page it fetches', async () => {
    const seen: string[] = [];
    const src = make(mockFetch(page));
    src.onLatest = (n) => seen.push(n);
    const p = await src.latest();
    await src.latest();
    await src.latest('next');
    expect(seen).toEqual([p.tracks[0].createdAt]);
  });

  it('shuffle() draws n unique tracks from the latest pages, cached', async () => {
    const f = listing(many(120));
    const src = make(f);
    const picks = await src.shuffle(30);
    expect(new Set(picks.map((t) => t.id)).size).toBe(30);
    expect(f).toHaveBeenCalledTimes(4);
    await src.shuffle(10);
    expect(f).toHaveBeenCalledTimes(4);
  });

  it('byGenre() reads the catalog (exact genre) instead of asking', async () => {
    const f = mockFetch(page);
    const src = make(f);
    expect(await src.byGenre('greek')).toEqual({ tracks: [], cursor: null });
    const all = (await make(mockFetch(page), { showNsfw: () => true }).latest()).tracks;
    src.genreTracks = async (g) => all.filter((t) => t.genre === g);
    const p = await src.byGenre('greek');
    expect(p.tracks.map((t) => t.genre)).toEqual(['greek']);
    expect(f).not.toHaveBeenCalled();
  });
});

describe('catalog()', () => {
  it('reads every page, NSFW included', async () => {
    const f = listing(many(120));
    const all = await make(f).catalog();
    expect(f.mock.calls.map((c) => c[0])).toEqual([postsUrl(CATALOG_PAGE_SIZE), postsUrl(CATALOG_PAGE_SIZE, 'p49'), postsUrl(CATALOG_PAGE_SIZE, 'p99')]);
    expect(all).toHaveLength(120);
    expect(all.some((t) => t.nsfw)).toBe(true);
  });

  it('since: stops at the first page that reaches it, and brings only the newer posts', async () => {
    const f = listing(many(500));
    const fresh = await make(f).catalog(new Date(minutesAgo(3)));
    expect(fresh.map((t) => t.id)).toEqual(['p0', 'p1', 'p2']);
    expect(f).toHaveBeenCalledTimes(1);
    const more = await make(f).catalog(new Date(minutesAgo(70)));
    expect(more).toHaveLength(70);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it(`asks for at most ${CATALOG_PAGES_PER_MIN} pages a minute, then goes on`, async () => {
    vi.useFakeTimers();
    try {
      const f = listing(many((CATALOG_PAGES_PER_MIN + 1) * CATALOG_PAGE_SIZE));
      let got: unknown[] | null = null;
      void make(f)
        .catalog()
        .then((x) => (got = x));
      await vi.advanceTimersByTimeAsync(59_000);
      expect(f).toHaveBeenCalledTimes(CATALOG_PAGES_PER_MIN);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(f).toHaveBeenCalledTimes(CATALOG_PAGES_PER_MIN + 1);
      expect(got).toHaveLength((CATALOG_PAGES_PER_MIN + 1) * CATALOG_PAGE_SIZE);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the limit on lists', () => {
  it(`asks for at most ${LISTS_PER_MIN} in any minute, whoever asks; the rest wait`, async () => {
    vi.useFakeTimers();
    try {
      const f = mockFetch(page);
      const src = make(f);
      for (let i = 0; i < LISTS_PER_MIN; i++) await src.latest(`c${i}`);
      await vi.advanceTimersByTimeAsync(50_000);
      const next = src.latest('late');
      await vi.advanceTimersByTimeAsync(9_000);
      expect(f).toHaveBeenCalledTimes(LISTS_PER_MIN);
      await vi.advanceTimersByTimeAsync(1_000);
      await next;
      expect(f).toHaveBeenCalledTimes(LISTS_PER_MIN + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds for lists asked for all at once', async () => {
    vi.useFakeTimers();
    try {
      const f = mockFetch(page);
      const src = make(f);
      const all = Promise.allSettled(Array.from({ length: LISTS_PER_MIN + 10 }, (_, i) => src.latest(`c${i}`)));
      await vi.advanceTimersByTimeAsync(0);
      expect(f).toHaveBeenCalledTimes(LISTS_PER_MIN);
      // The rest would wait longer than a request may take: they say so at once.
      expect((await all).filter((r) => r.status === 'rejected').map((r) => (r as PromiseRejectedResult).reason.code)).toEqual(Array(10).fill('RATE_LIMITED'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('told it is too many (429), asks for nothing more for a minute', async () => {
    vi.useFakeTimers();
    try {
      const f = vi
        .fn()
        .mockResolvedValueOnce(new Response('{"error":{"code":"RATE_LIMITED"}}', { status: 429 }))
        .mockImplementation(mockFetch(LAST));
      const src = make(f);
      await expect(src.latest()).rejects.toMatchObject({ status: 429, offline: false });
      const rest = src.catalog();
      await vi.advanceTimersByTimeAsync(59_000);
      expect(f).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect((await rest).length).toBeGreaterThan(0);
      expect(f).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('an interrupted catalog', () => {
  it('goes on from the page that failed', async () => {
    const all = listing(many(200));
    let fail = true;
    const f = vi.fn((url: string, init: RequestInit) =>
      fail && url.includes('p99') ? Promise.resolve(new Response('{"error":{"code":"INTERNAL_ERROR"}}', { status: 500 })) : all(url, init),
    );
    const src = make(f);
    const load = { tracks: [], cursor: null };
    await expect(src.catalog(undefined, load)).rejects.toMatchObject({ status: 500 });
    expect(load.tracks).toHaveLength(100);
    fail = false;
    f.mockClear();
    expect(await src.catalog(undefined, load)).toHaveLength(200);
    expect(f.mock.calls.map((c) => c[0])).toEqual([postsUrl(CATALOG_PAGE_SIZE, 'p99'), postsUrl(CATALOG_PAGE_SIZE, 'p149')]);
  });

  it('starts over when the post it stopped at is gone', async () => {
    const load = { tracks: [], cursor: 'gone' };
    await expect(make(mockFetch({ error: { code: 'NOT_FOUND' } }, 404)).catalog(undefined, load)).rejects.toMatchObject({ status: 404 });
    expect(load.cursor).toBeNull();
  });

  it('stops at once when told to (a sign-out)', async () => {
    const ctl = new AbortController();
    const all = listing(many(500));
    const f = vi.fn((url: string, init: RequestInit) => (ctl.abort(), all(url, init)));
    await expect(make(f).catalog(undefined, { tracks: [], cursor: null, signal: ctl.signal })).rejects.toBeTruthy();
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('newerThan() (the freshness check)', () => {
  const two = {
    data: [entry('b', '2026-10-08T13:00:00.000Z', { isNSFW: true }), entry('a', '2026-10-08T12:00:00.500Z'), entry('old', '2026-10-08T11:00:00.123Z')],
  };

  it('asks for the newest few and counts those after `since`, never cached', async () => {
    const f = mockFetch(two);
    const src = make(f, { showNsfw: () => true });
    expect(await src.newerThan('2026-10-08T11:30:00.000Z')).toEqual({ count: 2, newest: '2026-10-08T13:00:00.000Z' });
    await src.newerThan('2026-10-08T11:30:00.000Z');
    expect(f.mock.calls.map((c) => c[0])).toEqual([postsUrl(FRESHNESS_LIMIT), postsUrl(FRESHNESS_LIMIT)]);
  });

  it("with NSFW hidden doesn't count NSFW posts", async () => {
    const src = make(mockFetch(two));
    expect(await src.newerThan('2026-10-08T11:30:00.000Z')).toEqual({ count: 1, newest: '2026-10-08T12:00:00.500Z' });
  });

  it("doesn't count posts the app can't show: deleted, or with audio it can't play", async () => {
    const other = { attachments: [{ type: 'audio', origin: 'soundcloud', src: 'https://soundcloud.com/x/y' }] };
    const data = [entry('gone', '2026-10-08T13:00:00.000Z', { deleted: true }), entry('other', '2026-10-08T12:00:00.000Z', other)];
    expect(await make(mockFetch({ data })).newerThan('2026-10-08T11:00:00.000Z')).toEqual({ count: 0, newest: null });
  });

  it("a list saved by 1.8.2, with microseconds, doesn't make its own newest post look new", async () => {
    expect(await make(mockFetch({ data: [entry('old', '2026-10-08T11:00:00.123Z')] })).newerThan('2026-10-08T11:00:00.123456Z')).toEqual({
      count: 0,
      newest: null,
    });
  });
});

// ---- A request that never answers ----------------------------------------------------

describe('request timeout', () => {
  /** A fetch that never answers; it rejects (AbortError) once its signal aborts, like the real one. */
  const hanging = () =>
    vi.fn(
      (_u: string, init: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init.signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError'))),
        ),
    );
  /** Whether `p` has settled, and its error, without waiting for it. */
  const watch = (p: Promise<unknown>) => {
    const w = { settled: false, error: undefined as unknown };
    p.catch((e) => (w.error = e)).finally(() => (w.settled = true));
    return w;
  };

  it(`fails after ${REQUEST_TIMEOUT_MS / 1000} s by default, as an error (not offline), and aborts the request`, async () => {
    vi.useFakeTimers();
    try {
      const f = hanging();
      const w = watch(new CyberspaceSource({ auth: fakeAuth(), fetch: f as any }).latest());
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
      expect(w.settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(w.settled).toBe(true);
      expect(w.error).toBeInstanceOf(CyberspaceError);
      expect(w.error).toMatchObject({ status: 0, offline: false });
      expect((f.mock.calls[0][1].signal as AbortSignal).aborted).toBe(true);
      expect(f).toHaveBeenCalledTimes(1); // a hung request is not sent again
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails a request whose fetch ignores the abort, and the next call asks again', async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn(() => new Promise<Response>(() => {}));
      const src = new CyberspaceSource({ auth: fakeAuth(), fetch: f as any, timeoutMs: 1000 });
      const w = watch(src.latest());
      await vi.advanceTimersByTimeAsync(1000);
      expect(w.error).toMatchObject({ name: 'CyberspaceError', offline: false });
      void src.latest().catch(() => {});
      await vi.advanceTimersByTimeAsync(0);
      expect(f).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('covers an answer whose body never arrives', async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn(async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) }));
      const w = watch(new CyberspaceSource({ auth: fakeAuth(), fetch: f as any, timeoutMs: 1000 }).latest());
      await vi.advanceTimersByTimeAsync(1000);
      expect(w.error).toMatchObject({ name: 'CyberspaceError', offline: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it('covers waiting for the ID token', async () => {
    vi.useFakeTimers();
    try {
      const auth = { token: vi.fn(() => new Promise<string>(() => {})), refreshNow: vi.fn(async () => null) };
      const f = mockFetch(page);
      const w = watch(new CyberspaceSource({ fetch: f as any, auth, timeoutMs: 1000 }).latest());
      await vi.advanceTimersByTimeAsync(1000);
      expect(w.error).toMatchObject({ name: 'CyberspaceError', offline: false });
      expect(f).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('an answer in time leaves no timer behind', async () => {
    vi.useFakeTimers();
    try {
      await new CyberspaceSource({ auth: fakeAuth(), fetch: mockFetch(page) as any, timeoutMs: 1000 }).latest();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a lost connection still reads as offline', async () => {
    vi.useFakeTimers();
    try {
      const src = new CyberspaceSource({ auth: fakeAuth(), fetch: (async () => Promise.reject(new TypeError('Failed to fetch'))) as any });
      const w = watch(src.latest());
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
      expect(w.error).toMatchObject({ name: 'CyberspaceError', offline: true });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('one retry when the request got no answer at all', () => {
  const failing = () => Promise.reject(new TypeError('Failed to fetch'));
  const answering = () => Promise.resolve(new Response(JSON.stringify(page), { status: 200 }));
  /** Whether `p` has settled, and its error, without waiting for it. */
  const watch = (p: Promise<unknown>) => {
    const w = { settled: false, error: undefined as unknown };
    p.catch((e) => (w.error = e)).finally(() => (w.settled = true));
    return w;
  };

  it(`sends the request once more ${RETRY_DELAY_MS / 1000} s after fetch threw (a handover's gap), and answers with its page`, async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn().mockImplementationOnce(failing).mockImplementationOnce(answering);
      const src = new CyberspaceSource({ auth: fakeAuth(), fetch: f as any });
      const w = watch(src.latest());
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS - 1);
      expect(f).toHaveBeenCalledTimes(1);
      expect(w.settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(f).toHaveBeenCalledTimes(2);
      expect(w.settled).toBe(true);
      expect(w.error).toBeUndefined();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a second failure surfaces as offline, with two requests and no third', async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn(failing);
      const w = watch(new CyberspaceSource({ auth: fakeAuth(), fetch: f as any }).latest());
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
      expect(w.error).toMatchObject({ name: 'CyberspaceError', status: 0, offline: true });
      expect(f).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
      expect(f).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('offline, there is no retry: the answer is known and the error surfaces at once', async () => {
    vi.useFakeTimers();
    online.value = false;
    try {
      const f = vi.fn(failing);
      const w = watch(new CyberspaceSource({ auth: fakeAuth(), fetch: f as any }).latest());
      await vi.advanceTimersByTimeAsync(0);
      expect(w.error).toMatchObject({ name: 'CyberspaceError', status: 0, offline: true });
      expect(f).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      online.value = true;
      vi.useRealTimers();
    }
  });

  it('an HTTP error is not retried', async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn(async () => new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'no' } }), { status: 403 }));
      const w = watch(new CyberspaceSource({ auth: fakeAuth(), fetch: f as any }).latest());
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);
      expect(w.error).toMatchObject({ name: 'CyberspaceError', status: 403 });
      expect(f).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the retry stays inside the same budget: a request that fails at once has waited for nothing when the time is up', async () => {
    vi.useFakeTimers();
    try {
      const f = vi.fn(failing);
      const w = watch(new CyberspaceSource({ auth: fakeAuth(), fetch: f as any, timeoutMs: RETRY_DELAY_MS / 2 }).latest());
      await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS / 2);
      expect(w.settled).toBe(true);
      expect(w.error).toMatchObject({ name: 'CyberspaceError', status: 0 });
      expect(f).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
