import { signal } from '@preact/signals';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonFile } from '../core/storage';
import type { Track } from '../data/model';
import type { CreateResult } from './playlists';

vi.mock('@capacitor/preferences', () => ({
  Preferences: { get: async () => ({ value: null }), set: async () => undefined, remove: async () => undefined },
}));
// Who is signed in, set by each test.
const authState = signal<{ status: 'signedIn' | 'signedOut'; user: { uid: string; name: string } | null }>({ status: 'signedOut', user: null });
vi.mock('../data/auth', () => ({ auth: { state: authState, signedIn: () => authState.value.status === 'signedIn', onChange: () => () => undefined } }));

const pl = await import('./playlists');
const { LIST_RETRY_MS, localHere, settings } = await import('./library');
const { addToPlaylistWithToast, removeFromPlaylistWithUndo } = await import('./undo');
const { runToastAction, toasts } = await import('./toast');

/** An in-memory playlists file. */
function memoryFile(initial: unknown = null): JsonFile<unknown> & { value: unknown } {
  const f = {
    value: initial,
    path: 'mem',
    unreadable: false,
    load: async () => f.value,
    save: async (v: unknown) => ((f.value = JSON.parse(JSON.stringify(v))), true),
    remove: async () => void (f.value = null),
  };
  return f;
}

const tr = (id: string, o: Partial<Track> = {}): Track => ({
  id,
  ytId: id.padEnd(11, 'x').slice(0, 11),
  title: id,
  artist: 'A',
  genre: '',
  by: '',
  postTitle: '',
  postUrl: '',
  createdAt: '',
  nsfw: false,
  artworkUrl: '',
  ...o,
});
const idOf = (r: CreateResult) => (r.result === 'created' ? r.id : '');
const shownTitles = (id: string) => pl.playlistShown(id)?.tracks.map((t) => t.title);
const lastToast = () => toasts.value.at(-1)!;

let file = memoryFile();
beforeEach(async () => {
  file = memoryFile();
  pl.setPlaylistsFile(file);
  await pl.loadPlaylists();
  authState.value = { status: 'signedOut', user: null };
});

describe('making and naming playlists', () => {
  it('names are trimmed and capped; an empty one is refused; the newest shows first', () => {
    expect(pl.createPlaylist('   ').result).toBe('unnamed');
    const a = idOf(pl.createPlaylist('  Night   drive  ', [], 1));
    const b = idOf(pl.createPlaylist('x'.repeat(80), [], 2));
    expect(pl.playlistsShown.value.map((p) => p.name)).toEqual(['x'.repeat(60), 'Night drive']);
    expect(pl.renamePlaylist(a, ' ')).toBe(false);
    expect(pl.renamePlaylist(a, 'Road trip')).toBe(true);
    expect(pl.playlistShown(a)?.name).toBe('Road trip');
    pl.deletePlaylist(b);
    expect(pl.playlistsShown.value.map((p) => p.id)).toEqual([a]);
  });

  it('Undo of a delete brings the playlist back where it was, with its songs', () => {
    // Library shows the newest first; distinct times so the order doesn't hang on the clock.
    const a = (pl.createPlaylist('A', [], 1) as { id: string }).id;
    const b = (pl.createPlaylist('B', [tr('s1'), tr('s2')], 2) as { id: string }).id;
    const c = (pl.createPlaylist('C', [], 3) as { id: string }).id;
    const gone = pl.deletePlaylist(b)!;
    expect(pl.playlistsShown.value.map((p) => p.id)).toEqual([c, a]);
    pl.restorePlaylist(gone);
    expect(pl.playlistsShown.value.map((p) => p.id)).toEqual([c, b, a]);
    expect(pl.playlistShown(b)?.tracks.map((t) => t.id)).toEqual(['s1', 's2']);
    // A second Undo changes nothing.
    pl.restorePlaylist(gone);
    expect(pl.playlistsShown.value).toHaveLength(3);
  });

  it('stops at the most playlists there can be', () => {
    for (let i = 0; i < pl.PLAYLISTS_MAX; i++) pl.createPlaylist(`P${i}`);
    expect(pl.createPlaylist('one more').result).toBe('full');
  });
});

