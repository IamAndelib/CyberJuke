import { describe, expect, it, vi } from 'vitest';
import { AuthError, ME_URL, REFRESH_EARLY_MS, REFRESH_URL, SESSION_KEY, SIGN_IN_URL, authErrorCode, authErrorText, createAuth } from './auth';
import { REQUEST_TIMEOUT_MS } from './cyberspace';
import { memorySecureStore } from './secureStore';

const HOUR = 3600_000;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** An ID token as Firebase issues it: a JWT for `uid-1`, an hour long, told apart by `id`. */
const jwt = (id: string, claims: object = { user_id: 'uid-1', iat: 1000, exp: 4600 }) => `h.${btoa(JSON.stringify(claims)).replace(/=+$/, '')}.${id}`;
/** The API's error answer. */
const refused = (status: number, code: string) => json(status, { error: { code, message: code } });

interface Opts {
  username?: string | null;
  signIn?: (body: { email: string; password: string }) => Response;
  refresh?: (n: number) => Response | Promise<Response>;
  me?: () => Response;
  storeSetFails?: boolean;
  storeGetFails?: boolean;
}

function setup(o: Opts = {}) {
  let clock = Date.UTC(2026, 9, 8, 12);
  const timers: { fn: () => void; at: number; id: number }[] = [];
  let nextId = 1;
  const store = memorySecureStore();
  const set = vi.fn(store.set);
  if (o.storeSetFails) set.mockRejectedValue(Object.assign(new Error('UNAVAILABLE'), { code: 'UNAVAILABLE' }));
  let refreshes = 0;
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const u = String(url);
    if (u === SIGN_IN_URL) {
      const body = JSON.parse(String(init!.body));
      if (o.signIn) return o.signIn(body);
      return json(200, { data: { idToken: jwt('id-1'), refreshToken: 'rt-1' } });
    }
    if (u === REFRESH_URL) {
      refreshes++;
      return o.refresh ? o.refresh(refreshes) : json(200, { data: { idToken: jwt(`id-r${refreshes}`) } });
    }
    if (u === ME_URL) {
      if (o.me) return o.me();
      return o.username === null ? refused(500, 'INTERNAL_ERROR') : json(200, { data: { username: o.username ?? 'nightowl' } });
    }
    throw new Error('unexpected ' + u);
  });
  const auth = createAuth({
    store: { get: o.storeGetFails ? () => Promise.reject(new Error('UNAVAILABLE')) : store.get, set, remove: (o) => store.remove(o) },
    fetch: fetch as unknown as typeof globalThis.fetch,
    now: () => clock,
    setTimer: (fn, ms) => {
      const t = { fn, at: clock + ms, id: nextId++ };
      timers.push(t);
      return t.id;
    },
    clearTimer: (id) => {
      const i = timers.findIndex((t) => t.id === id);
      if (i >= 0) timers.splice(i, 1);
    },
  });
  const changes: [boolean, string][] = [];
  auth.onChange((s, r) => changes.push([s, r]));
  return {
    auth,
    fetch,
    store,
    set,
    changes,
    timers,
    now: () => clock,
    refreshCount: () => refreshes,
    tick: async (ms: number) => {
      clock += ms;
      for (const t of timers.filter((x) => x.at <= clock)) {
        timers.splice(timers.indexOf(t), 1);
        t.fn();
      }
      await new Promise((r) => setTimeout(r, 0));
    },
  };
}

