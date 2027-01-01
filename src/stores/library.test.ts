import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: async ({ key }: { key: string }) => ({ value: store.get(key) ?? null }),
    set: async ({ key, value }: { key: string; value: string }) => void store.set(key, value),
    remove: async ({ key }: { key: string }) => void store.delete(key),
  },
}));

// The browser fallback for files: localStorage, here a Map.
const files = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => files.get(k) ?? null,
  setItem: (k: string, v: string) => void files.set(k, v),
  removeItem: (k: string) => void files.delete(k),
};
const HISTORY_FILE = 'cyberjuke.file:data/cyberjuke/history.json';
const LIKED_FILE = 'cyberjuke.file:data/cyberjuke/liked.json';

const lib = await import('./library');
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  store.clear();
  files.clear();
});

describe('theme migration', () => {
  it('keeps valid themes and resets unknown ones', async () => {
    store.set('settings', JSON.stringify({ theme: 'vt320' }));
    await lib.loadLibrary();
    expect(lib.settings.value.theme).toBe('vt320');
    store.set('settings', JSON.stringify({ theme: 'nope' }));
    await lib.loadLibrary();
    expect(lib.settings.value.theme).toBe('dark');
  });

  it('turns a saved High (the old default) into Auto once, and saves it', async () => {
    store.set('settings', JSON.stringify({ theme: 'dark', quality: 'high' }));
    await lib.loadLibrary();
    expect(lib.settings.value.quality).toBe('auto');
    expect(lib.settings.value.version).toBe(lib.SETTINGS_VERSION);
    await flush();
    expect(JSON.parse(store.get('settings')!)).toMatchObject({ quality: 'auto', version: lib.SETTINGS_VERSION });
    // Once: High chosen after the upgrade stays High.
    lib.updateSettings({ quality: 'high' });
    await flush();
    await lib.loadLibrary();
    expect(lib.settings.value.quality).toBe('high');
  });

  it('checks for updates only when turned on: off by default, and turned off once for an older install', async () => {
    // A fresh install: off.
    await lib.loadLibrary();
    expect(lib.settings.value.checkUpdates).toBe(false);
    // Saved before it was opt-in, "on" can't be told from the old default: off, once, and saved.
    store.set('settings', JSON.stringify({ theme: 'dark', checkUpdates: true, version: 2 }));
    await lib.loadLibrary();
    expect(lib.settings.value.checkUpdates).toBe(false);
    await flush();
    expect(JSON.parse(store.get('settings')!)).toMatchObject({ checkUpdates: false, version: lib.SETTINGS_VERSION });
    // Turned on since: it stays on.
    lib.updateSettings({ checkUpdates: true });
    await flush();
    await lib.loadLibrary();
    expect(lib.settings.value.checkUpdates).toBe(true);
    // Anything but true is off.
    store.set('settings', JSON.stringify({ checkUpdates: 'yes', version: lib.SETTINGS_VERSION }));
    await lib.loadLibrary();
    expect(lib.settings.value.checkUpdates).toBe(false);
  });

  it('keeps a saved Low through the upgrade', async () => {
    store.set('settings', JSON.stringify({ theme: 'dark', quality: 'low' }));
    await lib.loadLibrary();
    expect(lib.settings.value.quality).toBe('low');
    await flush();
    expect(JSON.parse(store.get('settings')!)).toMatchObject({ quality: 'low', version: lib.SETTINGS_VERSION });
  });

  it('defaults to Auto, and an unknown quality falls back to it', async () => {
    await lib.loadLibrary();
    expect(lib.settings.value.quality).toBe('auto');
    // Nothing saved yet: nothing to migrate, nothing written.
    await flush();
    expect(store.has('settings')).toBe(false);
    store.set('settings', JSON.stringify({ quality: 'ultra', version: 2 }));
    await lib.loadLibrary();
    expect(lib.settings.value.quality).toBe('auto');
    expect(lib.QUALITIES).toEqual(['auto', 'high', 'low']);
  });

  it('lists Brutalist and not GRiD', () => {
    expect(lib.THEMES).toContain('brutalist');
    expect(lib.THEMES as readonly string[]).not.toContain('grid');
    expect(lib.THEME_LABELS.brutalist).toBe('Brutalist');
  });
});

