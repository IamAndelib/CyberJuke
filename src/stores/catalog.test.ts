import { signal } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import type { Track } from '../data/model';
import type { CatalogLoad } from '../data/source';

vi.mock('@capacitor/preferences', () => ({
  Preferences: { get: async () => ({ value: null }), set: async () => {} },
}));

const { CATALOG_FORMAT, CATALOG_KEY, FULL_AFTER_MS, INCREMENTAL_AFTER_MS, createCatalog, genreCounts, mergeById, mostSaved } = await import('./catalog');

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

function setup(opts: { tracks?: Track[]; stored?: object; nsfw?: boolean; start?: number } = {}) {
  let clock = opts.start ?? Date.UTC(2026, 9, 8);
  let server = opts.tracks ?? [t('a', D(1)), t('b', D(2)), t('c', D(3))];
  const calls: (Date | undefined)[] = [];
  let fail: Error | null = null;
  const source = {
    catalog: vi.fn(async (since?: Date) => {
      calls.push(since);
      await Promise.resolve();
      if (fail) throw fail;
      return server.filter((x) => !since || new Date(x.createdAt) > since);
    }),
  };
  const storage = memStorage(opts.stored ? { [CATALOG_KEY]: JSON.stringify(opts.stored) } : {});
  const nsfw = signal(opts.nsfw ?? false);
  const cat = createCatalog({ source, storage, showNsfw: () => nsfw.value, signedIn: () => true, now: () => clock });
  return {
    cat,
    source,
    storage,
    calls,
    tick: (ms: number) => (clock += ms),
    setServer: (x: Track[]) => (server = x),
    setFail: (e: Error | null) => (fail = e),
    setNsfw: (v: boolean) => (nsfw.value = v),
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
  it('first launch does one full fetch and persists it', async () => {
    const s = setup();
    expect(s.cat.status.value).toBe('idle');
    const p = s.cat.refresh();
    expect(s.cat.status.value).toBe('loading');
    await p;
    expect(s.calls).toEqual([undefined]);
    expect(s.cat.status.value).toBe('ready');
    expect(s.cat.tracks.value.map((x) => x.id)).toEqual(['c', 'b', 'a']);
    const saved = JSON.parse(s.storage.data.get(CATALOG_KEY)!);
    expect(saved.v).toBe(1);
    expect(saved.tracks).toHaveLength(3);
    expect(saved.fullAt).toBe(saved.checkedAt);
  });

  it('dedupes concurrent refreshes into one request', async () => {
    const s = setup();
    await Promise.all([s.cat.refresh(), s.cat.refresh(), s.cat.refresh({ force: true })]);
    expect(s.source.catalog).toHaveBeenCalledTimes(1);
  });

  it('does nothing while the cache is younger than an hour (unless forced)', async () => {
    const s = setup();
    await s.cat.refresh();
    s.tick(INCREMENTAL_AFTER_MS - 1);
    await s.cat.refresh();
    expect(s.source.catalog).toHaveBeenCalledTimes(1);
    await s.cat.refresh({ force: true });
    expect(s.source.catalog).toHaveBeenCalledTimes(2);
    expect(s.calls[1]).toEqual(new Date(D(3)));
  });

  it('after an hour fetches only newer posts and merges them', async () => {
    const s = setup();
    await s.cat.refresh();
    s.setServer([t('a', D(1)), t('b', D(2)), t('c', D(3)), t('d', D(4)), t('e', D(5))]);
    s.tick(INCREMENTAL_AFTER_MS);
    await s.cat.refresh();
    expect(s.calls[1]).toEqual(new Date(D(3)));
    expect(s.cat.tracks.value.map((x) => x.id)).toEqual(['e', 'd', 'c', 'b', 'a']);
  });

  it('incremental overlap is deduped', async () => {
    const s = setup();
    await s.cat.refresh();
    // A source that ignores `since` must not create duplicates.
    s.source.catalog.mockImplementationOnce(async () => [t('c', D(3), { saves: 2 }), t('d', D(4))]);
    s.tick(INCREMENTAL_AFTER_MS);
    await s.cat.refresh();
    expect(s.cat.tracks.value.map((x) => x.id)).toEqual(['d', 'c', 'b', 'a']);
    expect(s.cat.tracks.value[1].saves).toBe(2);
  });

  it('after 24 hours does a full refetch that drops deleted posts', async () => {
    const s = setup();
    await s.cat.refresh();
    s.setServer([t('a', D(1), { saves: 9 }), t('c', D(3)), t('d', D(4))]); // b deleted
    s.tick(FULL_AFTER_MS);
    await s.cat.refresh();
    expect(s.calls[1]).toBeUndefined();
    expect(s.cat.tracks.value.map((x) => x.id)).toEqual(['d', 'c', 'a']);
    expect(s.cat.tracks.value[2].saves).toBe(9);
  });

  it('restores from storage and only tops up what is stale', async () => {
    const now = Date.UTC(2026, 9, 8);
    const stored = {
      v: 1,
      fmt: CATALOG_FORMAT,
      fullAt: now - 2 * INCREMENTAL_AFTER_MS,
      checkedAt: now - 2 * INCREMENTAL_AFTER_MS,
      tracks: [t('a', D(1)), t('b', D(2))],
    };
    const s = setup({ stored, start: now });
    await s.cat.refresh();
    expect(s.calls).toEqual([new Date(D(2))]);
    expect(s.cat.tracks.value.map((x) => x.id)).toEqual(['c', 'b', 'a']);
  });

  it('a catalog saved in an older format is refetched in full once, whatever its age', async () => {
    // 1.2.0 saved no MP3 posts and no format; an incremental fetch only brings posts newer than
    // its newest one, so an older MP3 post would stay missing until the 24-hour refetch.
    const now = Date.UTC(2026, 9, 8);
    const old = { fullAt: now - 2 * INCREMENTAL_AFTER_MS, checkedAt: now - 2 * INCREMENTAL_AFTER_MS };
    const mp3 = t('m', D(1), { ytId: '', mp3: 'https://latex.gg/share/IZq8cMcx.mp3' });
    const s = setup({ tracks: [mp3, t('b', D(2)), t('c', D(3))], start: now });
    s.storage.data.set(CATALOG_KEY, JSON.stringify({ v: 1, tracks: [t('b', D(2)), t('c', D(3))] }));
    s.storage.data.set(CATALOG_KEY + '.meta', JSON.stringify(old));
    await s.cat.restoreSaved();
    expect(s.cat.tracks.value.map((x) => x.id)).toEqual(['c', 'b']); // shown at once, as saved
    await s.cat.refresh();
    expect(s.calls).toEqual([undefined]);
    expect(s.cat.tracks.value.map((x) => x.id)).toEqual(['c', 'b', 'm']);
    expect(JSON.parse(s.storage.data.get(CATALOG_KEY + '.meta')!).fmt).toBe(CATALOG_FORMAT);
    // Then the usual rules: nothing within the hour, an incremental fetch after it.
    s.tick(INCREMENTAL_AFTER_MS - 1);
    await s.cat.refresh();
    expect(s.calls).toHaveLength(1);
    s.tick(1);
    await s.cat.refresh();
    expect(s.calls[1]).toEqual(new Date(D(3)));
  });

  it('a fresh cache is used as-is without any request', async () => {
    const now = Date.UTC(2026, 9, 8);
    const s = setup({ stored: { v: 1, fmt: CATALOG_FORMAT, fullAt: now - 1000, checkedAt: now - 1000, tracks: [t('a', D(1))] }, start: now });
    await s.cat.refresh();
    expect(s.source.catalog).not.toHaveBeenCalled();
    expect(s.cat.status.value).toBe('ready');
    expect(s.cat.tracks.value).toHaveLength(1);
  });

  it('restoreSaved() shows a saved catalog, even a stale one, without any request', async () => {
    const now = Date.UTC(2026, 9, 8);
    const s = setup({
      stored: { v: 1, fullAt: now - 2 * FULL_AFTER_MS, checkedAt: now - 2 * FULL_AFTER_MS, tracks: [t('a', D(1)), t('b', D(2))] },
      start: now,
    });
    await s.cat.restoreSaved();
    expect(s.source.catalog).not.toHaveBeenCalled();
    expect(s.cat.status.value).toBe('ready');
    expect(s.cat.tracks.value.map((x) => x.id)).toEqual(['b', 'a']);
    // The refresh after it reads nothing twice and fetches what is stale.
    await s.cat.refresh();
    expect(s.storage.get).toHaveBeenCalledTimes(2);
    expect(s.calls).toEqual([undefined]);
  });

  it('restoreSaved() with nothing saved stays idle (no request, no error)', async () => {
    const s = setup();
    await s.cat.restoreSaved();
    expect(s.source.catalog).not.toHaveBeenCalled();
    expect(s.cat.status.value).toBe('idle');
  });

  it('ignores a corrupt or wrong-version cache', async () => {
    const s = setup({ stored: { v: 2, tracks: [t('zz', D(1))] } });
    await s.cat.refresh();
    expect(s.calls).toEqual([undefined]);
    expect(s.cat.tracks.value.map((x) => x.id)).not.toContain('zz');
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
    const now = Date.UTC(2026, 9, 8);
    const s = setup({ stored: { v: 1, fullAt: now - FULL_AFTER_MS - 1, checkedAt: 0, tracks: [t('a', D(1))] }, start: now });
    s.setFail(Object.assign(new Error('Network unavailable'), { offline: true }));
    await s.cat.refresh();
    expect(s.cat.status.value).toBe('ready');
    expect(s.cat.tracks.value.map((x) => x.id)).toEqual(['a']);
    expect(s.cat.error.value?.offline).toBe(true);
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
    expect(s.source.catalog).toHaveBeenCalledTimes(1);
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
  function signedSetup(initialSignedIn: boolean, stored: Record<string, string> = {}) {
    let signedIn = initialSignedIn;
    const storage = memStorage(stored);
    let release: (() => void) | null = null;
    let hold = false;
    const source = {
      catalog: vi.fn(async (_since?: Date, _load?: CatalogLoad) => {
        if (hold) await new Promise<void>((r) => (release = r));
        return [t('pub', D(1)), t('mem', D(2), { membersOnly: true })];
      }),
    };
    const cat = createCatalog({ source, storage, showNsfw: () => false, now: () => Date.UTC(2026, 9, 8), signedIn: () => signedIn });
    return {
      cat,
      storage,
      source,
      setSignedIn: (v: boolean) => (signedIn = v),
      hold: () => (hold = true),
      release: () => {
        hold = false;
        release?.();
      },
    };
  }

  it('signed out: nothing is asked for, and a list still on the phone is not shown', async () => {
    const s = signedSetup(false, { [CATALOG_KEY]: JSON.stringify({ v: 1, tracks: [t('mem', D(1))] }) });
    await s.cat.restoreSaved();
    await s.cat.refresh({ force: true });
    expect(s.source.catalog).not.toHaveBeenCalled();
    expect(s.cat.all.value).toEqual([]);
    expect(s.cat.status.value).toBe('idle');
  });

  it('signing in fetches it in full; signing out takes it off the screen at once and off the phone', async () => {
    const s = signedSetup(false);
    s.setSignedIn(true);
    await s.cat.reset();
    expect(s.source.catalog).toHaveBeenCalledTimes(1);
    expect(s.source.catalog.mock.calls[0][0]).toBeUndefined(); // in full
    expect(s.cat.all.value.map((x) => x.id)).toEqual(['mem', 'pub']);
    expect(s.storage.data.has(CATALOG_KEY)).toBe(true);
    s.setSignedIn(false);
    const out = s.cat.reset();
    expect(s.cat.all.value).toEqual([]);
    await out;
    expect([...s.storage.data.keys()]).toEqual([]);
    expect(s.source.catalog).toHaveBeenCalledTimes(1);
  });

  it('settled: waits while a sign-in loads its catalog, and only then', async () => {
    const s = signedSetup(true);
    await s.cat.settled(); // starts nothing
    expect(s.source.catalog).not.toHaveBeenCalled();
    s.hold();
    const into = s.cat.reset();
    let done = false;
    void s.cat.settled().then(() => (done = true));
    await new Promise((r) => setTimeout(r, 0));
    expect(done).toBe(false);
    s.release();
    await into;
    await Promise.resolve();
    expect(done).toBe(true);
  });

  it('a full fetch that fails goes on from where it stopped; a sign-out forgets that, and stops one under way', async () => {
    const s = signedSetup(true);
    const loads: CatalogLoad[] = [];
    s.source.catalog.mockImplementation(async (_since, load) => {
      loads.push(load!);
      load!.cursor = 'p50';
      throw new Error('offline');
    });
    await s.cat.refresh();
    await s.cat.refresh();
    expect(loads[1]).toBe(loads[0]);
    await s.cat.reset();
    expect(loads[0].signal!.aborted).toBe(true);
    expect(loads[2]).not.toBe(loads[0]);
    expect(loads[2].signal!.aborted).toBe(false);
  });

  it('a fetch still running at a sign-out is thrown away', async () => {
    const s = signedSetup(true);
    s.hold();
    const old = s.cat.refresh();
    await new Promise((r) => setTimeout(r, 0));
    s.setSignedIn(false);
    const reset = s.cat.reset();
    s.release();
    await Promise.all([old, reset]);
    expect(s.cat.all.value).toEqual([]);
    expect(s.storage.data.has(CATALOG_KEY)).toBe(false);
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
    expect(JSON.parse(s.storage.data.get(CATALOG_KEY + '.meta')!)).toEqual({ fullAt: expect.any(Number), checkedAt: expect.any(Number), fmt: CATALOG_FORMAT });
    s.tick(INCREMENTAL_AFTER_MS + 1);
    await s.cat.refresh(); // nothing new
    expect(trackWrites()).toBe(1);
    s.setServer([t('a', D(1)), t('b', D(2)), t('c', D(3)), t('d', D(4))]);
    s.tick(INCREMENTAL_AFTER_MS + 1);
    await s.cat.refresh();
    expect(trackWrites()).toBe(2);
  });
});