describe('auth: sign in', () => {
  it('signs in with email and password, reads @username, and keeps only the refresh token', async () => {
    const s = setup();
    await s.auth.restore();
    expect(s.auth.state.value.status).toBe('signedOut');
    const user = await s.auth.signIn(' me@example.com ', 'hunter2-secret');
    expect(user).toEqual({ uid: 'uid-1', name: '@nightowl', saved: true });
    expect(s.auth.state.value).toEqual({ status: 'signedIn', user: { uid: 'uid-1', name: '@nightowl' } });
    expect(s.changes).toEqual([[true, 'signIn']]);
    // The request: email trimmed.
    const body = JSON.parse(String(s.fetch.mock.calls[0][1]!.body));
    expect(body).toEqual({ email: 'me@example.com', password: 'hunter2-secret' });
    // The profile is read with the token.
    expect((s.fetch.mock.calls[1][1]!.headers as Record<string, string>).Authorization).toBe(`Bearer ${jwt('id-1')}`);
    // Stored: no password, no ID token.
    const { value } = await s.store.get({ key: SESSION_KEY });
    expect(JSON.parse(value!)).toEqual({ v: 1, uid: 'uid-1', name: '@nightowl', refreshToken: 'rt-1' });
    expect(value).not.toContain('hunter2');
    expect(value).not.toContain(jwt('id-1'));
    expect(value).not.toContain('idToken');
    expect(await s.auth.token()).toBe(jwt('id-1'));
  });

  it('falls back to the email when the username cannot be read', async () => {
    const s = setup({ username: null });
    expect((await s.auth.signIn('me@example.com', 'pw')).name).toBe('me@example.com');
  });

  it('stays signed in for this session when the login cannot be saved', async () => {
    const s = setup({ storeSetFails: true });
    const user = await s.auth.signIn('me@example.com', 'pw');
    expect(user.saved).toBe(false);
    expect(s.auth.signedIn()).toBe(true);
    expect((await s.store.get({ key: SESSION_KEY })).value).toBeNull();
  });

  it("maps the API's errors to friendly text", async () => {
    const cases: [number, string, string][] = [
      [401, 'UNAUTHORIZED', 'Wrong email or password.'],
      [400, 'VALIDATION_ERROR', 'Wrong email or password.'],
      [429, 'RATE_LIMITED', 'Too many attempts. Wait a few minutes, then try again.'],
      [403, 'BANNED', 'This Cyberspace account has been disabled.'],
      [403, 'FORBIDDEN', 'This Cyberspace account was deleted.'],
      [403, 'EMAIL_NOT_VERIFIED', 'Verify your email first: open the link Cyberspace sent you, then sign in.'],
      [500, 'INTERNAL_ERROR', "Couldn't sign in right now. Try again later."],
    ];
    for (const [status, code, text] of cases) {
      const s = setup({ signIn: () => refused(status, code) });
      const err = await s.auth.signIn('a@b.c', 'pw').catch((e) => e);
      expect(err).toBeInstanceOf(AuthError);
      expect(err.message).toBe(text);
      expect(s.auth.signedIn()).toBe(false);
      expect(s.changes).toEqual([]);
    }
  });

  it("an email not verified yet can't sign in, though the login itself answers: nothing is kept", async () => {
    const s = setup({ me: () => refused(403, 'EMAIL_NOT_VERIFIED') });
    await expect(s.auth.signIn('a@b.c', 'pw')).rejects.toMatchObject({ code: 'NOT_VERIFIED' });
    expect(s.auth.signedIn()).toBe(false);
    expect((await s.store.get({ key: SESSION_KEY })).value).toBeNull();
  });

  it('an answer without tokens, or with a token for no one, is no sign-in', async () => {
    for (const data of [{}, { idToken: jwt('x') }, { idToken: 'junk', refreshToken: 'r' }, { idToken: jwt('x', {}), refreshToken: 'r' }]) {
      const s = setup({ signIn: () => json(200, { data }) });
      await expect(s.auth.signIn('a@b.c', 'pw')).rejects.toMatchObject({ code: 'UNKNOWN' });
      expect(s.auth.signedIn()).toBe(false);
    }
  });

  it('reports a network failure as NETWORK (offline)', async () => {
    const s = setup({
      signIn: () => {
        throw new TypeError('Failed to fetch');
      },
    });
    const err = await s.auth.signIn('a@b.c', 'pw').catch((e) => e);
    expect(err.code).toBe('NETWORK');
    expect(err.offline).toBe(true);
    expect(err.message).toBe(authErrorText('NETWORK'));
  });

  it('asks for both fields before sending anything', async () => {
    const s = setup();
    await expect(s.auth.signIn('', 'pw')).rejects.toMatchObject({ code: 'MISSING_FIELDS' });
    await expect(s.auth.signIn('a@b.c', '')).rejects.toMatchObject({ code: 'MISSING_FIELDS' });
    expect(s.fetch).not.toHaveBeenCalled();
  });

  it('authErrorCode goes by the code for a 403, else by the status', () => {
    expect(authErrorCode(403, 'BANNED')).toBe('USER_DISABLED');
    expect(authErrorCode(403)).toBe('UNKNOWN');
    expect(authErrorCode(401)).toBe('BAD_CREDENTIALS');
  });
});

