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
const KEPT_FILE = 'cyberjuke.file:data/cyberjuke/members-kept.json';

const lib = await import('./library');
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  store.clear();
  files.clear();
});

describe('theme migration', () => {
  it('migrates a saved GRiD theme to Brutalist and saves it', async () => {
    store.set('settings', JSON.stringify({ theme: 'grid', showNsfw: true, quality: 'low' }));
    await lib.loadLibrary();
    expect(lib.settings.value).toEqual({
      theme: 'brutalist',
      showNsfw: true,
      quality: 'low',
      checkEvery: 15,
      ipv4: 'auto',
      autoplay: true,
      checkUpdates: false,
      cacheMb: 256,
      crossfadeMs: 0,
      gapless: true,
      normalise: false,
      downloadOnMobileData: false,
      localMusic: false,
      localView: 'songs',
      matchIcon: false,
      version: lib.SETTINGS_VERSION,
    });
    await flush();
    expect(JSON.parse(store.get('settings')!).theme).toBe('brutalist');
  });

  it('keeps valid themes and resets unknown ones', async () => {
    store.set('settings', JSON.stringify({ theme: 'vt320' }));
    await lib.loadLibrary();
    expect(lib.settings.value.theme).toBe('vt320');
    store.set('settings', JSON.stringify({ theme: 'nope' }));
    await lib.loadLibrary();
    expect(lib.settings.value.theme).toBe('dark');
  });

  it('turns the old on/off Prefer IPv4 into the three-way setting, and saves it', async () => {
    store.set('settings', JSON.stringify({ theme: 'dark', preferIpv4: true }));
    await lib.loadLibrary();
    expect(lib.settings.value.ipv4).toBe('always');
    expect(lib.settings.value).not.toHaveProperty('preferIpv4');
    await flush();
    expect(JSON.parse(store.get('settings')!)).toMatchObject({ ipv4: 'always' });
    expect(JSON.parse(store.get('settings')!)).not.toHaveProperty('preferIpv4');
    // Off was the default: it becomes the new default, Auto.
    store.set('settings', JSON.stringify({ preferIpv4: false }));
    await lib.loadLibrary();
    expect(lib.settings.value.ipv4).toBe('auto');
    // A saved choice wins; nonsense falls back to Auto.
    store.set('settings', JSON.stringify({ ipv4: 'off', preferIpv4: true }));
    await lib.loadLibrary();
    expect(lib.settings.value.ipv4).toBe('off');
    store.set('settings', JSON.stringify({ ipv4: 'sometimes' }));
    await lib.loadLibrary();
    expect(lib.settings.value.ipv4).toBe('auto');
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

describe('local music settings', () => {
  it('is off and shows songs unless chosen, also in settings saved before them; only a known view is kept', async () => {
    store.set('settings', JSON.stringify({ theme: 'vt320', version: 3 }));
    await lib.loadLibrary();
    expect(lib.settings.value).toMatchObject({ localMusic: false, localView: 'songs' });
    lib.updateSettings({ localMusic: true, localView: 'albums' });
    await flush();
    await lib.loadLibrary();
    expect(lib.settings.value).toMatchObject({ localMusic: true, localView: 'albums' });
    store.set('settings', JSON.stringify({ localMusic: 'yes', localView: 'year', localSort: 'artist', version: 3 }));
    await lib.loadLibrary();
    expect(lib.settings.value).toMatchObject({ localMusic: false, localView: 'songs' });
    expect('localSort' in lib.settings.value).toBe(false);
  });
});

describe('match app icon to theme', () => {
  it('is off unless chosen, also in settings saved before it; only true turns it on', async () => {
    store.set('settings', JSON.stringify({ theme: 'c64', version: 3 }));
    await lib.loadLibrary();
    expect(lib.settings.value.matchIcon).toBe(false);
    lib.updateSettings({ matchIcon: true });
    await flush();
    await lib.loadLibrary();
    expect(lib.settings.value.matchIcon).toBe(true);
    store.set('settings', JSON.stringify({ matchIcon: 'yes', version: 3 }));
    await lib.loadLibrary();
    expect(lib.settings.value.matchIcon).toBe(false);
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

describe('members-only tracks dropped at a sign-out', () => {
  const tr = (id: string, membersOnly = false) => ({
    id,
    ytId: id.padEnd(11, 'x'),
    title: id,
    artist: 'A',
    genre: '',
    by: '',
    postTitle: '',
    postUrl: '',
    createdAt: '',
    nsfw: false,
    artworkUrl: '',
    ...(membersOnly && { membersOnly: true }),
  });

  it('tells its listeners after each drop, once Liked and history hold none', async () => {
    files.set(LIKED_FILE, JSON.stringify([tr('pub'), tr('mem1', true)]));
    await lib.loadLibrary();
    lib.addRecent(tr('mem2', true));
    const seen: string[][] = [];
    const off = lib.onMembersOnlyDropped(() => seen.push([...lib.liked.value.map((t) => t.id), ...lib.history.value.map((e) => e.track.id)]));
    lib.dropMembersOnly();
    expect(seen).toEqual([['pub']]);
    // Nothing left to drop: still told (native drops whatever members-only audio it tagged).
    lib.dropMembersOnly();
    expect(seen).toHaveLength(2);
    off();
    lib.dropMembersOnly();
    expect(seen).toHaveLength(2);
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
    expect(saved.v).toBe(2);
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
    expect(JSON.parse(files.get(LIKED_FILE)!).map((t: { id: string }) => t.id)).toEqual(['new', 'old']);
    await lib.loadLibrary();
    expect(lib.liked.value.map((t) => t.id)).toEqual(['new', 'old']);
  });

  it('drops members-only tracks from Liked and history', async () => {
    await lib.loadLibrary();
    lib.toggleLike(tr('a', { membersOnly: true }));
    lib.toggleLike(tr('b'));
    lib.addRecent(tr('c', { membersOnly: true }));
    lib.addRecent(tr('d'));
    lib.dropMembersOnly();
    expect(lib.liked.value.map((t) => t.id)).toEqual(['b']);
    expect(lib.recent.value.map((t) => t.id)).toEqual(['d']);
    await flush();
    expect(JSON.parse(files.get(LIKED_FILE)!).map((t: { id: string }) => t.id)).toEqual(['b']);
    expect(Object.keys(JSON.parse(files.get(HISTORY_FILE)!).tracks)).toEqual(['d']);
  });

  const ids = (l: { id: string }[]) => l.map((t) => t.id);

  it('signed out, members-only likes and plays wait on the phone and come back, in place, when that account signs in again', async () => {
    await lib.loadLibrary();
    const now = Date.now();
    for (const t of [tr('p3'), tr('m2', { membersOnly: true }), tr('p1'), tr('m0', { membersOnly: true })]) lib.toggleLike(t);
    lib.addRecent(tr('mp', { membersOnly: true }), now - 60_000);
    lib.addRecent(tr('pp'), now - 30_000);
    lib.dropMembersOnly('uid-1');
    expect(ids(lib.liked.value)).toEqual(['p1', 'p3']);
    expect(ids(lib.recent.value)).toEqual(['pp']);
    await flush();
    // Not in Liked's or history's own files: only in the one kept per account.
    expect(files.get(LIKED_FILE)).not.toMatch(/m0|m2/);
    expect(files.get(HISTORY_FILE)).not.toMatch(/"mp"/);
    expect(files.get(KEPT_FILE)).toMatch(/uid-1/);
    // Liked again while signed out (public) or meanwhile: not doubled.
    lib.toggleLike(tr('p4'));
    await lib.returnMembersOnly('uid-1');
    expect(ids(lib.liked.value)).toEqual(['p4', 'm0', 'p1', 'm2', 'p3']);
    expect(ids(lib.recent.value)).toEqual(['pp', 'mp']);
    await flush();
    expect(files.has(KEPT_FILE)).toBe(false); // nothing else kept: no file
    expect(ids(JSON.parse(files.get(LIKED_FILE)!))).toEqual(['p4', 'm0', 'p1', 'm2', 'p3']);
    expect(Object.keys(JSON.parse(files.get(HISTORY_FILE)!).tracks).sort()).toEqual(['mp', 'pp']);
  });

  it('keeps each account its own: signing in as another one deletes nothing, and each gets back only its own', async () => {
    await lib.loadLibrary();
    const now = Date.now();
    // Account A likes and plays, then signs out.
    lib.toggleLike(tr('ma', { membersOnly: true }));
    lib.addRecent(tr('pa', { membersOnly: true }), now - 120_000);
    lib.dropMembersOnly('uid-a');
    // Account B signs in (A's stay away), likes and plays its own, signs out.
    await lib.returnMembersOnly('uid-b');
    expect(lib.liked.value).toEqual([]);
    expect(lib.recent.value).toEqual([]);
    lib.toggleLike(tr('mb', { membersOnly: true }));
    lib.addRecent(tr('pb', { membersOnly: true }), now - 60_000);
    lib.dropMembersOnly('uid-b');
    // A again: exactly A's.
    await lib.returnMembersOnly('uid-a');
    expect(ids(lib.liked.value)).toEqual(['ma']);
    expect(ids(lib.recent.value)).toEqual(['pa']);
    lib.dropMembersOnly('uid-a');
    // And B's were kept for B.
    await lib.returnMembersOnly('uid-b');
    expect(ids(lib.liked.value)).toEqual(['mb']);
    expect(ids(lib.recent.value)).toEqual(['pb']);
  });

  it('plays older than the history keeps (3 days) do not come back; likes do', async () => {
    await lib.loadLibrary();
    const now = Date.now();
    const DAY = 24 * 60 * 60 * 1000;
    lib.toggleLike(tr('ml', { membersOnly: true }));
    lib.addRecent(tr('old', { membersOnly: true }), now - 4 * DAY);
    lib.addRecent(tr('new', { membersOnly: true }), now - DAY);
    lib.dropMembersOnly('uid-1');
    await lib.returnMembersOnly('uid-1');
    expect(ids(lib.liked.value)).toEqual(['ml']);
    expect(ids(lib.recent.value)).toEqual(['new']);
  });

  it('keeps members-only records from two sign-outs of one account, and drops them when it is not known whose they are', async () => {
    await lib.loadLibrary();
    lib.toggleLike(tr('m1', { membersOnly: true }));
    lib.dropMembersOnly('uid-1');
    await lib.returnMembersOnly('uid-1');
    lib.toggleLike(tr('m2', { membersOnly: true }));
    lib.dropMembersOnly('uid-1');
    // Signed out, a start that finds members-only ones (no account known) drops only those.
    lib.toggleLike(tr('m3', { membersOnly: true }));
    lib.dropMembersOnly(null);
    await flush();
    await lib.returnMembersOnly('uid-1');
    expect(ids(lib.liked.value)).toEqual(['m2', 'm1']);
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
  const likedIds = () => lib.liked.value.map((t) => t.id);

  it('two unlikes undone in order: each goes back before the track that followed it', async () => {
    await lib.loadLibrary();
    lib.liked.value = ['A', 'X', 'B', 'C'].map((id) => tr(id));
    const ra = lib.unlike('A')!;
    const rb = lib.unlike('B')!;
    lib.restoreLike(ra);
    lib.restoreLike(rb);
    expect(likedIds()).toEqual(['A', 'X', 'B', 'C']);
  });

  it('a like in between does not shift it', async () => {
    await lib.loadLibrary();
    lib.liked.value = ['A', 'B', 'C'].map((id) => tr(id));
    const rc = lib.unlike('C')!;
    lib.toggleLike(tr('Z'));
    lib.restoreLike(rc);
    expect(likedIds()).toEqual(['Z', 'A', 'B', 'C']);
  });

  it('falls back to the index when both neighbours are gone', async () => {
    await lib.loadLibrary();
    lib.liked.value = ['A', 'B', 'C', 'D'].map((id) => tr(id));
    const rb = lib.unlike('B')!;
    lib.unlike('A');
    lib.unlike('C');
    lib.restoreLike(rb);
    expect(likedIds()).toEqual(['D', 'B']);
  });

  it('a members-only track is not liked again after signing out', async () => {
    await lib.loadLibrary();
    lib.liked.value = [tr('M', { membersOnly: true }), tr('P')];
    const r = lib.unlike('M')!;
    lib.restoreLike(r);
    expect(likedIds()).toEqual(['P']);
  });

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
        load: vi.fn(async () => (failing ? null : [tr('old'), tr('m', { membersOnly: true })])),
        save: vi.fn(async (v: unknown) => void (failing || saves.push(v))),
        remove: async () => {},
      };
      const noHistory = { path: 'h', unreadable: false, load: async () => null, save: async () => {}, remove: async () => {} };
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
      // Merged, this session's likes first; signed out, the members-only like stays out.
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
        save: vi.fn(async (v: unknown) => void (failing || saves.push(v))),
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
