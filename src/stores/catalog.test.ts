import { signal } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import type { Track } from '../data/model';
import type { CatalogPage } from '../data/source';

vi.mock('@capacitor/preferences', () => ({
  Preferences: { get: async () => ({ value: null }), set: async () => {} },
}));

const { CATALOG_KEY, FULL_AFTER_MS, INCREMENTAL_AFTER_MS, PAGES_AT_ONCE, RECENT_AFTER_MS, catalogStorage, createCatalog, genreCounts, mergeById, mostSaved } =
  await import('./catalog');

function t(id: string, createdAt: string, p: Partial<Track> = {}): Track {
  return {
    id,
    ytId: 'abcdefghijk',
    title: id,
    artist: 'A',
    genre: 'rock',
    by: 'u',
    postTitle: '',
    postUrl: '',
    createdAt,
    nsfw: false,
    artworkUrl: '',
    ...p,
  };
}

const D = (day: number) => `2026-10-${String(day).padStart(2, '0')}T12:00:00.000Z`;

function memStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get: vi.fn(async (k: string) => data.get(k) ?? null),
    set: vi.fn(async (k: string, v: string) => void data.set(k, v)),
    remove: vi.fn(async (k: string) => void data.delete(k)),
  };
}

const PAGE = 50;
const settle = () => new Promise((r) => setTimeout(r, 0));

/** A server's list as the API pages it, and a catalog over it. */
function setup(opts: { tracks?: Track[]; stored?: object; saved?: Record<string, string>; nsfw?: boolean; start?: number; signedIn?: boolean } = {}) {
  let clock = opts.start ?? Date.UTC(2026, 9, 8);
  let signedIn = opts.signedIn ?? true;
  let server = opts.tracks ?? [t('a', D(1)), t('b', D(2)), t('c', D(3))];
  /** The cursor of each page asked for, and whether somebody waited for it. */
  const calls: (string | null)[] = [];
  const urgent: boolean[] = [];
  let fail: ((cursor: string | null) => Error | null) | null = null;
  let held: Promise<void> | null = null;
  let release = () => {};
  const source = {
    catalogPage: vi.fn(async (cursor: string | null, o?: { urgent?: boolean; signal?: AbortSignal }): Promise<CatalogPage> => {
      calls.push(cursor);
      urgent.push(!!o?.urgent);
      if (held && !o?.urgent) await held;
      await Promise.resolve();
      if (o?.signal?.aborted) throw o.signal.reason;
      const e = fail?.(cursor);
      if (e) throw e;
      const list = [...server].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      const from = cursor ? list.findIndex((x) => x.id === cursor) + 1 : 0;
      const tracks = list.slice(from, from + PAGE);
      const last = tracks.at(-1);
      return { tracks, cursor: from + PAGE < list.length ? last!.id : null, oldest: last ? Date.parse(last.createdAt) : null };
    }),
  };
  const { fullAt, recentAt, checkedAt, ...list } = (opts.stored ?? {}) as Record<string, unknown>;
  const storage = memStorage(
    opts.saved ?? (opts.stored ? { [CATALOG_KEY]: JSON.stringify(list), [CATALOG_KEY + '.meta']: JSON.stringify({ fullAt, recentAt, checkedAt }) } : {}),
  );
  const nsfw = signal(opts.nsfw ?? false);
  const cat = createCatalog({ source, storage, showNsfw: () => nsfw.value, signedIn: () => signedIn, now: () => clock });
  return {
    cat,
    source,
    storage,
    calls,
    urgent,
    ids: () => cat.all.value.map((x) => x.id),
    tick: (ms: number) => (clock += ms),
    setServer: (x: Track[]) => (server = x),
    setFail: (e: Error | null | ((cursor: string | null) => Error | null)) => (fail = typeof e === 'function' ? e : e && (() => e)),
    setNsfw: (v: boolean) => (nsfw.value = v),
    setSignedIn: (v: boolean) => (signedIn = v),
    /** Pages nobody waits for don't answer, until `release`. */
    hold: () => (held = new Promise<void>((r) => (release = () => ((held = null), r())))),
    release: () => release(),
  };
}