describe('songs in a playlist', () => {
  it('each song is in it once, up to the limit; a new one goes at the end', () => {
    const id = idOf(pl.createPlaylist('P', [tr('a'), tr('a'), tr('b')]));
    expect(shownTitles(id)).toEqual(['a', 'b']);
    expect(pl.addAllToPlaylist(id, [tr('a')])).toEqual([]);
    expect(pl.addAllToPlaylist(id, [tr('c')])).toEqual([tr('c')]);
    expect(shownTitles(id)).toEqual(['a', 'b', 'c']);
    const big = idOf(
      pl.createPlaylist(
        'Big',
        Array.from({ length: pl.PLAYLIST_MAX_SONGS + 5 }, (_, i) => tr(`s${i}`)),
      ),
    );
    expect(pl.playlistShown(big)?.tracks).toHaveLength(pl.PLAYLIST_MAX_SONGS);
    expect(pl.addAllToPlaylist(big, [tr('more')])).toEqual([]);
  });

  it('moves one place up or down; the ends stay put', () => {
    const id = idOf(pl.createPlaylist('P', [tr('a'), tr('b'), tr('c')]));
    pl.moveInPlaylist(id, 'c', -1);
    expect(shownTitles(id)).toEqual(['a', 'c', 'b']);
    pl.moveInPlaylist(id, 'a', -1);
    pl.moveInPlaylist(id, 'b', 1);
    expect(shownTitles(id)).toEqual(['a', 'c', 'b']);
    pl.moveInPlaylist(id, 'a', 1);
    expect(shownTitles(id)).toEqual(['c', 'a', 'b']);
  });

  it('moves several places (a drag): the songs between shift one place, a hidden one too', () => {
    const id = idOf(pl.createPlaylist('P', [tr('a'), tr('n', { nsfw: true }), tr('b'), tr('c'), tr('d')]));
    pl.moveInPlaylist(id, 'a', 2);
    expect(shownTitles(id)).toEqual(['b', 'c', 'a', 'd']);
    pl.moveInPlaylist(id, 'd', -3);
    expect(shownTitles(id)).toEqual(['d', 'b', 'c', 'a']);
    pl.moveInPlaylist(id, 'c', 5);
    expect(shownTitles(id)).toEqual(['d', 'b', 'c', 'a']);
    expect(pl.playlists.value.find((p) => p.id === id)?.tracks.map((t) => t.id)).toEqual(['n', 'd', 'b', 'c', 'a']);
  });

  it('a removed song comes back where it was with Undo', () => {
    const id = idOf(pl.createPlaylist('Night drive', [tr('a'), tr('b'), tr('c')]));
    removeFromPlaylistWithUndo(id, 'b');
    expect(shownTitles(id)).toEqual(['a', 'c']);
    expect(lastToast().text).toBe('Removed from Night drive');
    runToastAction(lastToast().id);
    expect(shownTitles(id)).toEqual(['a', 'b', 'c']);
  });

  it('adding says so, with no Undo (only a removal has one); a song already in it says that instead', () => {
    const id = idOf(pl.createPlaylist('Night drive', [tr('a')]));
    addToPlaylistWithToast(id, [tr('b')]);
    expect(lastToast().text).toBe('Added to Night drive');
    expect(lastToast().action).toBeUndefined();
    expect(shownTitles(id)).toEqual(['a', 'b']);
    addToPlaylistWithToast(id, [tr('a')]);
    expect(lastToast().text).toBe('Already in Night drive');
  });

  it('playlistHasAll: every one of the tracks is in it (none is: true); an unknown playlist has none', () => {
    const id = idOf(pl.createPlaylist('Night drive', [tr('a'), tr('b')]));
    expect(pl.playlistHasAll(id, [tr('b'), tr('a'), tr('a')])).toBe(true);
    expect(pl.playlistHasAll(id, [tr('a'), tr('c')])).toBe(false);
    expect(pl.playlistHasAll(id, [])).toBe(true);
    expect(pl.playlistHasAll('nope', [tr('a')])).toBe(false);
  });

  it('a whole list adds the songs not in it yet, in order, once', () => {
    const id = idOf(pl.createPlaylist('Night drive', [tr('b')]));
    addToPlaylistWithToast(id, [tr('a'), tr('b'), tr('c'), tr('a')]);
    expect(shownTitles(id)).toEqual(['b', 'a', 'c']);
    // Some were in it already: it says how many went in.
    expect(lastToast().text).toBe('Added 2 of 3 to Night drive');
    expect(lastToast().action).toBeUndefined();
    // Up to the limit.
    const big = idOf(
      pl.createPlaylist(
        'Big',
        Array.from({ length: pl.PLAYLIST_MAX_SONGS - 1 }, (_, i) => tr(`s${i}`)),
      ),
    );
    addToPlaylistWithToast(big, [tr('x'), tr('y')]);
    expect(pl.playlistShown(big)?.tracks.at(-1)?.title).toBe('x');
    // Cut short by the limit: it says how many went in, and why (no Undo either).
    expect(lastToast().text).toBe("Added 1 of 2 to Big: it's full (1,000 tracks)");
    expect(lastToast().action).toBeUndefined();
    addToPlaylistWithToast(big, [tr('z')]);
    expect(lastToast().text).toBe('Big is full (1,000 tracks)');
    addToPlaylistWithToast(
      id,
      Array.from({ length: 1400 }, (_, i) => tr(`s${i}`)),
    );
    expect(lastToast().text).toBe("Added 997 of 1,400 to Night drive: it's full (1,000 tracks)");
  });
});