describe('favorite genres', () => {
  it('toggles, keeps insertion order and persists under favGenres', async () => {
    await lib.loadLibrary();
    expect(lib.favoriteGenres.value).toEqual([]);
    expect(lib.favGenres.toggle('jazz')).toBe(true);
    expect(lib.favGenres.toggle('city pop')).toBe(true);
    expect(lib.favGenres.toggle('ambient')).toBe(true);
    expect(lib.favoriteGenres.value).toEqual(['jazz', 'city pop', 'ambient']);
    expect(lib.favGenres.is('city pop')).toBe(true);
    expect(lib.favGenres.toggle('city pop')).toBe(false);
    expect(lib.favGenres.is('city pop')).toBe(false);
    expect(lib.favoriteGenres.value).toEqual(['jazz', 'ambient']);
    await flush();
    expect(JSON.parse(store.get('favGenres')!)).toEqual(['jazz', 'ambient']);
  });

  it('loads saved favorites, dropping junk and duplicates', async () => {
    store.set('favGenres', JSON.stringify(['rock', 3, '', 'rock', 'folk', null]));
    await lib.loadLibrary();
    expect(lib.favoriteGenres.value).toEqual(['rock', 'folk']);
    store.set('favGenres', '{"not":"an array"}');
    await lib.loadLibrary();
    expect(lib.favoriteGenres.value).toEqual([]);
  });
});

describe('favorite artists', () => {
  it('toggles by normalized name, keeps insertion order and persists under favArtists', async () => {
    await lib.loadLibrary();
    expect(lib.favoriteArtists.value).toEqual([]);
    expect(lib.favArtists.toggle('Björk')).toBe(true);
    expect(lib.favArtists.toggle('The Jesus and Mary Chain')).toBe(true);
    expect(lib.favArtists.is('bjork')).toBe(true);
    expect(lib.favoriteArtists.value).toEqual(['Björk', 'The Jesus and Mary Chain']);
    expect(lib.favArtists.toggle('BJORK')).toBe(false);
    expect(lib.favoriteArtists.value).toEqual(['The Jesus and Mary Chain']);
    await flush();
    expect(JSON.parse(store.get('favArtists')!)).toEqual(['The Jesus and Mary Chain']);
  });

  it('loads saved favorites, dropping junk and duplicate spellings', async () => {
    store.set('favArtists', JSON.stringify(['Björk', 'bjork', 7, '', 'Aphex Twin']));
    await lib.loadLibrary();
    expect(lib.favoriteArtists.value).toEqual(['Björk', 'Aphex Twin']);
  });
});

describe('check interval setting', () => {
  it('defaults to 15 minutes, keeps valid choices and resets junk', async () => {
    await lib.loadLibrary();
    expect(lib.settings.value.checkEvery).toBe(15);
    lib.updateSettings({ checkEvery: 0 });
    await flush();
    await lib.loadLibrary();
    expect(lib.settings.value.checkEvery).toBe(0);
    store.set('settings', JSON.stringify({ checkEvery: 7 }));
    await lib.loadLibrary();
    expect(lib.settings.value.checkEvery).toBe(15);
    expect(lib.CHECK_EVERY_OPTIONS).toEqual([5, 15, 30, 60, 0]);
  });
});

describe('listening cache setting', () => {
  it('is 256 MB unless one of the sizes was chosen, and keeps a choice', async () => {
    expect(lib.CACHE_SIZES).toEqual([128, 256, 512]);
    await lib.loadLibrary();
    expect(lib.settings.value.cacheMb).toBe(256);
    // Saved before the setting existed (an older version): the default, nothing else changes.
    store.set('settings', JSON.stringify({ theme: 'vt320', quality: 'low', version: 2 }));
    await lib.loadLibrary();
    expect(lib.settings.value).toMatchObject({ cacheMb: 256, theme: 'vt320', quality: 'low' });
    lib.updateSettings({ cacheMb: 512 });
    await flush();
    expect(JSON.parse(store.get('settings')!)).toMatchObject({ cacheMb: 512 });
    await lib.loadLibrary();
    expect(lib.settings.value.cacheMb).toBe(512);
    for (const junk of [1024, '256', null, -1]) {
      store.set('settings', JSON.stringify({ cacheMb: junk, version: 2 }));
      await lib.loadLibrary();
      expect(lib.settings.value.cacheMb).toBe(256);
    }
  });
});