describe('mergeById', () => {
  it('dedupes by id, newer data wins, newest first', () => {
    const old = [t('a', D(1), { saves: 1 }), t('b', D(2))];
    const merged = mergeById(old, [t('a', D(1), { saves: 5 }), t('c', D(3))]);
    expect(merged.map((x) => x.id)).toEqual(['c', 'b', 'a']);
    expect(merged.find((x) => x.id === 'a')!.saves).toBe(5);
  });

  it('orders same-timestamp tracks deterministically', () => {
    expect(mergeById([t('x', D(1)), t('y', D(1))], []).map((x) => x.id)).toEqual(['y', 'x']);
  });

  it("keeps a post's songs in the post's own order, as Cyberspace lists them", () => {
    const post = [t('p-0', D(1)), t('p-1', D(1)), t('p-2', D(1))];
    expect(mergeById([], [...post].reverse()).map((x) => x.id)).toEqual(['p-0', 'p-1', 'p-2']);
    // Two posts at the same moment: the later id first, as before.
    expect(mergeById([], [...post, t('q', D(1))]).map((x) => x.id)).toEqual(['q', 'p-0', 'p-1', 'p-2']);
  });
});

describe('createCatalog', () => {
  const NOW = Date.UTC(2026, 9, 8);
  const MINUTE = 60_000;
  /** `n` posts, a minute apart, newest first: p0, p1… */
  const many = (n: number, from = NOW) => Array.from({ length: n }, (_, i) => t(`p${i}`, new Date(from - (i + 1) * MINUTE).toISOString()));
  const meta = (s: ReturnType<typeof setup>) => JSON.parse(s.storage.data.get(CATALOG_KEY + '.meta')!) as Record<string, unknown>;

  it('first launch reads it all and persists it', async () => {
    const s = setup();
    expect(s.cat.status.value).toBe('idle');
    const p = s.cat.refresh();
    expect(s.cat.status.value).toBe('loading');
    await p;
    await settle();
    expect(s.calls).toEqual([null]);
    expect(s.cat.status.value).toBe('ready');
    expect(s.cat.complete.value).toBe(true);
    expect(s.ids()).toEqual(['c', 'b', 'a']);
    const saved = JSON.parse(s.storage.data.get(CATALOG_KEY)!);
    expect(saved.v).toBe(1);
    expect(saved.tracks).toHaveLength(3);
    expect(meta(s)).toEqual({ fullAt: NOW, recentAt: NOW, checkedAt: NOW, whole: null });
  });

  it('a first load shows the newest page at once and reads the rest in the background, a part at a time', async () => {
    const s = setup({ tracks: many(PAGE * (PAGES_AT_ONCE + 3)) });
    s.hold();
    await s.cat.refresh();
    expect(s.cat.status.value).toBe('ready');
    expect(s.ids()).toHaveLength(PAGE);
    expect(s.cat.complete.value).toBe(false);
    s.release();
    await settle();
    expect(s.ids()).toHaveLength(PAGE * (PAGES_AT_ONCE + 3));
    expect(s.cat.complete.value).toBe(true);
    // Only the first page is one somebody waits for; none is read twice.
    expect(s.urgent.filter(Boolean)).toHaveLength(1);
    expect(new Set(s.calls).size).toBe(s.calls.length);
    expect(s.calls).toHaveLength(PAGES_AT_ONCE + 3);
  });

  it('a pull while the whole list is being read waits only for the newest posts', async () => {
    const list = many(PAGE * 4);
    const s = setup({ tracks: list });
    s.hold();
    await s.cat.refresh();
    s.setServer([t('new', new Date(NOW).toISOString()), ...list]);
    await s.cat.refresh({ force: true });
    expect(s.ids()[0]).toBe('new');
    expect(s.ids()).toHaveLength(PAGE + 1);
    s.release();
    await settle();
    expect(s.ids()).toEqual(['new', ...list.map((x) => x.id)]);
  });

  it('a post a pull brings while the list is read again from the top stays', async () => {
    const list = many(PAGE * 4);
    const s = setup({ tracks: list });
    await s.cat.refresh();
    await settle();
    s.tick(RECENT_AFTER_MS);
    const answered = s.source.catalogPage.getMockImplementation()!;
    // The background read's first page is answered before the post is made, and arrives after it.
    let arrive = () => {};
    const late = new Promise<void>((r) => (arrive = r));
    s.source.catalogPage.mockImplementation(async (c, o) => {
      const p = await answered(c, o);
      if (!o?.urgent) await late;
      return p;
    });
    await s.cat.refresh();
    await settle();
    s.setServer([t('new', new Date(NOW + RECENT_AFTER_MS).toISOString()), ...list]);
    await s.cat.refresh({ force: true });
    expect(s.ids()[0]).toBe('new');
    arrive();
    await settle();
    expect(s.ids()).toEqual(['new', ...list.map((x) => x.id)]);
  });

  it('dedupes concurrent refreshes into one request', async () => {
    const s = setup();
    await Promise.all([s.cat.refresh(), s.cat.refresh(), s.cat.refresh({ force: true })]);
    expect(s.calls).toHaveLength(1);
  });

  it('does nothing while the cache is younger than an hour (unless forced)', async () => {
    const s = setup();
    await s.cat.refresh();
    s.tick(INCREMENTAL_AFTER_MS - 1);
    await s.cat.refresh();
    expect(s.calls).toHaveLength(1);
    await s.cat.refresh({ force: true });
    expect(s.calls).toHaveLength(2);
  });

  it("checks again when the last check is in the future (the phone's clock was ahead)", async () => {
    const s = setup();
    await s.cat.refresh();
    await settle();
    s.tick(-2 * FULL_AFTER_MS);
    s.calls.length = 0;
    await s.cat.refresh();
    await settle();
    expect(s.calls.length).toBeGreaterThan(0);
    // From then on by the right time.
    expect(meta(s).checkedAt).toBe(NOW - 2 * FULL_AFTER_MS);
  });

  it('after an hour reads only as far as the newest post it has, and merges', async () => {
    const list = many(PAGE * 4);
    const s = setup({ tracks: list });
    await s.cat.refresh();
    await settle();
    s.calls.length = 0;
    s.setServer([
      ...many(PAGE + 10, NOW + INCREMENTAL_AFTER_MS)
        .map((x) => ({ ...x, id: 'n' + x.id }))
        .filter((x) => x.createdAt > list[0].createdAt),
      ...list,
    ]);
    s.tick(INCREMENTAL_AFTER_MS);
    await s.cat.refresh();
    await settle();
    expect(s.calls).toHaveLength(2);
    expect(s.ids()).toHaveLength(PAGE * 5 + 10);
    expect(new Set(s.ids()).size).toBe(PAGE * 5 + 10);
  });

  it('a top-up that fails part-way leaves no gap: the next one brings all the new posts', async () => {
    const list = many(PAGE * 2);
    const s = setup({ tracks: list });
    await s.cat.refresh();
    await settle();
    const newer = many(PAGE + 5, NOW + INCREMENTAL_AFTER_MS).map((x) => ({ ...x, id: 'n' + x.id }));
    s.setServer([...newer, ...list]);
    s.tick(INCREMENTAL_AFTER_MS);
    s.setFail((c) => (c ? new Error('500') : null));
    await s.cat.refresh({ force: true });
    expect(s.cat.error.value).not.toBeNull();
    expect(s.ids()).toEqual(list.map((x) => x.id));
    s.setFail(null);
    await s.cat.refresh({ force: true });
    expect(s.ids()).toEqual([...newer, ...list].map((x) => x.id));
  });

  it('after a day reads the last 30 days again: save counts change, deleted posts go, older ones stay', async () => {
    const old = t('old', new Date(NOW - 60 * 24 * 3600_000).toISOString());
    const s = setup({ tracks: [old, t('a', D(1)), t('b', D(2)), t('c', D(3))] });
    await s.cat.refresh();
    await settle();
    s.setServer([old, t('a', D(1), { saves: 9 }), t('d', D(4))]); // b and c (the newest) deleted
    s.tick(RECENT_AFTER_MS);
    await s.cat.refresh();
    await settle();
    expect(s.ids()).toEqual(['d', 'a', 'old']);
    expect(s.cat.all.value[1].saves).toBe(9);
    expect(meta(s)).toMatchObject({ fullAt: NOW, recentAt: NOW + RECENT_AFTER_MS });
  });

  it('the daily read stops at 30 days; the weekly one goes to the end', async () => {
    const days = Array.from({ length: PAGE * 6 }, (_, i) => t(`p${i}`, new Date(NOW - (i + 1) * 12 * 3600_000).toISOString()));
    const s = setup({ tracks: days });
    await s.cat.refresh();
    await settle();
    s.calls.length = 0;
    s.tick(RECENT_AFTER_MS);
    await s.cat.refresh();
    await settle();
    expect(s.calls).toEqual([null, null, 'p49']); // the newest, then 30 days of them
    s.calls.length = 0;
    s.tick(FULL_AFTER_MS - RECENT_AFTER_MS - INCREMENTAL_AFTER_MS);
    await s.cat.refresh();
    await settle();
    s.calls.length = 0;
    s.tick(INCREMENTAL_AFTER_MS);
    await s.cat.refresh();
    await settle();
    expect(s.calls).toHaveLength(1 + 6);
    expect(s.ids()).toHaveLength(PAGE * 6);
  });

  it('a list not opened for over a week shows at once and waits for one page, however many are new', async () => {
    const list = many(PAGE);
    const s = setup({ tracks: list });
    await s.cat.refresh();
    await settle();
    const newer = many(PAGE * 5, NOW + FULL_AFTER_MS).map((x) => ({ ...x, id: 'n' + x.id }));
    s.setServer([...newer, ...list]);
    s.tick(FULL_AFTER_MS);
    s.urgent.length = 0;
    s.hold();
    await s.cat.refresh({ force: true });
    expect(s.urgent.filter(Boolean)).toHaveLength(1);
    expect(s.ids()).toHaveLength(PAGE * 2);
    expect(s.cat.complete.value).toBe(false);
    expect(meta(s)).toMatchObject({ fullAt: 0, whole: { cursor: 'np49' } });
    s.release();
    await settle();
    expect(s.ids()).toEqual([...newer, ...list].map((x) => x.id));
  });

  it('a list that 1.8.3 saved tops up what is stale', async () => {
    const at = NOW - 2 * INCREMENTAL_AFTER_MS;
    const s = setup({ stored: { v: 1, fullAt: at, checkedAt: at, tracks: [t('a', D(1)), t('b', D(2))] }, start: NOW });
    await s.cat.refresh();
    await settle();
    expect(s.calls).toEqual([null]);
    expect(s.cat.complete.value).toBe(true);
    expect(s.ids()).toEqual(['c', 'b', 'a']);
  });

  it('a fresh cache is used as-is without any request', async () => {
    const s = setup({ stored: { v: 1, fullAt: NOW - 1000, checkedAt: NOW - 1000, tracks: [t('a', D(1))] }, start: NOW });
    await s.cat.refresh();
    await settle();
    expect(s.calls).toEqual([]);
    expect(s.cat.status.value).toBe('ready');
    expect(s.cat.tracks.value).toHaveLength(1);
  });

  it('restoreSaved() shows a saved catalog, even a stale one, without any request', async () => {
    const s = setup({ stored: { v: 1, fullAt: 1, checkedAt: 1, tracks: [t('a', D(1)), t('b', D(2))] }, start: NOW });
    await s.cat.restoreSaved();
    expect(s.calls).toEqual([]);
    expect(s.cat.status.value).toBe('ready');
    expect(s.ids()).toEqual(['b', 'a']);
    // The refresh after it reads the saved one no second time and fetches what is stale.
    await s.cat.refresh();
    expect(s.storage.get).toHaveBeenCalledTimes(2);
    expect(s.calls).toEqual([null]);
  });

  it('restoreSaved() with nothing saved stays idle (no request, no error)', async () => {
    const s = setup();
    await s.cat.restoreSaved();
    expect(s.calls).toEqual([]);
    expect(s.cat.status.value).toBe('idle');
  });

  it('ignores a corrupt or wrong-version cache', async () => {
    const s = setup({ stored: { v: 2, tracks: [t('zz', D(1))] } });
    await s.cat.refresh();
    expect(s.calls).toEqual([null]);
    expect(s.ids()).not.toContain('zz');
  });

  it('offline with no cache is an error state, and recovers on retry', async () => {
    const s = setup();
    s.setFail(Object.assign(new Error('Network unavailable'), { offline: true }));
    await s.cat.refresh();
    expect(s.cat.status.value).toBe('error');
    expect(s.cat.error.value).toEqual({ message: 'Network unavailable', offline: true });
    s.setFail(null);
    await s.cat.refresh();
    expect(s.cat.status.value).toBe('ready');
    expect(s.cat.error.value).toBeNull();
  });

  it('a failure while the device is offline counts as offline, whatever the error says', async () => {
    const { online } = await import('../core/network');
    const s = setup();
    s.setFail(new Error('Failed to fetch'));
    online.value = false;
    try {
      await s.cat.refresh();
    } finally {
      online.value = true;
    }
    expect(s.cat.error.value).toEqual({ message: 'Failed to fetch', offline: true });
    // Online, the same failure is an error, not "offline".
    await s.cat.refresh();
    expect(s.cat.error.value?.offline).toBe(false);
  });

  it('offline with a cache keeps showing the cache', async () => {
    const s = setup({ stored: { v: 1, fullAt: NOW - FULL_AFTER_MS - 1, checkedAt: 0, tracks: [t('a', D(1))] }, start: NOW });
    s.setFail(Object.assign(new Error('Network unavailable'), { offline: true }));
    await s.cat.refresh();
    expect(s.cat.status.value).toBe('ready');
    expect(s.ids()).toEqual(['a']);
    expect(s.cat.error.value?.offline).toBe(true);
  });

  it('a first load cut short goes on from there, after a restart too', async () => {
    const list = many(PAGE * (PAGES_AT_ONCE + 5));
    const s = setup({ tracks: list });
    const stopsAt = `p${PAGE * (PAGES_AT_ONCE + 2) - 1}`;
    s.setFail((c) => (c === stopsAt ? new Error('offline') : null));
    await s.cat.refresh();
    await settle();
    expect(s.cat.status.value).toBe('ready');
    expect(s.cat.error.value).toMatchObject({ message: 'offline' }); // for what isn't there yet
    expect(s.cat.complete.value).toBe(false);
    const had = s.ids().length;
    expect(had).toBe(PAGE * (PAGES_AT_ONCE + 1));
    const again = setup({ tracks: list, saved: Object.fromEntries(s.storage.data) });
    await again.cat.refresh();
    await settle();
    expect(again.calls[0]).toBe(`p${had - 1}`);
    expect(again.ids()).toEqual(list.map((x) => x.id));
    expect(again.cat.complete.value).toBe(true);
    expect(again.cat.error.value).toBeNull();
  });

  it('when the post its next page starts after is gone, the read starts over', async () => {
    const s = setup({ tracks: many(PAGE * 3) });
    s.setFail((c) => (c ? Object.assign(new Error('gone'), { status: 404 }) : null));
    await s.cat.refresh();
    await settle();
    expect(meta(s).whole).toBeNull(); // nor after a restart
    s.setFail(null);
    s.calls.length = 0;
    await s.cat.refresh();
    await settle();
    expect(s.calls).toEqual([null, 'p49', 'p99']);
    expect(s.cat.complete.value).toBe(true);
  });

  it('applies the NSFW setting without refetching', async () => {
    const s = setup({ tracks: [t('a', D(1)), t('n', D(2), { nsfw: true })] });
    await s.cat.refresh();
    expect(s.cat.tracks.value.map((x) => x.id)).toEqual(['a']);
    expect(s.cat.all.value).toHaveLength(2);
    s.setNsfw(true);
    expect(s.cat.tracks.value.map((x) => x.id)).toEqual(['n', 'a']);
    s.setNsfw(false);
    expect(s.cat.tracks.value.map((x) => x.id)).toEqual(['a']);
    expect(s.calls).toHaveLength(1);
    // NSFW posts are still cached, so turning the setting on later works offline.
    expect(JSON.parse(s.storage.data.get(CATALOG_KEY)!).tracks).toHaveLength(2);
  });
});