describe('auth: token refresh', () => {
  it('refreshes REFRESH_EARLY_MS before expiry (timer), and on use when near expiry', async () => {
    const s = setup();
    await s.auth.signIn('a@b.c', 'pw');
    // A timer is set for expiry - 5 min.
    expect(s.timers).toHaveLength(1);
    await s.tick(HOUR - REFRESH_EARLY_MS - 1);
    expect(s.refreshCount()).toBe(0);
    expect(await s.auth.token()).toBe(jwt('id-1'));
    await s.tick(1);
    expect(s.refreshCount()).toBe(1);
    expect(await s.auth.token()).toBe(jwt('id-r1'));
    expect(JSON.parse(String(s.fetch.mock.calls.find((c) => c[0] === REFRESH_URL)![1]!.body))).toEqual({ refreshToken: 'rt-1' });
    // The next timer follows the new token.
    expect(s.timers).toHaveLength(1);
    // With timers paused (app in background), token() refreshes on use past the margin.
    s.timers.length = 0;
    await s.tick(HOUR - REFRESH_EARLY_MS + 10);
    expect(await s.auth.token()).toBe(jwt('id-r2'));
  });

  it('refreshNow (after a 401) gets a new token; concurrent refreshes share one request', async () => {
    const s = setup();
    await s.auth.signIn('a@b.c', 'pw');
    const [a, b] = await Promise.all([s.auth.refreshNow(), s.auth.refreshNow()]);
    expect(a).toBe(jwt('id-r1'));
    expect(b).toBe(jwt('id-r1'));
    expect(s.refreshCount()).toBe(1);
  });

  it('a rejected refresh token signs out (expired) and clears the store', async () => {
    const s = setup({ refresh: () => refused(401, 'UNAUTHORIZED') });
    await s.auth.signIn('a@b.c', 'pw');
    expect(await s.auth.refreshNow()).toBeNull();
    expect(s.auth.signedIn()).toBe(false);
    expect(s.changes).toEqual([
      [true, 'signIn'],
      [false, 'expired'],
    ]);
    expect((await s.store.get({ key: SESSION_KEY })).value).toBeNull();
  });

  it('an account banned or deleted since, or a token the API no longer takes, signs out too', async () => {
    for (const [status, code] of [
      [403, 'BANNED'],
      [403, 'FORBIDDEN'],
      [400, 'VALIDATION_ERROR'],
    ] as const) {
      const s = setup({ refresh: () => refused(status, code) });
      await s.auth.signIn('a@b.c', 'pw');
      expect(await s.auth.refreshNow()).toBeNull();
      expect(s.changes.at(-1)).toEqual([false, 'expired']);
    }
  });

  it("a server error, a limit or a proxy's page keeps the session (retried later)", async () => {
    for (const answer of [
      () => refused(500, 'INTERNAL_ERROR'),
      () => refused(429, 'RATE_LIMITED'),
      () => new Response('<html>bad gateway</html>', { status: 400 }),
    ]) {
      const s = setup({ refresh: answer });
      await s.auth.signIn('a@b.c', 'pw');
      await expect(s.auth.refreshNow()).rejects.toMatchObject({ offline: false });
      expect(s.auth.signedIn()).toBe(true);
    }
  });

  it('a refresh that is never answered gives up in time, and the next use sends another', async () => {
    const s = setup({ refresh: (n) => (n === 1 ? new Promise<Response>(() => {}) : json(200, { data: { idToken: jwt('id-2') } })) });
    await s.auth.signIn('a@b.c', 'pw');
    const hung = expect(s.auth.refreshNow()).rejects.toMatchObject({ code: 'NETWORK' });
    await s.tick(REQUEST_TIMEOUT_MS);
    await hung;
    expect(await s.auth.refreshNow()).toBe(jwt('id-2'));
    expect(s.refreshCount()).toBe(2);
  });

  it('two requests turned down with one token: the second gets the token the first had made, not another refresh', async () => {
    const s = setup();
    await s.auth.signIn('a@b.c', 'pw');
    expect(await s.auth.refreshNow(jwt('id-1'))).toBe(jwt('id-r1'));
    expect(await s.auth.refreshNow(jwt('id-1'))).toBe(jwt('id-r1'));
    expect(s.refreshCount()).toBe(1);
  });

  it.each([
    ['very short', 60],
    ['absurdly long', 3e7],
  ])("a token that says it lasts %s doesn't set off refresh after refresh", async (_, seconds) => {
    const s = setup({ refresh: () => json(200, { data: { idToken: jwt('odd', { user_id: 'uid-1', iat: 0, exp: seconds }) } }) });
    await s.auth.signIn('a@b.c', 'pw');
    await s.auth.refreshNow();
    expect(s.timers[0].at - s.now()).toBeGreaterThanOrEqual(5 * 60_000);
    expect(s.timers[0].at - s.now()).toBeLessThan(2 ** 31);
  });

  it('a refresh that fails offline keeps the session', async () => {
    const s = setup({
      refresh: () => {
        throw new TypeError('Failed to fetch');
      },
    });
    await s.auth.signIn('a@b.c', 'pw');
    await expect(s.auth.refreshNow()).rejects.toMatchObject({ code: 'NETWORK' });
    expect(s.auth.signedIn()).toBe(true);
  });
});