describe('crossfade setting', () => {
  it('is Off unless one of the lengths was chosen, and keeps a choice', async () => {
    expect(lib.CROSSFADES).toEqual([0, 3000, 6000, 10000]);
    await lib.loadLibrary();
    expect(lib.settings.value.crossfadeMs).toBe(0);
    // Saved before the setting existed: Off, nothing else changes.
    store.set('settings', JSON.stringify({ theme: 'vt320', quality: 'low', cacheMb: 512, version: 2 }));
    await lib.loadLibrary();
    expect(lib.settings.value).toMatchObject({ crossfadeMs: 0, theme: 'vt320', quality: 'low', cacheMb: 512 });
    lib.updateSettings({ crossfadeMs: 6000 });
    await flush();
    expect(JSON.parse(store.get('settings')!)).toMatchObject({ crossfadeMs: 6000 });
    await lib.loadLibrary();
    expect(lib.settings.value.crossfadeMs).toBe(6000);
    for (const junk of [5000, '3000', 3, null, -1, 10001]) {
      store.set('settings', JSON.stringify({ crossfadeMs: junk, version: 2 }));
      await lib.loadLibrary();
      expect(lib.settings.value.crossfadeMs).toBe(0);
    }
  });
});

describe('gapless setting', () => {
  it('is on unless turned off, also in settings saved before it existed, and keeps off', async () => {
    await lib.loadLibrary();
    expect(lib.settings.value.gapless).toBe(true);
    // Saved before the setting existed: on, nothing else changes.
    store.set('settings', JSON.stringify({ theme: 'vt320', quality: 'low', crossfadeMs: 3000, version: 2 }));
    await lib.loadLibrary();
    expect(lib.settings.value).toMatchObject({ gapless: true, theme: 'vt320', quality: 'low', crossfadeMs: 3000 });
    lib.updateSettings({ gapless: false });
    await flush();
    expect(JSON.parse(store.get('settings')!)).toMatchObject({ gapless: false });
    await lib.loadLibrary();
    expect(lib.settings.value.gapless).toBe(false);
    // Only a saved false turns it off.
    for (const junk of ['false', 0, null, 'no']) {
      store.set('settings', JSON.stringify({ gapless: junk, version: 2 }));
      await lib.loadLibrary();
      expect(lib.settings.value.gapless).toBe(true);
    }
  });
});

describe('normalise volume setting', () => {
  it('is off unless turned on, also in settings saved before it existed, and keeps on', async () => {
    store.set('settings', JSON.stringify({ theme: 'vt320', gapless: false, version: 3 }));
    await lib.loadLibrary();
    expect(lib.settings.value).toMatchObject({ normalise: false, theme: 'vt320', gapless: false });
    lib.updateSettings({ normalise: true });
    await flush();
    await lib.loadLibrary();
    expect(lib.settings.value.normalise).toBe(true);
    // Only a saved true turns it on.
    for (const junk of ['true', 1, null, 'yes']) {
      store.set('settings', JSON.stringify({ normalise: junk, version: 3 }));
      await lib.loadLibrary();
      expect(lib.settings.value.normalise).toBe(false);
    }
  });
});

describe('download using mobile data setting', () => {
  it('is off unless turned on, also in settings saved before it existed, and keeps on', async () => {
    await lib.loadLibrary();
    expect(lib.settings.value.downloadOnMobileData).toBe(false);
    store.set('settings', JSON.stringify({ theme: 'vt320', gapless: false, version: 3 }));
    await lib.loadLibrary();
    expect(lib.settings.value).toMatchObject({ downloadOnMobileData: false, theme: 'vt320', gapless: false });
    lib.updateSettings({ downloadOnMobileData: true });
    await flush();
    expect(JSON.parse(store.get('settings')!)).toMatchObject({ downloadOnMobileData: true });
    await lib.loadLibrary();
    expect(lib.settings.value.downloadOnMobileData).toBe(true);
    // Only a saved true turns it on.
    for (const junk of ['true', 1, null, 'yes']) {
      store.set('settings', JSON.stringify({ downloadOnMobileData: junk, version: 3 }));
      await lib.loadLibrary();
      expect(lib.settings.value.downloadOnMobileData).toBe(false);
    }
  });
});

describe('Queued by you folded', () => {
  it('is open unless folded, and stays as it was left', async () => {
    store.set('settings', JSON.stringify({ theme: 'vt320', version: 3 }));
    await lib.loadLibrary();
    expect(lib.settings.value.queueFolded).toBe(false);
    lib.updateSettings({ queueFolded: true });
    await flush();
    await lib.loadLibrary();
    expect(lib.settings.value.queueFolded).toBe(true);
    store.set('settings', JSON.stringify({ queueFolded: 'yes', version: 3 }));
    await lib.loadLibrary();
    expect(lib.settings.value.queueFolded).toBe(false);
  });
});

