import type { Page, Route } from '@playwright/test';
import { LISTENER, authUser, buildDataset, type Dataset, type Doc } from './data';

/**
 * Cyberspace's API, faked: `GET /v1/posts` over the synthetic dataset (as the app asks for
 * it: audio=1, limit, cursor), `GET /v1/users/me`, and the login and its refresh. Nothing
 * reaches the network. LISTENER sees only the public posts; the other accounts all of them.
 *
 * Sign-in errors by input: password "wrong" → 401, email starting "busy" → 429, "new" → an
 * email not verified yet, "offline" → the request fails. `rejectFirstToken`: the first ID
 * token gets one 401 from the list.
 *
 * A slow or broken network is the backend's doing (`delay`, `failNext`, `failPages`, `offline`): Chromium's
 * network throttling (CDP) doesn't apply to responses the test supplies through `page.route`.
 */
export interface BackendOptions {
  rejectFirstToken?: boolean;
  /** Extra latency for the post lists, ms (the start value of `Backend.delay`). */
  delay?: number;
  /**
   * The Jukebox has MP3 posts too (MP3_POSTS). Off by default: an MP3 plays in a real audio
   * element, in real time, which a test on the faked clock can't move on.
   */
  mp3?: boolean;
}

/** A list of posts asked for. */
export interface PostsQuery {
  limit: number;
  /** The post a later page starts after; null for a first page. */
  cursor: string | null;
}

export interface Backend {
  calls: { signIn: number; refresh: number; posts: number; unauthorized: number };
  /** Authorization headers of the lists asked for, in order. */
  tokens: string[];
  /** Every list asked for. */
  queries: PostsQuery[];
  /** Make the lists fail (as if offline) until set back to false. */
  offline: boolean;
  /** Extra latency for every list from now on, ms (a slow network). */
  delay: number;
  /** Drop the next n lists without an answer (a connection that breaks mid-handover), then answer again. */
  failNext: number;
  /** Drop every request for a later page until set back to false; first pages still load. */
  failPages: boolean;
  /** Posts made since the test began (`newPost`): every list has them too. */
  posts: Doc[];
}

