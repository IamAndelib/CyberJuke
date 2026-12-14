/**
 * "Sign in to Cyberspace": the API's own login (email and password). The Jukebox needs it;
 * the rest of the app doesn't.
 *
 * - The password goes only to the API's login endpoint. It is never stored, logged or kept
 *   after the request.
 * - What is kept: the refresh token, the user id and the display name, in the
 *   SecureStore (Android Keystore-encrypted; memory only in the browser build).
 * - The ID token (1 hour) lives in memory. It is refreshed REFRESH_EARLY_MS before it
 *   expires (a timer, and on use), and again when the API answers 401.
 * - A refresh token the server rejects (expired, revoked, account banned or deleted) signs out.
 */
import { computed, signal, type ReadonlySignal } from '@preact/signals';
import { isObj } from '../core/guards';
import { API_URL, REQUEST_TIMEOUT_MS, apiErrorCode } from './cyberspace';
import { secureStore, type SecureStorePlugin } from './secureStore';

export const SIGN_IN_URL = `${API_URL}/auth/login`;
export const REFRESH_URL = `${API_URL}/auth/refresh`;
export const ME_URL = `${API_URL}/users/me`;
/** Where new accounts are made (the site's own sign-up). */
export const SIGN_UP_URL = 'https://cyberspace.online/?signup=1';

/** SecureStore key of the saved session. */
export const SESSION_KEY = 'cyberspace.session';
/** Refresh the ID token this long before it expires. */
export const REFRESH_EARLY_MS = 5 * 60 * 1000;
/** Used when a token doesn't say how long it lasts. */
const DEFAULT_TTL_S = 3600;
/** A token is taken to last at least and at most this long, so a strange one can't set off refresh after refresh. */
const MIN_TTL_MS = 10 * 60 * 1000;
const MAX_TTL_MS = 24 * 60 * 60 * 1000;

// ---- Errors ---------------------------------------------------------------------------

type AuthErrorCode =
  'BAD_CREDENTIALS' | 'NOT_VERIFIED' | 'TOO_MANY_ATTEMPTS' | 'USER_DISABLED' | 'USER_DELETED' | 'MISSING_FIELDS' | 'NETWORK' | 'SESSION_EXPIRED' | 'UNKNOWN';

export class AuthError extends Error {
  constructor(
    readonly code: AuthErrorCode,
    message: string = authErrorText(code),
  ) {
    super(message);
    this.name = 'AuthError';
  }
  get offline(): boolean {
    return this.code === 'NETWORK';
  }
}

/** Why the API refused a login: its error code says which 403 it is, the status the rest. */
export function authErrorCode(status: number, code?: string): AuthErrorCode {
  if (code === 'EMAIL_NOT_VERIFIED') return 'NOT_VERIFIED';
  if (code === 'BANNED') return 'USER_DISABLED';
  if (code === 'FORBIDDEN') return 'USER_DELETED';
  if (status === 429) return 'TOO_MANY_ATTEMPTS';
  return status === 400 || status === 401 || status === 404 ? 'BAD_CREDENTIALS' : 'UNKNOWN';
}

/** What the sign-in form shows. */
export function authErrorText(code: AuthErrorCode): string {
  switch (code) {
    case 'BAD_CREDENTIALS':
      return 'Wrong email or password.';
    case 'NOT_VERIFIED':
      return 'Verify your email first: open the link Cyberspace sent you, then sign in.';
    case 'TOO_MANY_ATTEMPTS':
      return 'Too many attempts. Wait a few minutes, then try again.';
    case 'USER_DISABLED':
      return 'This Cyberspace account has been disabled.';
    case 'USER_DELETED':
      return 'This Cyberspace account was deleted.';
    case 'MISSING_FIELDS':
      return 'Enter your email and password.';
    case 'NETWORK':
      return "Couldn't reach Cyberspace. Check your connection and try again.";
    case 'SESSION_EXPIRED':
      return 'Your Cyberspace login expired. Sign in again.';
    default:
      return "Couldn't sign in right now. Try again later.";
  }
}

/** Who an ID token (a JWT) is for and how long it lasts; its signature is the server's business. */
function claimsOf(idToken: string): { uid: string | null; ttlMs: number } {
  let c: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(atob(idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (isObj(parsed)) c = parsed;
  } catch {
    /* not a JWT: no id, the default lifetime */
  }
  const uid = c.user_id ?? c.sub;
  // Its own two times, not this phone's clock, which can be wrong.
  const ttl = Number(c.exp) - Number(c.iat);
  return { uid: typeof uid === 'string' && uid ? uid : null, ttlMs: Math.min(Math.max((ttl > 0 ? ttl : DEFAULT_TTL_S) * 1000, MIN_TTL_MS), MAX_TTL_MS) };
}

// ---- State ----------------------------------------------------------------------------

type AuthStatus = 'restoring' | 'signedOut' | 'signedIn';

interface AuthUser {
  uid: string;
  /** "@username", or the email when the username couldn't be read. */
  name: string;
}

interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
}

