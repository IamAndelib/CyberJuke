/** Members-only likes and plays across sign-outs, accounts, restarts, and files that can't be read or saved. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@preact/signals';
import type * as LibModule from './library';

const authState = signal<{ status: 'signedIn' | 'signedOut'; user: { uid: string; name: string } | null }>({ status: 'signedOut', user: null });
let loginUnread = false;
vi.mock('../data/auth', () => ({ auth: { state: authState, signedIn: () => authState.value.status === 'signedIn', loginUnread: () => loginUnread } }));
vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));

const files = new Map<string, string>();
/** What the files held after each change: what the next start finds if the app is killed right then. */
const states: Map<string, string>[] = [];
/** Files that can't be saved (a full phone), and files that can't be read now. */
const full = new Set<string>();
const unreadable = new Set<string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => {
    if (unreadable.has(k)) throw new Error('unreadable');
    return files.get(k) ?? null;
  },
  setItem: (k: string, v: string) => {
    if (full.has(k)) throw new Error('disk full');
    files.set(k, v);
    states.push(new Map(files));
  },
  removeItem: (k: string) => {
    files.delete(k);
    states.push(new Map(files));
  },
};
const file = (name: string) => `cyberjuke.file:data/cyberjuke/${name}.json`;
const [LIKED, HISTORY, KEPT, OWNER] = ['liked', 'history', 'members-kept', 'account-owner'].map(file);