describe('mostSaved', () => {
  const now = Date.UTC(2026, 9, 8);
  const tracks = [
    t('old-top', '2026-08-01T00:00:00.000Z', { saves: 9 }),
    t('recent-5', D(5), { saves: 5, replies: 0 }),
    t('recent-5r', D(4), { saves: 5, replies: 3 }),
    t('recent-5n', D(6), { saves: 5, replies: 0 }),
    t('none', D(7), { saves: 0 }),
    t('missing', D(7)),
    t('jazz', D(3), { saves: 7, genre: 'jazz' }),
  ];

  it('all time: by saves, then replies, then newest; skips unsaved', () => {
    expect(mostSaved(tracks, { range: 'all', now }).map((x) => x.id)).toEqual(['old-top', 'jazz', 'recent-5r', 'recent-5n', 'recent-5']);
  });

  it('this month: only the last 30 days', () => {
    expect(mostSaved(tracks, { range: 'month', now }).map((x) => x.id)).toEqual(['jazz', 'recent-5r', 'recent-5n', 'recent-5']);
  });

  it('filters by genre', () => {
    expect(mostSaved(tracks, { range: 'all', genre: 'jazz', now }).map((x) => x.id)).toEqual(['jazz']);
  });
});

describe('genreCounts', () => {
  it('counts genres, most used first, skipping blanks', () => {
    const g = genreCounts([t('1', D(1), { genre: 'pop' }), t('2', D(1), { genre: 'rock' }), t('3', D(1), { genre: 'pop' }), t('4', D(1), { genre: '' })]);
    expect(g).toEqual([
      { name: 'pop', count: 2 },
      { name: 'rock', count: 1 },
    ]);
  });
});