interface Session {
  uid: string;
  name: string;
  refreshToken: string;
  idToken: string | null;
  /** When idToken expires (ms since epoch); 0 when there is none. */
  expiresAt: number;
}

/** What is saved in the SecureStore. Never the password, never the ID token. */
interface Saved {
  v: 1;
  uid: string;
  name: string;
  refreshToken: string;
}

type AuthChangeReason = 'signIn' | 'signOut' | 'expired';

interface AuthDeps {
  store: Pick<SecureStorePlugin, 'get' | 'set' | 'remove'>;
  fetch?: typeof fetch;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
}

export interface Auth {
  state: ReadonlySignal<AuthState>;
  signedIn(): boolean;
  /**
   * Signed out because the saved login couldn't be read at startup (the secure store failed): it is still on the
   * phone, so nothing that a sign-out drops goes. False again after a sign-in.
   */
  loginUnread(): boolean;
  /**
   * Read a saved session at startup. Never rejects. With one, a new ID token is asked
   * for right away, in the background: the first signed-in request (token()) waits for
   * that refresh instead of starting its own after it.
   */
  restore(): Promise<void>;
  /**
   * Sign in; rejects with an AuthError. The password is not kept. `saved` is false
   * when the login couldn't be stored on the phone: signed in for this session only.
   */
  signIn(email: string, password: string): Promise<AuthUser & { saved: boolean }>;
  signOut(): Promise<void>;
  /** A valid ID token (refreshed first when it's about to expire), or null when signed out. */
  token(): Promise<string | null>;
  /**
   * Refresh now: the API turned `rejected` down. Another request may have had it replaced
   * already: that one, then. Null when signed out (or the session ended).
   */
  refreshNow(rejected?: string): Promise<string | null>;
  /** Called after every sign-in and sign-out (including an expired session). */
  onChange(fn: (signedIn: boolean, reason: AuthChangeReason) => void): () => void;
}

/** An API answer's `data`, or an empty object. */
function dataOf(json: unknown): Record<string, unknown> {
  return isObj(json) && isObj(json.data) ? json.data : {};
}

