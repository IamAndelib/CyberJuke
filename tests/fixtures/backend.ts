import type { Page, Route } from '@playwright/test';
import { authUser, buildDataset, type Dataset, type Doc } from './data';
import { isPublicQuery, runQuery, type StructuredQuery } from './firestore';

/**
 * The Cyberspace backend, faked: Firestore runQuery over the synthetic dataset, the
 * users/{uid} doc, and the Firebase Auth login (identitytoolkit sign-in, securetoken
 * refresh). Nothing reaches the network.
 *
 * Sign-in errors by input: password "wrong" → INVALID_LOGIN_CREDENTIALS, email
 * starting "busy" → TOO_MANY_ATTEMPTS_TRY_LATER, email starting "offline" → the
 * request fails. `rejectFirstToken`: the first ID token gets one 401 from Firestore.
 *
 * A slow or broken network is the backend's doing (`delay`, `failNext`, `failPages`, `offline`): Chromium's
 * network throttling (CDP) doesn't apply to responses the test supplies through `page.route`.
 */
export interface BackendOptions {
  rejectFirstToken?: boolean;
  /** Extra latency for runQuery, ms (the start value of `Backend.delay`). */
  delay?: number;
  /**
   * The Jukebox has MP3 posts too (MP3_POSTS). Off by default: an MP3 plays in a real audio
   * element, in real time, which a test on the faked clock can't move on.
   */
  mp3?: boolean;
}

export interface Backend {
  calls: { signIn: number; refresh: number; members: number; unauthorized: number; public: number };
  /** Authorization headers of signed-in queries, in order. */
  tokens: string[];
  /** structuredQuery of every signed-in query. */
  memberBodies: StructuredQuery[];
  /** structuredQuery of every query. */
  queries: StructuredQuery[];
  /** Make runQuery fail (as if offline) until set back to false. */
  offline: boolean;
  /** Extra latency for every runQuery from now on, ms (a slow network). */
  delay: number;
  /** Drop the next n runQuery requests without an answer (a connection that breaks mid-handover), then answer again. */
  failNext: number;
  /** Drop every request for a later page (a query with `startAt`) until set back to false; first pages still load. */
  failPages: boolean;
  /** Posts made since the test began (`newPost`): every query sees them too. */
  posts: Doc[];
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

const shared = new Map<boolean, Dataset>();
/** One dataset per worker and kind (it only depends on the hour). */
function dataset(mp3: boolean): Dataset {
  let d = shared.get(mp3);
  if (!d) shared.set(mp3, (d = buildDataset(undefined, { mp3 })));
  return d;
}

export async function stubBackend(page: Page, opts: BackendOptions = {}): Promise<Backend> {
  const data = dataset(opts.mp3 === true);
  const b: Backend = {
    calls: { signIn: 0, refresh: 0, members: 0, unauthorized: 0, public: 0 },
    tokens: [],
    memberBodies: [],
    queries: [],
    offline: false,
    delay: opts.delay ?? 0,
    failNext: 0,
    failPages: false,
    posts: [],
  };
  let issued = 0;
  const valid = new Set<string>();
  let rejected = false;
  const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
  const preflight = (route: Route) => route.request().method() === 'OPTIONS' && (route.fulfill({ status: 204, headers: CORS }), true);

  await page.route(/^https:\/\/identitytoolkit\.googleapis\.com\//, async (route) => {
    if (preflight(route)) return;
    b.calls.signIn++;
    const body = JSON.parse(route.request().postData() ?? '{}');
    if (String(body.email).startsWith('offline')) return route.abort('internetdisconnected');
    if (String(body.email).startsWith('busy'))
      return route.fulfill(json(400, { error: { code: 400, message: 'TOO_MANY_ATTEMPTS_TRY_LATER : Access to this account has been temporarily disabled' } }));
    const user = authUser((u) => u.email === body.email && u.password === body.password);
    if (!user) return route.fulfill(json(400, { error: { code: 400, message: 'INVALID_LOGIN_CREDENTIALS' } }));
    const idToken = `fake-id-${++issued}`;
    valid.add(idToken);
    return route.fulfill(json(200, { idToken, refreshToken: user.refreshToken, expiresIn: '3600', localId: user.uid, email: user.email, registered: true }));
  });

  await page.route(/^https:\/\/securetoken\.googleapis\.com\//, async (route) => {
    if (preflight(route)) return;
    b.calls.refresh++;
    const form = new URLSearchParams(route.request().postData() ?? '');
    const user = authUser((u) => u.refreshToken === form.get('refresh_token'));
    if (form.get('grant_type') !== 'refresh_token' || !user) return route.fulfill(json(400, { error: { code: 400, message: 'INVALID_REFRESH_TOKEN' } }));
    const idToken = `fake-id-${++issued}`;
    valid.add(idToken);
    return route.fulfill(json(200, { id_token: idToken, refresh_token: user.refreshToken, expires_in: '3600', user_id: user.uid }));
  });

  await page.route(/^https:\/\/firestore\.googleapis\.com\/v1\/projects\/[^/]+\/databases\/\(default\)\/documents\/users\//, async (route) => {
    if (preflight(route)) return;
    const uid = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop() ?? '');
    const user = authUser((u) => u.uid === uid);
    if (!user) return route.fulfill(json(404, { error: { code: 404, message: 'NOT_FOUND' } }));
    return route.fulfill(json(200, { name: 'users/' + user.uid, fields: { username: { stringValue: user.username } } }));
  });

  await page.route(/^https:\/\/firestore\.googleapis\.com\/.*:runQuery/, async (route) => {
    if (preflight(route)) return;
    const req = route.request();
    if (b.offline) return route.abort('internetdisconnected');
    const q = (JSON.parse(req.postData() ?? '{}') as { structuredQuery: StructuredQuery }).structuredQuery;
    b.queries.push(q);
    if (b.failNext > 0) {
      b.failNext--;
      return route.abort('connectionreset');
    }
    if (b.failPages && q.startAt) return route.abort('connectionreset');
    const auth = (await req.allHeaders())['authorization'];
    if (b.delay) await new Promise((r) => setTimeout(r, b.delay));
    if (auth) {
      b.calls.members++;
      b.tokens.push(auth);
      const token = auth.replace(/^Bearer /, '');
      const unauth = [{ error: { code: 401, message: 'Request had invalid authentication credentials.', status: 'UNAUTHENTICATED' } }];
      if (!valid.has(token)) return route.fulfill(json(401, unauth));
      if (opts.rejectFirstToken && token === 'fake-id-1' && !rejected) {
        rejected = true;
        b.calls.unauthorized++;
        return route.fulfill(json(401, unauth));
      }
      b.memberBodies.push(q);
    } else {
      b.calls.public++;
      // The members query needs a login, as on the real server.
      if (!isPublicQuery(q))
        return route.fulfill(json(403, [{ error: { code: 403, message: 'Missing or insufficient permissions.', status: 'PERMISSION_DENIED' } }]));
    }
    return route.fulfill(json(200, runQuery(b.posts.length ? [...data.docs, ...b.posts] : data.docs, q)));
  });
  return b;
}