describe('the catalog and the login', () => {
  const saved = { [CATALOG_KEY]: JSON.stringify({ v: 1, tracks: [t('mem', D(1))] }) };

  it('signed out: nothing is asked for, and a list still on the phone is not shown', async () => {
    const s = setup({ signedIn: false, saved });
    await s.cat.restoreSaved();
    await s.cat.refresh({ force: true });
    expect(s.calls).toEqual([]);
    expect(s.cat.all.value).toEqual([]);
    expect(s.cat.status.value).toBe('idle');
  });

  it('signing in reads it all; signing out takes it off the screen at once and off the phone', async () => {
    const s = setup({ signedIn: false });
    s.setSignedIn(true);
    await s.cat.reset();
    await settle();
    expect(s.calls).toEqual([null]);
    expect(s.ids()).toEqual(['c', 'b', 'a']);
    expect(s.storage.data.has(CATALOG_KEY)).toBe(true);
    s.setSignedIn(false);
    const out = s.cat.reset();
    expect(s.cat.all.value).toEqual([]);
    expect(s.cat.complete.value).toBe(false);
    await out;
    expect([...s.storage.data.keys()]).toEqual([]);
    expect(s.calls).toHaveLength(1);
  });

  it('a refresh asked for while a sign-in clears the old list is that same fetch', async () => {
    const s = setup({ signedIn: false, saved });
    s.setSignedIn(true);
    const into = s.cat.reset();
    expect(s.cat.status.value).toBe('loading');
    await Promise.all([into, s.cat.refresh(), s.cat.refresh()]);
    await settle();
    expect(s.calls).toHaveLength(1);
    expect(s.storage.data.has(CATALOG_KEY + '.meta')).toBe(true);
  });

  it('what is still being read at a sign-out stops, and is thrown away', async () => {
    const s = setup({ tracks: Array.from({ length: PAGE * 3 }, (_, i) => t(`p${i}`, new Date(Date.UTC(2026, 9, 7) - i * 1000).toISOString())) });
    s.hold();
    await s.cat.refresh();
    await settle();
    expect(s.calls).toHaveLength(2);
    s.setSignedIn(false);
    const reset = s.cat.reset();
    s.release();
    await reset;
    await settle();
    expect(s.calls).toHaveLength(2);
    expect(s.cat.all.value).toEqual([]);
    expect(s.storage.data.has(CATALOG_KEY)).toBe(false);
    expect(s.storage.data.has(CATALOG_KEY + '.meta')).toBe(false);
  });
});