export function createAuth(deps: AuthDeps): Auth {
  const fetchFn = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  const state = signal<AuthState>({ status: 'restoring', user: null });
  const listeners = new Set<(signedIn: boolean, reason: AuthChangeReason) => void>();
  let session: Session | null = null;
  let unread = false;
  let refreshing: Promise<string | null> | null = null;
  let timer: unknown = null;
  /** Bumped on every sign-in/out, so a refresh that started before can't revive a session. */
  let epoch = 0;

  const emit = (signedIn: boolean, reason: AuthChangeReason) => {
    for (const fn of [...listeners]) {
      try {
        fn(signedIn, reason);
      } catch {
        /* a listener's failure doesn't stop the others */
      }
    }
  };

  const publish = () => {
    state.value = session ? { status: 'signedIn', user: { uid: session.uid, name: session.name } } : { status: 'signedOut', user: null };
  };

  /** Store the session; false when the store refused (e.g. UNAVAILABLE). */
  const save = (s: Session): Promise<boolean> => {
    const saved: Saved = { v: 1, uid: s.uid, name: s.name, refreshToken: s.refreshToken };
    return deps.store
      .set({ key: SESSION_KEY, value: JSON.stringify(saved) })
      .then(() => true)
      .catch(() => false);
  };

  const stopTimer = () => {
    if (timer != null) clearTimer(timer);
    timer = null;
  };

  const schedule = () => {
    stopTimer();
    if (!session?.idToken) return;
    const wait = Math.max(0, session.expiresAt - REFRESH_EARLY_MS - now());
    timer = setTimer(() => {
      timer = null;
      void refresh().catch(() => {
        /* offline: token() retries on next use */
      });
    }, wait);
  };

  /**
   * Delete the saved session. If the store refuses the delete, overwrite it with an
   * empty value, so no refresh token is left behind either way.
   */
  const forget = async (): Promise<void> => {
    try {
      await deps.store.remove({ key: SESSION_KEY });
    } catch {
      await deps.store.set({ key: SESSION_KEY, value: '' }).catch(() => {});
    }
  };

  const end = async (reason: AuthChangeReason) => {
    const had = !!session;
    epoch++;
    session = null;
    refreshing = null;
    stopTimer();
    await forget();
    publish();
    if (had) emit(false, reason);
  };

  async function ask(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; json: unknown }> {
    // One that never answers would hold every request that waits for the token.
    const ctl = new AbortController();
    const timer = setTimer(() => ctl.abort(), REQUEST_TIMEOUT_MS);
    let res: Response;
    let text: string;
    try {
      const lost = new Promise<never>((_, reject) => ctl.signal.addEventListener('abort', () => reject(ctl.signal.reason)));
      // Never kept in the WebView's cache, nor sent on to another address.
      res = await Promise.race([fetchFn(url, { ...init, cache: 'no-store', redirect: 'error', signal: ctl.signal }), lost]);
      text = await Promise.race([res.text(), lost]);
    } catch {
      throw new AuthError('NETWORK');
    } finally {
      clearTimer(timer);
    }
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* empty or not JSON */
    }
    return { ok: res.ok, status: res.status, json };
  }

  const post = (url: string, body: object) => ask(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  function refresh(): Promise<string | null> {
    if (!session) return Promise.resolve(null);
    if (refreshing) return refreshing;
    const mine = epoch;
    const rt = session.refreshToken;
    refreshing = (async () => {
      const r = await post(REFRESH_URL, { refreshToken: rt });
      if (mine !== epoch || !session) return null;
      const { idToken } = dataOf(r.json);
      if (!r.ok || typeof idToken !== 'string') {
        // The API itself turned the login down (one of its own errors, not a proxy's page):
        // sign out. Anything else (a 5xx, too many requests) is retried later.
        if ([400, 401, 403].includes(r.status) && apiErrorCode(r.json)) {
          await end('expired');
          return null;
        }
        // An answer did come: not offline.
        throw new AuthError(r.status === 429 ? 'TOO_MANY_ATTEMPTS' : 'UNKNOWN');
      }
      session.idToken = idToken;
      session.expiresAt = now() + claimsOf(idToken).ttlMs;
      schedule();
      return session.idToken;
    })().finally(() => {
      if (mine === epoch) refreshing = null;
    });
    return refreshing;
  }

  /** "@username", or null when it can't be read. An account the API won't serve yet (its email not verified) can't sign in. */
  async function username(idToken: string): Promise<string | null> {
    const r = await ask(ME_URL, { headers: { Authorization: `Bearer ${idToken}` } }).catch(() => null);
    if (r && authErrorCode(r.status, apiErrorCode(r.json)) === 'NOT_VERIFIED') throw new AuthError('NOT_VERIFIED');
    const u = r ? dataOf(r.json).username : null;
    return typeof u === 'string' && u.trim() ? '@' + u.trim().replace(/^@/, '') : null;
  }

  return {
    state,
    signedIn: () => !!session,
    loginUnread: () => unread,

    async restore() {
      let value: string | null = null;
      try {
        ({ value } = await deps.store.get({ key: SESSION_KEY }));
      } catch {
        unread = true;
      }
      try {
        const s = value ? (JSON.parse(value) as Partial<Saved>) : null;
        if (s && s.v === 1 && typeof s.uid === 'string' && typeof s.refreshToken === 'string' && s.refreshToken) {
          session = {
            uid: s.uid,
            name: typeof s.name === 'string' && s.name ? s.name : 'your account',
            refreshToken: s.refreshToken,
            idToken: null,
            expiresAt: 0,
          };
        }
      } catch {
        session = null;
      }
      publish();
      if (session) {
        void refresh().catch(() => {
          /* offline: token() retries on next use */
        });
      }
    },

    async signIn(email, password) {
      const e = email.trim();
      if (!e || !password) throw new AuthError('MISSING_FIELDS');
      const r = await post(SIGN_IN_URL, { email: e, password });
      const { idToken, refreshToken } = dataOf(r.json);
      if (!r.ok) throw new AuthError(authErrorCode(r.status, apiErrorCode(r.json)));
      if (typeof idToken !== 'string' || typeof refreshToken !== 'string') throw new AuthError('UNKNOWN');
      const { uid, ttlMs } = claimsOf(idToken);
      if (!uid) throw new AuthError('UNKNOWN');
      const name = (await username(idToken)) ?? e;
      epoch++;
      refreshing = null;
      unread = false;
      session = { uid, name, refreshToken, idToken, expiresAt: now() + ttlMs };
      // Can't be stored (Keystore unavailable): signed in until the app closes.
      const saved = await save(session);
      if (!saved) await forget();
      schedule();
      publish();
      emit(true, 'signIn');
      return { uid: session.uid, name: session.name, saved };
    },

    signOut: () => end('signOut'),

    async token() {
      if (!session) return null;
      if (session.idToken && now() < session.expiresAt - REFRESH_EARLY_MS) return session.idToken;
      return refresh();
    },

    async refreshNow(rejected) {
      if (!session) return null;
      if (rejected && session.idToken && session.idToken !== rejected) return session.idToken;
      // A refresh already running (started after the failed request) is good enough.
      if (refreshing) return refreshing;
      session.idToken = null;
      session.expiresAt = 0;
      return refresh();
    },

    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

/** The app's Cyberspace login. */
export const auth = createAuth({ store: secureStore });
export const isSignedIn = computed(() => auth.state.value.status === 'signedIn');
