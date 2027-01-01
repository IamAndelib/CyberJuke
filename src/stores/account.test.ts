import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The login: signed in as u1 at startup (a saved session), changes emitted by hand. */
const fakeAuth = vi.hoisted(() => {
  const listeners = new Set<(signedIn: boolean, reason: string) => void>();
  const a = {
    uid: 'u1' as string | null,
    unread: false,
    state: {
      get value() {
        return { status: a.uid ? 'signedIn' : 'signedOut', user: a.uid ? { uid: a.uid, name: '@u1' } : null };
      },
    },
    signedIn: () => !!a.uid,
    loginUnread: () => a.unread,
    onChange: (fn: (signedIn: boolean, reason: string) => void) => (listeners.add(fn), () => listeners.delete(fn)),
    reset() {
      a.uid = 'u1';
      a.unread = false;
      listeners.clear();
    },
    emit(signedIn: boolean, reason: string, uid = 'u1') {
      a.uid = signedIn ? uid : null;
      a.unread = false;
      for (const fn of listeners) fn(signedIn, reason);
    },
  };
  return a;
});
vi.mock('../data/auth', () => ({ auth: fakeAuth }));
vi.mock('../data', () => ({ source: { invalidateAll: vi.fn() } }));
vi.mock('../data/lyrics', () => ({ lyrics: { dropMembersOnly: vi.fn(async () => {}) } }));
const fakeCatalog = vi.hoisted(() => ({
  complete: { value: false },
  reset: vi.fn(async () => {}),
  refresh: vi.fn(async () => {}),
  all: { value: [] as { genre: string }[] },
  error: { value: null },
}));
vi.mock('./catalog', () => ({ catalog: fakeCatalog }));
vi.mock('./feed', () => ({ feeds: { deletePrefix: vi.fn(), entries: () => [] }, JUKEBOX_FEED_PREFIXES: [] }));
vi.mock('./genres', () => ({ forgetSeenGenres: vi.fn() }));
vi.mock('./newTracks', () => ({ freshness: { reset: vi.fn() } }));
vi.mock('./toast', () => ({ toast: vi.fn(), dropToastActions: vi.fn() }));
vi.mock('../core/storage', () => ({ kv: { get: async () => null, set: async () => {}, remove: async () => {} } }));

beforeEach(() => {
  fakeCatalog.reset.mockClear();
  vi.resetModules();
  fakeAuth.reset();
});

describe('startAccount', () => {
  it('the expired-login message has a Sign in button that opens the form (the app hands in how)', async () => {
    const { startAccount } = await import('./account');
    const { toast } = await import('./toast');
    const openSignIn = vi.fn();
    startAccount(openSignIn);
    fakeAuth.emit(false, 'expired');
    const action = vi.mocked(toast).mock.calls.at(-1)?.[2];
    expect(action?.label).toBe('Sign in');
    action?.run();
    expect(openSignIn).toHaveBeenCalledOnce();
  });

  it('an expired login is kept for Settings → Account until a sign-in or Dismiss', async () => {
    const { startAccount, loginExpired, dismissLoginExpired } = await import('./account');
    startAccount();
    expect(loginExpired.value).toBe(false);
    fakeAuth.emit(false, 'expired');
    expect(loginExpired.value).toBe(true);
    fakeAuth.emit(true, 'signIn');
    expect(loginExpired.value).toBe(false);
    fakeAuth.emit(false, 'expired');
    dismissLoginExpired();
    expect(loginExpired.value).toBe(false);
    // A plain sign-out isn't an expiry.
    fakeAuth.emit(true, 'signIn');
    fakeAuth.emit(false, 'signOut');
    expect(loginExpired.value).toBe(false);
  });

  it('signed out at startup: the list of a sign-out the app did not live to finish goes', async () => {
    fakeAuth.uid = null;
    const { startAccount } = await import('./account');
    startAccount();
    expect(fakeCatalog.reset).toHaveBeenCalledOnce();
  });

  it('signed out at startup: the lyrics cache drops members-only lyrics once the page is idle, not during startup', async () => {
    vi.useFakeTimers();
    try {
      fakeAuth.uid = null;
      const { startAccount } = await import('./account');
      const { lyrics } = await import('../data/lyrics');
      startAccount();
      expect(lyrics.dropMembersOnly).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2000);
      expect(lyrics.dropMembersOnly).toHaveBeenCalledTimes(1);
      // A sign-out drops them at once.
      fakeAuth.emit(true, 'signIn');
      fakeAuth.emit(false, 'signOut');
      expect(lyrics.dropMembersOnly).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("signed out at startup because the saved login couldn't be read: nothing members-only is dropped (the login is still there); a sign-out later drops as ever", async () => {
    vi.useFakeTimers();
    try {
      fakeAuth.uid = null;
      fakeAuth.unread = true;
      const { startAccount } = await import('./account');
      const { lyrics } = await import('../data/lyrics');
      startAccount();
      await vi.advanceTimersByTimeAsync(2000);
      expect(fakeCatalog.reset).not.toHaveBeenCalled();
      expect(lyrics.dropMembersOnly).not.toHaveBeenCalled();
      fakeAuth.emit(true, 'signIn');
      fakeAuth.emit(false, 'signOut');
      expect(lyrics.dropMembersOnly).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('genre tracks signed in (source.genreTracks)', () => {
  it('reads the catalog, without starting a refresh', async () => {
    await import('./account');
    const { source } = (await import('../data')) as unknown as { source: { genreTracks: (g: string) => Promise<{ genre: string }[]> } };
    fakeCatalog.refresh.mockClear();
    fakeCatalog.all.value = [{ genre: 'rock' }, { genre: 'pop' }];
    expect(await source.genreTracks('rock')).toEqual([{ genre: 'rock' }]);
    // A stale catalog refreshes in its own time: a genre doesn't wait for (or start) a download.
    expect(fakeCatalog.refresh).not.toHaveBeenCalled();
    // Nothing to read yet: then it loads it.
    fakeCatalog.all.value = [];
    await source.genreTracks('rock');
    expect(fakeCatalog.refresh).toHaveBeenCalledTimes(1);
  });
});