describe('local music settings', () => {
  it('is off and shows songs unless chosen, also in settings saved before them; only a known view is kept', async () => {
    store.set('settings', JSON.stringify({ theme: 'vt320', version: 3 }));
    await lib.loadLibrary();
    expect(lib.settings.value).toMatchObject({ localMusic: false, localView: 'songs' });
    lib.updateSettings({ localMusic: true, localView: 'albums' });
    await flush();
    await lib.loadLibrary();
    expect(lib.settings.value).toMatchObject({ localMusic: true, localView: 'albums' });
    store.set('settings', JSON.stringify({ localMusic: 'yes', localView: 'year', version: 3 }));
    await lib.loadLibrary();
    expect(lib.settings.value).toMatchObject({ localMusic: false, localView: 'songs' });
  });
});

describe.each(['matchIcon', 'softColours'] as const)('%s (the theme\u2019s switches)', (key) => {
  it('is off unless chosen, also in settings saved before it; only true turns it on', async () => {
    store.set('settings', JSON.stringify({ theme: 'c64', version: 3 }));
    await lib.loadLibrary();
    expect(lib.settings.value[key]).toBe(false);
    lib.updateSettings({ [key]: true });
    await flush();
    await lib.loadLibrary();
    expect(lib.settings.value[key]).toBe(true);
    store.set('settings', JSON.stringify({ [key]: 'yes', version: 3 }));
    await lib.loadLibrary();
    expect(lib.settings.value[key]).toBe(false);
  });
});

describe('liked local songs', () => {
  const song = (id: string) => ({
    id,
    ytId: '',
    title: id,
    artist: 'A',
    genre: '',
    by: '',
    postTitle: '',
    postUrl: '',
    createdAt: '',
    nsfw: false,
    artworkUrl: '',
    source: 'local' as const,
  });

  it('show in Liked only while their file is on the phone, and are kept meanwhile', async () => {
    await lib.loadLibrary();
    const a = song('loc:00000000000000a1');
    const b = song('loc:00000000000000b2');
    lib.toggleLike(a);
    lib.toggleLike(b);
    lib.localHere.value = new Set([a.id]);
    expect(lib.likedShown.value.map((t) => t.id)).toEqual(lib.liked.value.filter((t) => t.id === a.id).map((t) => t.id));
    expect(lib.liked.value.map((t) => t.id)).toContain(b.id);
    lib.localHere.value = new Set([a.id, b.id]);
    expect(lib.likedShown.value.map((t) => t.id).sort()).toEqual([a.id, b.id].sort());
    lib.localHere.value = new Set();
  });

  it('show in Recently played only while their file is on the phone, and are kept meanwhile', async () => {
    await lib.loadLibrary();
    const a = song('loc:00000000000000c3');
    const b = song('loc:00000000000000d4');
    lib.addRecent(a);
    lib.addRecent(b);
    lib.localHere.value = new Set([a.id]);
    expect(lib.recentShown.value.map((t) => t.id)).toContain(a.id);
    expect(lib.recentShown.value.map((t) => t.id)).not.toContain(b.id);
    expect(lib.historyShown.value.map((e) => e.track.id)).not.toContain(b.id);
    expect(lib.recent.value.map((t) => t.id)).toContain(b.id);
    lib.localHere.value = new Set([a.id, b.id]);
    expect(lib.recentShown.value.map((t) => t.id)).toContain(b.id);
    lib.localHere.value = new Set();
  });
});