const API = 'https://api.cyberspace.online/v1/';
/** The lists of posts, for a test's own `page.route` (then `route.fallback()`). */
export const POSTS_URL = /^https:\/\/api\.cyberspace\.online\/v1\/posts\?/;
/** What a request to POSTS_URL asks for; null for its CORS preflight. */
export function postsQuery(route: Pick<Route, 'request'>): PostsQuery | null {
  const r = route.request();
  if (r.method() !== 'GET') return null;
  const q = new URL(r.url()).searchParams;
  return { limit: Number(q.get('limit') ?? 20), cursor: q.get('cursor') };
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'Content-Type,Authorization',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};
/** An answer as the API gives it. */
export const apiJson = (status: number, body: unknown) => ({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
const refused = (status: number, code: string) => apiJson(status, { error: { code, message: code } });

const shared = new Map<boolean, Dataset>();
/** One dataset per worker and kind (it only depends on the hour). */
function dataset(mp3: boolean): Dataset {
  let d = shared.get(mp3);
  if (!d) shared.set(mp3, (d = buildDataset(undefined, { mp3 })));
  return d;
}

/** Newest first; ties by id, descending. */
const byNewest = (a: Doc, b: Doc) => b.entry.createdAt.localeCompare(a.entry.createdAt) || (a.entry.postId < b.entry.postId ? 1 : -1);

/** An ID token for `uid`, the `n`th issued: a JWT, an hour long. */
export const fakeToken = (uid: string, n: number) => `h.${Buffer.from(JSON.stringify({ user_id: uid, iat: 0, exp: 3600 })).toString('base64url')}.fake-id-${n}`;

export async function stubBackend(page: Page, opts: BackendOptions = {}): Promise<Backend> {
  const data = dataset(opts.mp3 === true);
  const b: Backend = {
    calls: { signIn: 0, refresh: 0, posts: 0, unauthorized: 0 },
    tokens: [],
    queries: [],
    offline: false,
    delay: opts.delay ?? 0,
    failNext: 0,
    failPages: false,
    posts: [],
  };
  /** The tokens issued, and for whom. */
  const valid = new Map<string, string>();
  const issue = (uid: string) => {
    const t = fakeToken(uid, valid.size + 1);
    valid.set(t, uid);
    return t;
  };
  const preflight = (route: Route) => route.request().method() === 'OPTIONS' && (void route.fulfill({ status: 204, headers: CORS }), true);
  const bearer = async (route: Route) => (await route.request().allHeaders())['authorization'] ?? '';
  const uidOf = (auth: string) => valid.get(auth.replace(/^Bearer /, ''));

  await page.route(API + 'auth/login', async (route) => {
    if (preflight(route)) return;
    b.calls.signIn++;
    const { email = '', password } = route.request().postDataJSON() as { email?: string; password?: string };
    if (email.startsWith('offline')) return route.abort('internetdisconnected');
    if (email.startsWith('busy')) return route.fulfill(refused(429, 'RATE_LIMITED'));
    if (email.startsWith('new')) return route.fulfill(apiJson(200, { data: { idToken: issue('unverified'), refreshToken: 'unverified' } }));
    const user = authUser((u) => u.email === email && u.password === password);
    if (!user) return route.fulfill(refused(401, 'UNAUTHORIZED'));
    return route.fulfill(apiJson(200, { data: { idToken: issue(user.uid), refreshToken: user.refreshToken } }));
  });

  await page.route(API + 'auth/refresh', async (route) => {
    if (preflight(route)) return;
    b.calls.refresh++;
    const { refreshToken } = route.request().postDataJSON() as { refreshToken?: string };
    const user = authUser((u) => u.refreshToken === refreshToken);
    return route.fulfill(user ? apiJson(200, { data: { idToken: issue(user.uid) } }) : refused(401, 'UNAUTHORIZED'));
  });

  await page.route(API + 'users/me', async (route) => {
    if (preflight(route)) return;
    const uid = uidOf(await bearer(route));
    if (uid === 'unverified') return route.fulfill(refused(403, 'EMAIL_NOT_VERIFIED'));
    const user = authUser((u) => u.uid === uid);
    return route.fulfill(user ? apiJson(200, { data: { userId: user.uid, username: user.username } }) : refused(401, 'UNAUTHORIZED'));
  });

  await page.route(POSTS_URL, async (route) => {
    if (preflight(route)) return;
    if (b.offline) return route.abort('internetdisconnected');
    const q = postsQuery(route)!;
    b.queries.push(q);
    if (b.failNext > 0) {
      b.failNext--;
      return route.abort('connectionreset');
    }
    if (b.failPages && q.cursor) return route.abort('connectionreset');
    const auth = await bearer(route);
    if (b.delay) await new Promise((r) => setTimeout(r, b.delay));
    b.calls.posts++;
    b.tokens.push(auth);
    const uid = uidOf(auth);
    if (!uid || (opts.rejectFirstToken && auth.endsWith('.fake-id-1') && !b.calls.unauthorized)) {
      b.calls.unauthorized++;
      return route.fulfill(refused(401, 'UNAUTHORIZED'));
    }
    const all = [...data.docs, ...b.posts]
      .filter((d) => !d.hidden && d.entry.hasAudioAttachment && (d.entry.isPublic || uid !== LISTENER.uid))
      .sort(byNewest)
      .map((d) => d.entry);
    const from = q.cursor ? all.findIndex((e) => e.postId === q.cursor) + 1 : 0;
    const rows = all.slice(from, from + q.limit);
    return route.fulfill(apiJson(200, { data: rows, cursor: from + rows.length < all.length ? rows.at(-1)!.postId : null }));
  });
  return b;
}