describe('auth: restore and sign out', () => {
  it('restores a saved session and starts the token refresh at once; the first use waits for that one', async () => {
    let release!: (r: Response) => void;
    const s = setup({ refresh: () => new Promise<Response>((r) => (release = r)) });
    await s.store.set({ key: SESSION_KEY, value: JSON.stringify({ v: 1, uid: 'uid-1', name: '@nightowl', refreshToken: 'rt-1' }) });
    await s.auth.restore();
    expect(s.auth.state.value).toEqual({ status: 'signedIn', user: { uid: 'uid-1', name: '@nightowl' } });
    expect(s.changes).toEqual([]);
    // Already on its way before anything asked for a token.
    expect(s.refreshCount()).toBe(1);
    const token = s.auth.token();
    await new Promise((r) => setTimeout(r, 0));
    // The first request shares it rather than sending a second refresh after it.
    expect(s.refreshCount()).toBe(1);
    release(json(200, { data: { idToken: jwt('id-r1') } }));
    expect(await token).toBe(jwt('id-r1'));
    expect(s.refreshCount()).toBe(1);
    // The ID token stays in memory: only the refresh token is saved.
    expect((await s.store.get({ key: SESSION_KEY })).value).not.toContain('id-r1');
  });

  it('restores a session whose login has expired: the background refresh signs out (expired)', async () => {
    const s = setup({ refresh: () => refused(401, 'UNAUTHORIZED') });
    await s.store.set({ key: SESSION_KEY, value: JSON.stringify({ v: 1, uid: 'uid-1', name: '@nightowl', refreshToken: 'rt-1' }) });
    await s.auth.restore();
    await vi.waitFor(() => expect(s.changes).toEqual([[false, 'expired']]));
    expect(s.auth.signedIn()).toBe(false);
    expect(await s.auth.token()).toBeNull();
  });

  it('restores a session offline: the failed background refresh keeps it, and the next use tries again', async () => {
    const s = setup({
      refresh: (n) => {
        if (n === 1) throw new TypeError('Failed to fetch');
        return json(200, { data: { idToken: jwt('id-r2') } });
      },
    });
    await s.store.set({ key: SESSION_KEY, value: JSON.stringify({ v: 1, uid: 'uid-1', name: '@nightowl', refreshToken: 'rt-1' }) });
    await s.auth.restore();
    await new Promise((r) => setTimeout(r, 0));
    expect(s.auth.signedIn()).toBe(true);
    expect(await s.auth.token()).toBe(jwt('id-r2'));
  });

  it('restores nothing when signed out: no request', async () => {
    const s = setup();
    await s.auth.restore();
    expect(s.auth.state.value.status).toBe('signedOut');
    expect(s.fetch).not.toHaveBeenCalled();
  });

  it('ignores a missing or unreadable saved session', async () => {
    const s = setup();
    await s.store.set({ key: SESSION_KEY, value: 'garbage' });
    await s.auth.restore();
    expect(s.auth.state.value.status).toBe('signedOut');
  });

  it("a saved login that can't be read starts signed out, known as unread (it's still on the phone); one that is missing or garbage is not", async () => {
    const s = setup({ storeGetFails: true });
    await s.auth.restore();
    expect(s.auth.state.value.status).toBe('signedOut');
    expect(s.auth.loginUnread()).toBe(true);
    // Signing in after: read, as any sign-in is.
    await s.auth.signIn('a@b.c', 'pw');
    expect(s.auth.loginUnread()).toBe(false);
    const none = setup();
    await none.auth.restore();
    expect(none.auth.loginUnread()).toBe(false);
    const garbage = setup();
    await garbage.store.set({ key: SESSION_KEY, value: 'garbage' });
    await garbage.auth.restore();
    expect(garbage.auth.loginUnread()).toBe(false);
  });

  it('sign out forgets the token and tells listeners', async () => {
    const s = setup();
    await s.auth.signIn('a@b.c', 'pw');
    await s.auth.signOut();
    expect(s.auth.signedIn()).toBe(false);
    expect(await s.auth.token()).toBeNull();
    expect((await s.store.get({ key: SESSION_KEY })).value).toBeNull();
    expect(s.changes.at(-1)).toEqual([false, 'signOut']);
    expect(s.timers).toHaveLength(0);
  });

  it('sign out overwrites the saved session when the store refuses to delete it', async () => {
    const s = setup();
    await s.auth.signIn('a@b.c', 'pw');
    const removing = vi.spyOn(s.store, 'remove');
    removing.mockRejectedValueOnce(new Error('KEYSTORE'));
    await s.auth.signOut();
    expect(s.auth.signedIn()).toBe(false);
    expect((await s.store.get({ key: SESSION_KEY })).value).toBe('');
    // Nothing to restore from it.
    await s.auth.restore();
    expect(s.auth.state.value.status).toBe('signedOut');
  });

  it('a refresh still running when signing out cannot revive the session', async () => {
    let release!: (r: Response) => void;
    const s = setup({ refresh: () => new Promise<Response>((r) => (release = r)) });
    await s.auth.signIn('a@b.c', 'pw');
    const p = s.auth.refreshNow();
    await new Promise((r) => setTimeout(r, 0));
    await s.auth.signOut();
    release(json(200, { data: { idToken: jwt('late') } }));
    expect(await p).toBeNull();
    expect(s.auth.signedIn()).toBe(false);
  });
});