type Lib = typeof LibModule;
const flush = () => new Promise((r) => setTimeout(r, 5));
const signIn = (uid: string | null) => void (authState.value = uid ? { status: 'signedIn', user: { uid, name: uid } } : { status: 'signedOut', user: null });
/** The app starts, signed in as [uid] or signed out. */
async function start(uid: string | null): Promise<Lib> {
  vi.resetModules();
  signIn(uid);
  const lib = await import('./library');
  await lib.loadLibrary();
  await flush();
  return lib;
}

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const tr = (id: string, membersOnly = id.startsWith('m')) => ({
  id,
  ytId: `abcdefghijk${id}`.slice(-11),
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
const likes = (lib: Lib) => lib.liked.value.map((t) => t.id);
const plays = (lib: Lib) => lib.recent.value.map((t) => t.id);

beforeEach(() => {
  files.clear();
  full.clear();
  unreadable.clear();
  states.length = 0;
  loginUnread = false;
});

describe('members-only likes and plays', () => {
  it('signed out they are out of sight, and back in place for that account: nothing is written for it, so nothing can be lost', async () => {
    const lib = await start('A');
    for (const id of ['p3', 'm2', 'p1', 'm0']) lib.toggleLike(tr(id));
    lib.addRecent(tr('mp'), Date.now() - MIN);
    lib.addRecent(tr('pp'));
    await flush();
    states.length = 0;
    signIn(null);
    expect([likes(lib), plays(lib)]).toEqual([['p1', 'p3'], ['pp']]);
    expect([lib.isLiked('m0'), lib.knownTrack('mp')]).toEqual([false, undefined]);
    signIn('A');
    expect([likes(lib), plays(lib)]).toEqual([
      ['m0', 'p1', 'm2', 'p3'],
      ['pp', 'mp'],
    ]);
    await flush();
    expect(states).toEqual([]);
  });

  it('another account never sees them, also after a restart, and each keeps its own: of the same song too', async () => {
    let lib = await start('A');
    lib.toggleLike(tr('m1'));
    lib.addRecent(tr('m1'), Date.now() - MIN);
    signIn(null);
    signIn('B');
    expect([likes(lib), plays(lib)]).toEqual([[], []]);
    lib.toggleLike(tr('m1'));
    lib.toggleLike(tr('m2'));
    lib.addRecent(tr('m1'));
    await flush();
    lib = await start('B');
    expect([likes(lib), plays(lib)]).toEqual([['m2', 'm1'], ['m1']]);
    // B's unlike and cleared history are B's only.
    lib.toggleLike(tr('m1'));
    lib.clearRecent();
    await flush();
    expect([likes(lib), plays(lib)]).toEqual([['m2'], []]);
    lib = await start('A');
    expect([likes(lib), plays(lib)]).toEqual([['m1'], ['m1']]);
  });

  it('a broken entry in a file is left out, not the whole list', async () => {
    files.set(LIKED, JSON.stringify({ v: 2, liked: [null, 7, { ...tr('m1'), owner: 'A' }, { id: 'x' }, { ...tr('p1'), owner: 3 }] }));
    expect(likes(await start('A'))).toEqual(['m1', 'p1']);
  });

  it("history's limits are each account's own, and another's plays go after its 3 days", async () => {
    const lib = await start('A');
    const now = Date.now();
    lib.addRecent(tr('mold'), now - 4 * DAY);
    lib.addRecent(tr('mnew'), now - DAY);
    expect(plays(lib)).toEqual(['mnew', 'mold']);
    signIn('B');
    for (let i = 0; i < 120; i++) lib.addRecent(tr(`m${i}`), now - 5 * DAY + i);
    expect(lib.history.value).toHaveLength(100);
    signIn('A');
    expect(plays(lib)).toEqual(['mnew']);
  });

  it('an unlike after Liked could not be saved for a while stays', async () => {
    let lib = await start('A');
    lib.toggleLike(tr('m1'));
    await flush();
    full.add(LIKED);
    signIn(null);
    signIn('A');
    full.clear();
    lib.toggleLike(tr('m1'));
    await flush();
    lib = await start('A');
    expect(likes(lib)).toEqual([]);
  });

  it("files that can't be read at a signed-out start: read later, its account's are still its own", async () => {
    let lib = await start('A');
    for (const id of ['p1', 'm1']) lib.toggleLike(tr(id));
    lib.addRecent(tr('m1'));
    await flush();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      unreadable.add(LIKED).add(HISTORY);
      vi.resetModules();
      signIn(null);
      lib = await import('./library');
      await lib.loadLibrary();
      expect([likes(lib), lib.likedUnreadable.value]).toEqual([[], true]);
      lib.toggleLike(tr('p2'));
      unreadable.clear();
      signIn('B');
      await vi.advanceTimersByTimeAsync(lib.LIST_RETRY_MS[0]);
      expect([likes(lib), plays(lib), lib.likedUnreadable.value]).toEqual([['p2', 'p1'], [], false]);
    } finally {
      vi.useRealTimers();
    }
    await flush();
    lib = await start('A');
    expect([likes(lib), plays(lib)]).toEqual([['p2', 'm1', 'p1'], ['m1']]);
  });

  it("a saved login that couldn't be read: hidden, not gone, and Liked says it isn't all here", async () => {
    let lib = await start('A');
    for (const id of ['p1', 'm1']) lib.toggleLike(tr(id));
    await flush();
    loginUnread = true;
    lib = await start(null);
    expect([likes(lib), lib.likedUnreadable.value]).toEqual([['p1'], true]);
    // Nobody to like it for.
    expect([lib.toggleLike(tr('m2')), likes(lib)]).toEqual([false, ['p1']]);
    lib.addRecent(tr('m2'));
    expect(plays(lib)).toEqual([]);
    const { toggleLikeWithToast } = await import('./undo');
    const { toasts } = await import('./toast');
    toggleLikeWithToast(tr('m2'));
    expect(toasts.value.at(-1)?.text).toBe('Sign in to like members-only tracks.');
    loginUnread = false;
    lib = await start('A');
    expect([likes(lib), lib.likedUnreadable.value]).toEqual([['m1', 'p1'], false]);
  });
});

describe("1.8's files: members-only tracks kept apart while signed out", () => {
  /** A is signed in, with m1 in Liked and mp played (kept apart too: a sign-out cut short); B signed out earlier with m2 (under p1) and mq. */
  const old = (owner: string | null = 'A') => {
    const now = Date.now();
    const stored = (id: string, at: number) => ({ v: 2, plays: [{ id, playedAt: now - at }], tracks: { [id]: tr(id) } });
    const put = (k: string, v: unknown) => files.set(k, typeof v === 'string' ? v : JSON.stringify(v));
    put(LIKED, [tr('p1'), tr('m1'), tr('p2')]);
    put(HISTORY, stored('mp', MIN));
    const kept = (like: string, play: string, at: number) => ({ liked: [{ item: tr(like), index: 1, prev: 'p1', next: 'p2' }], plays: stored(play, at) });
    put(KEPT, { v: 1, accounts: { A: kept('m1', 'mp', MIN), B: kept('m2', 'mq', 2 * MIN) } });
    if (owner) put(OWNER, owner);
  };
  const seen = async (uid: string | null) => {
    const lib = await start(uid);
    return [likes(lib), lib.history.value.map((e) => e.track.id)];
  };
  const A = [['p1', 'm1', 'p2'], ['mp']];
  const B = [['p1', 'm2', 'p2'], ['mq']];

  it('each account has its own, in place, and the two old files go', async () => {
    old();
    expect(await seen('A')).toEqual(A);
    expect([files.has(KEPT), files.has(OWNER)]).toEqual([false, false]);
    expect(await seen(null)).toEqual([['p1', 'p2'], []]);
    expect(await seen('B')).toEqual(B);
  });

  it('killed at any moment of it, each still has its own, once', async () => {
    for (const first of ['A', 'B', null]) {
      files.clear();
      old();
      states.length = 0;
      await start(first);
      const moments = states.splice(0);
      expect(moments).toHaveLength(4); // Liked, history, and the two old files going
      for (const s of moments)
        for (const [uid, its] of [
          ['A', A],
          ['B', B],
        ] as const) {
          files.clear();
          for (const [k, v] of s) files.set(k, v);
          expect(await seen(uid)).toEqual(its);
        }
    }
  });

  it("they belong to the account the lists were said to hold, not to whoever is signed in; with none said, to who is; signed out, they can't be given to anyone", async () => {
    old('A');
    expect(await seen('C')).toEqual([['p1', 'p2'], []]);
    expect(await seen('A')).toEqual(A);
    files.clear();
    old(null);
    expect(await seen('A')).toEqual(A);
    files.clear();
    old(null);
    files.delete(KEPT);
    await start(null);
    expect(await seen('B')).toEqual([['p1', 'p2'], []]);
    expect(files.get(LIKED)! + files.get(HISTORY)).not.toMatch(/m1|mp/);
  });

  it("with no account said and a login that can't be read, they wait, hidden, for a start that knows; then they're that account's for good", async () => {
    old(null);
    files.delete(KEPT);
    loginUnread = true;
    expect(await seen(null)).toEqual([['p1', 'p2'], []]);
    loginUnread = false;
    expect(await seen('A')).toEqual(A);
    expect(await seen('B')).toEqual([['p1', 'p2'], []]);
  });

  it("with no account said and Liked read only after a sign-out, they're the account's that was signed in at the start", async () => {
    old(null);
    files.delete(KEPT);
    unreadable.add(LIKED).add(HISTORY);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      vi.resetModules();
      signIn('A');
      const lib = await import('./library');
      await lib.loadLibrary();
      signIn('B');
      unreadable.clear();
      await vi.advanceTimersByTimeAsync(lib.LIST_RETRY_MS[0]);
      expect([likes(lib), plays(lib)]).toEqual([['p1', 'p2'], []]);
    } finally {
      vi.useRealTimers();
    }
    expect(await seen('A')).toEqual(A);
  });

  it("an old file that can't be read: nothing is given away or deleted, and it's read again later", async () => {
    for (const bad of [KEPT, OWNER]) {
      files.clear();
      old();
      unreadable.add(bad);
      let lib = await start('B');
      lib.toggleLike(tr('p9'));
      await flush();
      expect([likes(lib), files.has(KEPT), files.has(OWNER)]).toEqual([['p9'], true, true]);
      unreadable.clear();
      lib = await start('B');
      expect(likes(lib)).toEqual(['p1', 'm2', 'p2']);
      expect(await seen('A')).toEqual(A);
    }
  });

  it("while one list can't be saved the old files stay, and what was unliked meanwhile doesn't come back", async () => {
    old();
    full.add(HISTORY);
    let lib = await start('B');
    lib.toggleLike(tr('m2'));
    await flush();
    expect(files.has(KEPT)).toBe(true);
    full.clear();
    lib = await start('B');
    expect([likes(lib), plays(lib)]).toEqual([['p1', 'p2'], ['mq']]);
    expect(files.has(KEPT)).toBe(false);
  });

  it('a new install writes nothing', async () => {
    await start(null);
    expect(states).toEqual([]);
  });
});