describe('history in the library', () => {
  const tr = (id: string, extra: Record<string, unknown> = {}) => ({
    ...extra,
    id,
    ytId: 'abcdefghij' + id.slice(-1),
    title: id,
    artist: 'A',
    genre: '',
    by: '',
    postTitle: '',
    postUrl: '',
    createdAt: '',
    nsfw: false,
    artworkUrl: '',
  });

  it('migrates the old untimed list under "recent" into the history file, keeping order', async () => {
    store.set('recent', JSON.stringify([tr('a'), tr('b'), { junk: 1 }, tr('c')]));
    await lib.loadLibrary();
    expect(lib.recent.value.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(lib.history.value.every((e) => typeof e.playedAt === 'number')).toBe(true);
    await flush();
    const saved = JSON.parse(files.get(HISTORY_FILE)!);
    expect(saved.v).toBe(3);
    expect(saved.plays.map((p: { id: string }) => p.id)).toEqual(['a', 'b', 'c']);
    expect(store.has('recent')).toBe(false);
    expect(store.has('history')).toBe(false);
  });

  it('migrates timed history from Preferences once, then reads the file', async () => {
    const now = Date.now();
    store.set(
      'history',
      JSON.stringify([
        { track: tr('a'), playedAt: now },
        { track: tr('b'), playedAt: now - 1000 },
        { track: tr('a'), playedAt: now - 86_400_000 },
      ]),
    );
    await lib.loadLibrary();
    expect(lib.history.value.map((e) => e.track.id)).toEqual(['a', 'b', 'a']);
    await flush();
    expect(store.has('history')).toBe(false);
    const saved = JSON.parse(files.get(HISTORY_FILE)!);
    // Each track stored once.
    expect(Object.keys(saved.tracks).sort()).toEqual(['a', 'b']);
    expect(saved.plays).toHaveLength(3);
    // A second start reads the file; nothing is written when nothing changed.
    const before = files.get(HISTORY_FILE);
    files.set(HISTORY_FILE, before!);
    await lib.loadLibrary();
    expect(lib.history.value.map((e) => e.track.id)).toEqual(['a', 'b', 'a']);
  });

  it('keeps Liked in its file, out of Preferences (and so out of cloud backups), moved there once', async () => {
    store.set('liked', JSON.stringify([tr('old')]));
    await lib.loadLibrary();
    expect(lib.liked.value.map((t) => t.id)).toEqual(['old']);
    await flush();
    expect(store.has('liked')).toBe(false);
    lib.toggleLike(tr('new'));
    await flush();
    expect(store.has('liked')).toBe(false);
    expect(JSON.parse(files.get(LIKED_FILE)!)).toMatchObject({ v: 2, liked: [{ id: 'new' }, { id: 'old' }] });
    await lib.loadLibrary();
    expect(lib.liked.value.map((t) => t.id)).toEqual(['new', 'old']);
  });

  it('records plays once per day and clears', async () => {
    await lib.loadLibrary();
    const day = new Date(2026, 9, 8, 12).getTime();
    lib.addRecent(tr('a'), day);
    lib.addRecent(tr('b'), day + 1000);
    lib.addRecent(tr('a'), day + 2000);
    expect(lib.history.value.map((e) => e.track.id)).toEqual(['a', 'b']);
    lib.addRecent(tr('a'), day + 86_400_000);
    expect(lib.history.value.map((e) => e.track.id)).toEqual(['a', 'a', 'b']);
    expect(lib.recent.value.map((t) => t.id)).toEqual(['a', 'b']);
    expect(lib.knownTrack('b')?.id).toBe('b');
    lib.clearRecent();
    expect(lib.recent.value).toEqual([]);
  });

  it('takes in what played while the app was closed, at its time', async () => {
    await lib.loadLibrary();
    const day = new Date(2026, 9, 8, 12).getTime();
    lib.addRecent(tr('a'), day);
    lib.addRecent(tr('d'), day + 4000); // playing as the app opened
    const saved = lib.addHeard([
      { track: tr('b'), playedAt: day + 1000 },
      { track: tr('c'), playedAt: day + 2000 },
      { track: tr('a'), playedAt: day + 3000 },
      { track: { ...tr('m'), membersOnly: true }, playedAt: day + 3500 }, // signed out: nobody's
    ]);
    expect(lib.history.value.map((e) => e.track.id)).toEqual(['d', 'a', 'c', 'b']);
    expect(await saved).toBe(true);
  });

  it('knownTrack finds a liked or played track by id, the liked copy first', async () => {
    await lib.loadLibrary();
    lib.addRecent({ ...tr('a'), title: 'played' }, 1);
    lib.addRecent(tr('b'), 2);
    lib.toggleLike({ ...tr('a'), title: 'liked' });
    expect(lib.knownTrack('a')?.title).toBe('liked');
    expect(lib.knownTrack('b')?.id).toBe('b');
    expect(lib.knownTrack('zz')).toBeUndefined();
  });
});

describe('Undo puts an item back next to its neighbour', () => {
  it('favourite genres and artists too', async () => {
    await lib.loadLibrary();
    for (const g of ['jazz', 'house', 'ambient']) lib.favGenres.toggle(g);
    const rj = lib.favGenres.remove('jazz')!;
    const rh = lib.favGenres.remove('house')!;
    lib.favGenres.restore(rj);
    lib.favGenres.restore(rh);
    expect(lib.favoriteGenres.value).toEqual(['jazz', 'house', 'ambient']);
    for (const a of ['Aphex Twin', 'Boards of Canada', 'Caribou']) lib.favArtists.toggle(a);
    const rc = lib.favArtists.remove('caribou')!;
    lib.favArtists.toggle('Daft Punk');
    lib.favArtists.remove('Aphex Twin');
    lib.favArtists.restore(rc);
    expect(lib.favoriteArtists.value).toEqual(['Boards of Canada', 'Caribou', 'Daft Punk']);
  });
});

describe('a Liked file that cannot be read', () => {
  const tr = (id: string, extra: Record<string, unknown> = {}) => ({
    ...extra,
    id,
    ytId: 'abcdefghij' + id.slice(-1),
    title: id,
    artist: 'A',
    genre: '',
    by: '',
    postTitle: '',
    postUrl: '',
    createdAt: '',
    nsfw: false,
    artworkUrl: '',
  });

  it('is not overwritten: likes are kept in memory, and the file is read again later and merged', async () => {
    vi.useFakeTimers();
    try {
      let failing = true;
      const saves: unknown[] = [];
      const file = {
        path: 'l',
        get unreadable() {
          return failing;
        },
        load: vi.fn(async () => (failing ? null : [tr('old')])),
        save: vi.fn(async (v: unknown) => !failing && saves.push(v) > 0),
        remove: async () => {},
      };
      const noHistory = { path: 'h', unreadable: false, load: async () => null, save: async () => true, remove: async () => {} };
      lib.setLibraryStorage({ get: async () => null, set: async () => {}, remove: async () => {} }, noHistory, file);
      await lib.loadLists();
      expect(lib.likedUnreadable.value).toBe(true);
      lib.toggleLike(tr('new') as never);
      expect(lib.liked.value.map((t) => t.id)).toEqual(['new']);
      // Still failing at the first retry: it tries again later.
      await vi.advanceTimersByTimeAsync(lib.LIST_RETRY_MS[0]);
      expect(file.load).toHaveBeenCalledTimes(2);
      expect(lib.likedUnreadable.value).toBe(true);
      failing = false;
      await vi.advanceTimersByTimeAsync(lib.LIST_RETRY_MS[1]);
      // Merged, this session's likes first.
      expect(lib.liked.value.map((t) => t.id)).toEqual(['new', 'old']);
      expect(lib.likedUnreadable.value).toBe(false);
      expect(saves).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a history file that cannot be read', () => {
  const tr = (id: string, extra: Record<string, unknown> = {}) => ({
    ...extra,
    id,
    ytId: 'abcdefghij' + id.slice(-1),
    title: id,
    artist: 'A',
    genre: '',
    by: '',
    postTitle: '',
    postUrl: '',
    createdAt: '',
    nsfw: false,
    artworkUrl: '',
  });

  it('is not overwritten: plays are kept in memory, and the file is read again later and merged', async () => {
    vi.useFakeTimers();
    try {
      const now = Date.now();
      const stored = {
        v: 2,
        plays: [
          { id: 'old', playedAt: now - 60_000 },
          { id: 'm', playedAt: now - 120_000 },
        ],
        tracks: { old: tr('old'), m: tr('m', { membersOnly: true }) },
      };
      let failing = true;
      const saves: unknown[] = [];
      const file = {
        path: 'h',
        get unreadable() {
          return failing;
        },
        load: vi.fn(async () => (failing ? null : stored)),
        save: vi.fn(async (v: unknown) => !failing && saves.push(v) > 0),
        remove: async () => {},
      };
      lib.setLibraryStorage({ get: async () => null, set: async () => {}, remove: async () => {} }, file);
      await lib.loadLibrary();
      lib.addRecent(tr('new'), now);
      expect(lib.recent.value.map((t) => t.id)).toEqual(['new']);
      expect(saves).toEqual([]);
      // Still failing at the first retry: it tries again later.
      await vi.advanceTimersByTimeAsync(lib.LIST_RETRY_MS[0]);
      expect(file.load).toHaveBeenCalledTimes(2);
      failing = false;
      await vi.advanceTimersByTimeAsync(lib.LIST_RETRY_MS[1]);
      // Merged, newest first; signed out, the members-only play stays out.
      expect(lib.recent.value.map((t) => t.id)).toEqual(['new', 'old']);
      expect(saves).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