describe('after a failure', () => {
  it('a refresh nobody asked for backs off; Retry and a pull go at once', async () => {
    const s = setup();
    s.setFail(new Error('500'));
    await s.cat.refresh({ auto: true });
    // "Connected" reported every second for a minute: at once, then after 2, 4, 8, 16 and 32 s.
    for (let i = 0; i < 60; i++) {
      await s.cat.refresh({ auto: true });
      s.tick(1000);
    }
    expect(s.calls).toHaveLength(6);
    await s.cat.refresh();
    await s.cat.refresh({ force: true });
    expect(s.calls).toHaveLength(8);
    s.setFail(null);
    await s.cat.refresh();
    expect(s.cat.status.value).toBe('ready');
  });
});

describe('saving', () => {
  it('writes the tracks only when they changed; the times go to the meta key', async () => {
    const s = setup();
    await s.cat.refresh();
    const trackWrites = () => s.storage.set.mock.calls.filter((c) => c[0] === CATALOG_KEY).length;
    expect(trackWrites()).toBe(1);
    expect(JSON.parse(s.storage.data.get(CATALOG_KEY)!)).toEqual({ v: 1, tracks: expect.any(Array) });
    expect(Object.keys(JSON.parse(s.storage.data.get(CATALOG_KEY + '.meta')!) as object)).toEqual(['fullAt', 'recentAt', 'checkedAt', 'whole']);
    s.tick(INCREMENTAL_AFTER_MS + 1);
    await s.cat.refresh(); // nothing new
    expect(trackWrites()).toBe(1);
    s.setServer([t('a', D(1)), t('b', D(2)), t('c', D(3)), t('d', D(4))]);
    s.tick(INCREMENTAL_AFTER_MS + 1);
    await s.cat.refresh();
    expect(trackWrites()).toBe(2);
  });

  /** A list longer than one save, its newest page saved already, and a way to make saving the tracks fail or wait. */
  async function firstPageSaved() {
    const list = Array.from({ length: PAGE * (PAGES_AT_ONCE + 5) }, (_, i) => t(`p${i}`, new Date(Date.UTC(2026, 9, 7) - i * 1000).toISOString()));
    const s = setup({ tracks: list });
    s.hold();
    await s.cat.refresh();
    await settle();
    const setTracks = (job: (write: () => void) => Promise<void>) =>
      s.storage.set.mockImplementation(async (k, v) => {
        const write = () => void s.storage.data.set(k, v);
        await (k === CATALOG_KEY ? job(write) : write());
      });
    return { ...s, list, setTracks, meta: () => s.storage.data.get(CATALOG_KEY + '.meta') };
  }

  it("tracks a full phone couldn't save are read again after a restart: how far the list goes is saved only with them", async () => {
    const s = await firstPageSaved();
    s.setTracks(() => Promise.reject(new Error('full')));
    s.release();
    await settle();
    expect(s.ids()).toHaveLength(s.list.length);
    const again = setup({ tracks: s.list, saved: Object.fromEntries(s.storage.data) });
    await again.cat.refresh();
    await settle();
    expect(again.ids()).toEqual(s.list.map((x) => x.id));
  });

  it('tracks that were not saved are saved with the next check, also when it finds nothing new', async () => {
    const s = await firstPageSaved();
    s.setTracks(() => Promise.reject(new Error('full')));
    s.release();
    await settle();
    s.setTracks(async (write) => write());
    await s.cat.refresh({ force: true });
    await settle();
    expect((JSON.parse(s.storage.data.get(CATALOG_KEY)!) as { tracks: Track[] }).tracks).toHaveLength(s.list.length);
    expect(JSON.parse(s.meta()!)).toMatchObject({ fullAt: expect.any(Number), whole: null });
  });

  it('a check that finds nothing new while the tracks are still being saved waits for them; a sign-out then leaves nothing', async () => {
    const s = await firstPageSaved();
    const before = s.meta();
    let saved = () => {};
    s.setTracks(() => new Promise<void>((r) => (saved = r)));
    s.release();
    await settle();
    await s.cat.refresh({ force: true });
    await settle();
    expect(s.meta()).toBe(before);
    s.setSignedIn(false);
    await s.cat.reset();
    saved();
    await settle();
    expect(s.meta()).toBeUndefined();
  });

  it("the app's storage says so when a track list isn't saved", async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => null,
      removeItem: () => {},
      setItem: () => {
        throw new Error('full');
      },
    });
    await expect(catalogStorage.set(CATALOG_KEY, 'x')).rejects.toThrow();
    vi.unstubAllGlobals();
  });
});