describe('what shows', () => {
  it('a members-only song shows only while the account it was added under is signed in', () => {
    authState.value = { status: 'signedIn', user: { uid: 'A', name: 'a' } };
    const id = idOf(pl.createPlaylist('P', [tr('pub'), tr('mem', { membersOnly: true })]));
    expect(shownTitles(id)).toEqual(['pub', 'mem']);
    authState.value = { status: 'signedOut', user: null };
    expect(shownTitles(id)).toEqual(['pub']);
    authState.value = { status: 'signedIn', user: { uid: 'B', name: 'b' } };
    expect(shownTitles(id)).toEqual(['pub']);
    authState.value = { status: 'signedIn', user: { uid: 'A', name: 'a' } };
    expect(shownTitles(id)).toEqual(['pub', 'mem']);
  });

  it('NSFW songs follow the setting, and local songs not on the phone now hide (and are kept)', () => {
    const local = tr('loc:0000000000000001', { ytId: '', source: 'local' });
    const id = idOf(pl.createPlaylist('P', [tr('a'), tr('n', { nsfw: true }), local]));
    expect(shownTitles(id)).toEqual(['a']);
    settings.value = { ...settings.peek(), showNsfw: true };
    localHere.value = new Set([local.id]);
    expect(shownTitles(id)).toEqual(['a', 'n', local.title]);
    settings.value = { ...settings.peek(), showNsfw: false };
    localHere.value = new Set();
  });
});

describe('the playlists file', () => {
  it('keeps every playlist across a restart; a broken or unknown file reads as none', async () => {
    authState.value = { status: 'signedIn', user: { uid: 'A', name: 'a' } };
    const id = idOf(pl.createPlaylist('Night drive', [tr('a'), tr('m', { membersOnly: true })], 5));
    const saved = file.value;
    pl.setPlaylistsFile(memoryFile(saved));
    await pl.loadPlaylists();
    expect(pl.playlistShown(id)).toMatchObject({ name: 'Night drive', created: 5 });
    expect(shownTitles(id)).toEqual(['a', 'm']);
    for (const junk of [null, 'x', { version: 2, playlists: [] }, { version: 1, playlists: 'no' }]) {
      pl.setPlaylistsFile(memoryFile(junk));
      await pl.loadPlaylists();
      expect(pl.playlists.value).toEqual([]);
    }
  });

  it('a playlist made before the file was read is kept with those in it', async () => {
    const saved = { version: 1, playlists: [{ id: 'old', name: 'Old', created: 1, updated: 1, tracks: [tr('a')] }] };
    const f = memoryFile(saved);
    pl.setPlaylistsFile(f);
    const id = idOf(pl.createPlaylist('Early'));
    await pl.loadPlaylists();
    expect(pl.playlists.value.map((p) => p.id).sort()).toEqual([id, 'old'].sort());
    expect((f.value as { playlists: unknown[] }).playlists).toHaveLength(2);
  });

  it("one that can't be read is never replaced: it is read again later, and what was made or changed meanwhile joins it", async () => {
    vi.useFakeTimers();
    try {
      const f = { ...memoryFile({ version: 1, playlists: [{ id: 'old', name: 'Old', created: 1, updated: 1, tracks: [tr('a')] }] }), unreadable: true };
      const inFile = () => (f.value as { playlists: { name: string }[] }).playlists.map((p) => p.name);
      f.load = vi.fn(async () => (f.unreadable ? null : f.value));
      f.save = vi.fn(async (v: unknown) => !f.unreadable && ((f.value = JSON.parse(JSON.stringify(v))), true));
      pl.setPlaylistsFile(f);
      await pl.loadPlaylists();
      const id = idOf(pl.createPlaylist('New', [tr('b')]));
      // Still failing at the first try: it tries again later.
      await vi.advanceTimersByTimeAsync(LIST_RETRY_MS[0]);
      expect(f.load).toHaveBeenCalledTimes(2);
      expect(shownTitles(id)).toEqual(['b']);
      pl.addAllToPlaylist(id, [tr('c')]);
      expect(f.save).not.toHaveBeenCalled();
      f.unreadable = false;
      await vi.advanceTimersByTimeAsync(LIST_RETRY_MS[1]);
      expect(pl.playlistsShown.value.map((p) => p.name)).toEqual(['New', 'Old']);
      expect(shownTitles(id)).toEqual(['b', 'c']);
      expect(inFile()).toEqual(['Old', 'New']);
      // Read now: no more tries, and a change is saved as always.
      await vi.advanceTimersByTimeAsync(LIST_RETRY_MS[3]);
      expect(f.load).toHaveBeenCalledTimes(3);
      pl.renamePlaylist('old', 'Older');
      expect(inFile()).toEqual(['Older', 'New']);
    } finally {
      vi.useRealTimers();
    }
  });
});
