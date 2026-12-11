import { AUTH_USER, AUTH_USER_B, BANNED_POST, expect, MEMBERS_POSTS, test } from '../fixtures';
import type { Page, Route } from '@playwright/test';
import { expectStable, openSettings, playerCalls, seedStorage, start, toastsGone, waitForTracks, openLibrary, isCatalogQuery, fileKey } from '../helpers';

/** Optional "Sign in to Cyberspace": members-only posts, errors, token refresh, sign-out. */

/** Signed out, Account shows "[+] Sign in to Cyberspace (optional)"; it opens the form in place (left open if it is). */
async function openSignIn(page: Page) {
  await openSettings(page);
  const open = page.getByTestId('signin-open');
  if ((await open.getAttribute('aria-expanded')) === 'false') await open.click();
}

async function signIn(page: Page, email = AUTH_USER.email, password = AUTH_USER.password) {
  await openSignIn(page);
  await page.getByTestId('signin-email').fill(email);
  await page.getByTestId('signin-password').fill(password);
  await page.getByTestId('signin-submit').click();
}

/** Where members-only likes and plays wait while signed out, per account (the browser stand-in for the app file). */
const KEPT = fileKey('data/cyberjuke/members-kept.json');

const homeRow = (page: Page, title: string) =>
  page
    .getByTestId('screen-home')
    .getByTestId('track-row')
    .filter({ has: page.getByTestId('track-title').getByText(title, { exact: true }) });

test('Sign in to Cyberspace opens and closes in place, [+] and [-] as How it works', async ({ page }) => {
  await start(page);
  await openSettings(page);
  const open = page.getByTestId('signin-open');
  const form = page.getByTestId('signin-form');
  const mark = () => open.evaluate((el) => getComputedStyle(el, '::before').content);
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  expect(await mark()).toBe('"[+]" / ""');
  // The mark is for the eye: a screen reader hears the name, and the state from aria-expanded.
  await expect(open).toHaveAccessibleName('Sign in to Cyberspace (optional)');
  await open.click();
  await expect(form).toBeVisible();
  await expect(open).toHaveAttribute('aria-expanded', 'true');
  await expect(open).toHaveAttribute('aria-controls', 'signin-form');
  expect(await mark()).toBe('"[-]" / ""');
  await expect(open).toHaveAccessibleName('Sign in to Cyberspace (optional)');
  await expect(page.getByTestId('signin-email')).toBeFocused();
  // Closed again: the form goes, the button stays where it was, focused.
  await open.click();
  await expect(form).toHaveCount(0);
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await expect(open).toBeFocused();
  expect(await mark()).toBe('"[+]" / ""');
  // And opens again, ready to type.
  await open.click();
  await expect(form).toBeVisible();
  await expect(page.getByTestId('signin-email')).toBeFocused();
});

test('signed out: the Account card offers sign-in; nothing is members-only', async ({ page, backend }) => {
  await start(page);
  await expect(page.getByTestId('members-tag')).toHaveCount(0);
  await openSettings(page);
  const card = page.getByTestId('account');
  // Collapsed: one button, no form, until it's wanted.
  await expect(page.getByTestId('signin-form')).toHaveCount(0);
  const open = card.getByTestId('signin-open');
  await expect(open).toHaveText('Sign in to Cyberspace (optional)');
  expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await open.click();
  // Opened in place, ready to type.
  await expect(page.getByTestId('signin-form')).toBeVisible();
  await expect(page.getByTestId('signin-email')).toBeFocused();
  await expect(page.getByTestId('signin-note')).toHaveText('Your password goes only to Cyberspace.');
  await expect(card.getByRole('link', { name: 'Create one on cyberspace.online' })).toBeVisible();
  for (const id of ['signin-email', 'signin-password', 'signin-submit', 'signin-reveal']) {
    expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'password');
  // A toggle: one name and one label, its state in aria-pressed.
  const reveal = page.getByTestId('signin-reveal');
  await expect(reveal).toHaveAttribute('aria-label', 'Show password');
  await expect(reveal).toHaveAttribute('aria-pressed', 'false');
  await expect(reveal).toHaveText('[Show]');
  await reveal.click();
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
  await expect(reveal).toHaveAttribute('aria-label', 'Show password');
  await expect(reveal).toHaveAttribute('aria-pressed', 'true');
  await expect(reveal).toHaveText('[Show]');
  // Signed out, no request ever carries a token.
  expect(backend.calls.members).toBe(0);
  expect(backend.calls.public).toBeGreaterThan(0);
});

test('signing in shows [members] posts in Latest, search and Now Playing; signing out removes them everywhere', async ({ page, backend }) => {
  await start(page);
  await expect(homeRow(page, MEMBERS_POSTS[0].title)).toHaveCount(0);
  await signIn(page);
  await expect(page.getByTestId('signed-in')).toBeVisible();
  await expect(page.getByTestId('account-name')).toHaveText('@' + AUTH_USER.username);
  await expect(page.getByTestId('signin-form')).toHaveCount(0);
  expect(backend.calls.signIn).toBe(1);

  // Home: members-only posts on top, tagged; the banned post is hidden.
  await page.getByTestId('tab-home').click();
  await waitForTracks(page);
  const row = homeRow(page, MEMBERS_POSTS[0].title);
  await expect(row).toBeVisible();
  await expect(row.getByTestId('members-tag')).toHaveText('[members]');
  await expect(page.getByTestId('screen-home').getByTestId('track-title').first()).toHaveText(MEMBERS_POSTS[0].title);
  await expect(homeRow(page, BANNED_POST.title)).toHaveCount(0);
  const firstPublic = page.getByTestId('screen-home').getByTestId('track-row').nth(MEMBERS_POSTS.length);
  await expect(firstPublic.getByTestId('members-tag')).toHaveCount(0);

  // The members query, with the token, no isPublic / ban filters.
  expect(backend.tokens.every((t) => t === 'Bearer fake-id-1')).toBe(true);
  const q = backend.memberBodies[0];
  expect(JSON.stringify(q.where)).not.toMatch(/isPublic|isBanned|isShadowBanned/);
  expect(q.orderBy!.map((o) => o.field.fieldPath)).toEqual(['createdAt', '__name__']);

  // Like it and play it (history), and look at its lyrics (cache): all members-only.
  await row.getByTestId('track-more').click();
  await page.getByTestId('menu-like').click();
  await row.getByTestId('track-play').click();
  await page.getByTestId('mini-open').click();
  // The playing track's own tag, under its title (Up next's rows have theirs).
  await expect(page.getByTestId('now-playing').locator('.np-tags').getByTestId('members-tag')).toBeVisible();
  await page.getByTestId('np-lyrics-toggle').click();
  await expect(page.getByTestId('np-lyrics')).not.toHaveAttribute('data-kind', 'loading');
  await page.getByTestId('np-close').click();

  // Search (the catalog, fully refreshed after sign-in) finds them, tagged; never the banned one.
  await page.getByTestId('search-fab').click();
  await page.getByTestId('search-input').fill(MEMBERS_POSTS[1].title);
  const results = page.getByTestId('search-results');
  await expect(results.getByTestId('track-title').first()).toHaveText(MEMBERS_POSTS[1].title);
  await expect(results.getByTestId('members-tag').first()).toBeVisible();
  await page.getByTestId('search-input').fill(BANNED_POST.title);
  await expect(page.getByTestId('search').getByTestId('track-title').getByText(BANNED_POST.title)).toHaveCount(0);
  await page.getByTestId('search-close').click();

  // A genre page, signed in, filters the catalog (no genre query).
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-grid').getByTestId('genre-tile').first().click();
  await expect(page.getByTestId('screen-genre').getByTestId('track-row').first()).toBeVisible();
  await page.getByTestId('genre-back').click();
  expect(backend.memberBodies.some((b) => JSON.stringify(b.where).includes('audioAttachmentGenre'))).toBe(false);

  // The password and the refresh token are nowhere in web storage.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(stored).not.toContain(AUTH_USER.password);
  expect(stored).not.toContain('fake-refresh');
  // The members catalog is its own file.
  expect(stored).toContain('cyberjuke/catalog-members.json');

  // Sign out: members posts are gone from Home, search, Liked, history, the lyrics cache and
  // storage, apart from the like kept, out of sight, for this account's next sign-in.
  await openSettings(page);
  // Sign out asks first (M3).
  await page.getByTestId('signout').click();
  const confirm = page.getByTestId('confirm-sheet');
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('Members-only tracks will be hidden');
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('signin-open')).toBeVisible();
  // The members-only track that was playing left the queue too (K5).
  await expect.poll(async () => (await playerCalls(page)).some((c) => c[0] === 'removeIds' && JSON.stringify(c[1]).includes(MEMBERS_POSTS[0].id))).toBe(true);
  await expect(page.getByTestId('mini-player')).not.toContainText(MEMBERS_POSTS[0].title);
  const before = backend.calls.members;
  await page.getByTestId('tab-home').click();
  await waitForTracks(page);
  await expect(homeRow(page, MEMBERS_POSTS[0].title)).toHaveCount(0);
  await expect(page.getByTestId('screen-home').getByTestId('members-tag')).toHaveCount(0);
  await openLibrary(page, 'liked');
  await expect(page.getByTestId('liked-list').getByTestId('track-row')).toHaveCount(0);
  await openLibrary(page, 'recent');
  await expect(page.getByTestId('recent-list').getByText(MEMBERS_POSTS[0].title)).toHaveCount(0);
  await page.getByTestId('search-fab').click();
  await page.getByTestId('mode-jukebox').click();
  await page.getByTestId('search-input').fill(MEMBERS_POSTS[1].title);
  await expect(page.getByTestId('search-results').or(page.getByTestId('search-empty'))).toBeVisible();
  await expect(page.getByTestId('search').getByTestId('track-title').getByText(MEMBERS_POSTS[1].title)).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        ([keptKey, ids]) => {
          const { [keptKey]: kept, ...rest } = { ...localStorage };
          const all = JSON.stringify(rest);
          return ids.some((id) => all.includes(id)) || all.includes('cyberjuke/catalog-members.json') || !kept?.includes(ids[0]);
        },
        [KEPT, MEMBERS_POSTS.map((p) => p.id)] as const,
      ),
    )
    .toBe(false);
  expect(backend.calls.members).toBe(before);
  await toastsGone(page);
});

test("signing in or out keeps Home's genre chips while the other catalog loads, without members-only genres after", async ({ page }) => {
  const chips = () => page.locator('[data-testid="genre-chip"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-genre')));
  // The catalog (300-row pages) can be held back.
  let held: Promise<void> | null = null;
  let release = () => {};
  await page.route(/firestore\.googleapis\.com\/.*:runQuery/, async (route) => {
    const q = route.request().method() === 'POST' ? JSON.parse(route.request().postData() ?? '{}').structuredQuery : null;
    if (isCatalogQuery(q) && held) await held;
    return route.fallback();
  });
  const hold = () => (held = new Promise<void>((r) => (release = () => ((held = null), r()))));
  await start(page);
  await expect.poll(chips).toHaveLength(24);
  const signedOut = await chips();
  await signIn(page);
  await expect(page.getByTestId('signout')).toBeVisible();
  await page.getByTestId('tab-home').click();
  await expect.poll(chips).not.toEqual(signedOut); // the members catalog counts its posts too
  const signedIn = await chips();
  // Out, with the public catalog held back: the chips are the signed-out ones at once.
  hold();
  await openSettings(page);
  await page.getByTestId('signout').click();
  await page.getByTestId('confirm-ok').click();
  await page.getByTestId('tab-home').click();
  expect(await chips()).toEqual(signedOut);
  release();
  await expectStable(chips, 500);
  expect(await chips()).toEqual(signedOut);
  // In again, the members catalog held back: the chips stay until it comes.
  hold();
  await signIn(page);
  await expect(page.getByTestId('signout')).toBeVisible();
  await page.getByTestId('tab-home').click();
  expect(await chips()).toEqual(signedOut);
  release();
  await expect.poll(chips).toEqual(signedIn);
});

test('signed in, a genre feed opened while the members catalog loads has the members-only posts', async ({ page }) => {
  let held: Promise<void> | null = null;
  let release = () => {};
  await page.route(/firestore\.googleapis\.com\/.*:runQuery/, async (route) => {
    const q = route.request().method() === 'POST' ? JSON.parse(route.request().postData() ?? '{}').structuredQuery : null;
    // Only the members catalog (signed-in requests carry a token) is held back.
    if (isCatalogQuery(q) && held && route.request().headers()['authorization']) await held;
    return route.fallback();
  });
  await start(page);
  await waitForTracks(page);
  held = new Promise<void>((r) => (release = r));
  await signIn(page);
  await expect(page.getByTestId('signout')).toBeVisible();
  await page.getByTestId('tab-home').click();
  await page.locator(`[data-testid="genre-chip"][data-genre="${MEMBERS_POSTS[0].genre}"]`).click();
  // Give the feed time to settle on whatever it would show before the members catalog comes.
  await page.waitForTimeout(500);
  held = null;
  release();
  await expect(homeRow(page, MEMBERS_POSTS[0].title)).toHaveCount(1);
});

test('members-only likes and plays come back for the account that had them, and only for it', async ({ page }) => {
  const liked = page.getByTestId('liked-list').getByTestId('track-title');
  const recent = page.getByTestId('recent-list').getByTestId('track-title');
  /** Like these rows on Home (in this order), then play the last one. */
  const likeAndPlay = async (titles: string[]) => {
    await page.getByTestId('tab-home').click();
    // Settings may still be open over Home.
    if (await page.getByTestId('screen-settings').isVisible()) await page.getByTestId('settings-back').click();
    await waitForTracks(page);
    for (const t of titles) {
      await homeRow(page, t).getByTestId('track-more').click();
      await page.getByTestId('menu-like').click();
    }
    await homeRow(page, titles.at(-1)!).getByTestId('track-play').click();
    await expect(page.getByTestId('mini-title')).toHaveText(titles.at(-1)!);
  };
  const library = async () => {
    await page.getByTestId('tab-library').click();
    await openLibrary(page, 'liked');
    const l = await liked.allTextContents();
    await openLibrary(page, 'recent');
    const r = await recent.allTextContents();
    return { liked: l.map((x) => x.trim()), recent: r.map((x) => x.trim()) };
  };
  const signOut = async () => {
    await openSettings(page);
    await page.getByTestId('signout').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('signin-open')).toBeVisible();
  };
  const signInAs = async (u: { email: string; password: string; username: string }) => {
    await signIn(page, u.email, u.password);
    await expect(page.getByTestId('account-name')).toHaveText('@' + u.username);
  };
  const [a, b] = [MEMBERS_POSTS[0].title, MEMBERS_POSTS[1].title];

  await start(page);
  const publicTitle = (await page.getByTestId('screen-home').getByTestId('track-title').first().textContent())!.trim();
  // Account A: a public like, then a members-only one on top, played.
  await signInAs(AUTH_USER);
  await likeAndPlay([publicTitle, a]);
  expect(await library()).toMatchObject({ liked: [a, publicTitle], recent: [a] });

  // (Signed out, the queue goes on to the next public track: that one is played too.)
  await signOut();
  let lib = await library();
  expect(lib.liked).toEqual([publicTitle]);
  expect(lib.recent).not.toContain(a);

  // Account B sees none of A's, and keeps its own.
  await signInAs(AUTH_USER_B);
  lib = await library();
  expect(lib.liked).toEqual([publicTitle]);
  expect(lib.recent).not.toContain(a);
  await likeAndPlay([b]);
  lib = await library();
  expect(lib.liked).toEqual([b, publicTitle]);
  expect(lib.recent[0]).toBe(b);
  await signOut();

  // A again: A's like (in its place) and play, never B's.
  await signInAs(AUTH_USER);
  await expect.poll(async () => (await library()).liked).toEqual([a, publicTitle]);
  lib = await library();
  expect(lib.recent).toContain(a);
  expect(lib.recent).not.toContain(b);
  // B's are still kept for B, A's no longer (they're back in the app).
  const kept = () => page.evaluate((k) => localStorage.getItem(k) ?? '', KEPT);
  await expect.poll(kept).toContain(AUTH_USER_B.uid);
  expect(await kept()).not.toContain(AUTH_USER.uid);
});

test('signed out at startup: members-only tracks restored from a backup are dropped', async ({ page }) => {
  const tr = (id: string, title: string, membersOnly = false) => ({
    id,
    ytId: 'abcdefghij' + id.slice(-1),
    title,
    artist: 'Seeded Artist',
    genre: 'test',
    by: 'someone',
    postTitle: '',
    postUrl: '',
    createdAt: '2026-01-01T00:00:00Z',
    nsfw: false,
    artworkUrl: '',
    ...(membersOnly && { membersOnly: true }),
  });
  await seedStorage(page, {
    'CapacitorStorage.liked': [tr('m1', 'Members Liked', true), tr('p2', 'Public Liked')],
    'CapacitorStorage.history': [
      { track: tr('m3', 'Members Played', true), playedAt: Date.now() - 60_000 },
      { track: tr('p4', 'Public Played'), playedAt: Date.now() - 120_000 },
    ],
  });
  await page.goto('/');
  await openLibrary(page, 'liked');
  await expect(page.getByTestId('liked-list').getByTestId('track-title')).toHaveText(['Public Liked']);
  await openLibrary(page, 'recent');
  await expect(page.getByTestId('recent-list').getByTestId('track-title')).toHaveText(['Public Played']);
  await expect.poll(() => page.evaluate(() => /Members (Liked|Played)/.test(JSON.stringify({ ...localStorage })))).toBe(false);
});

test('sign-in errors: wrong password, too many attempts, no network', async ({ page }) => {
  await page.goto('/');
  await openSignIn(page);
  const err = page.getByTestId('signin-error');
  await page.getByTestId('signin-submit').click();
  await expect(err).toHaveText('! Enter your email and password.');
  await signIn(page, AUTH_USER.email, 'wrong');
  await expect(err).toHaveText('! Wrong email or password.');
  await expect(err).toHaveAttribute('role', 'alert');
  await expect(page.getByTestId('signin-form')).toBeVisible();
  await signIn(page, 'busy@example.com', 'x');
  await expect(err).toHaveText('! Too many attempts. Wait a few minutes, then try again.');
  await signIn(page, 'offline@example.com', 'x');
  await expect(err).toHaveText("! Couldn't reach Cyberspace. Check your connection and try again.");
  await expect(page.getByTestId('signed-in')).toHaveCount(0);
});

test.describe('a token Firestore rejects', () => {
  test.use({ backendOptions: { rejectFirstToken: true } });
  test('is refreshed (401) and the request retried once', async ({ page, backend }) => {
    await start(page);
    await signIn(page);
    await expect(page.getByTestId('signed-in')).toBeVisible();
    await page.getByTestId('tab-home').click();
    await expect(homeRow(page, MEMBERS_POSTS[0].title)).toBeVisible();
    expect(backend.calls.unauthorized).toBe(1);
    expect(backend.calls.refresh).toBe(1);
    expect(backend.tokens[0]).toBe('Bearer fake-id-1');
    expect(backend.tokens).toContain('Bearer fake-id-2');
  });
});

test.describe('a login the server no longer takes', () => {
  test.use({ backendOptions: { rejectFirstToken: true } });
  const REFRESH = /^https:\/\/securetoken\.googleapis\.com\//;

  /** Signed in, then the first token and its refresh are refused: the login has expired (or was revoked). */
  async function expire(page: Page) {
    await start(page);
    // The refusal waits until the test has seen "signed in": answered at once, the login can expire
    // before the check looks (the whole file under load), and the card has already gone.
    let seen = () => {};
    const signedInSeen = new Promise<void>((r) => (seen = r));
    await page.route(REFRESH, async (route: Route) => {
      await signedInSeen;
      await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { code: 400, message: 'TOKEN_EXPIRED' } }) });
    });
    await signIn(page);
    await expect(page.getByTestId('signed-in')).toBeVisible();
    seen();
    await page.getByTestId('tab-home').click();
    await expect(page.getByTestId('toast')).toContainText('Your Cyberspace login expired');
    await openSettings(page);
    await expect(page.getByTestId('login-expired')).toHaveText('Your Cyberspace login expired. Sign in again. [Dismiss]');
  }

  test('Settings → Account says so, also after leaving Settings, until signing in again', async ({ page }) => {
    await expire(page);
    const line = page.getByTestId('login-expired');
    await page.getByTestId('settings-back').click();
    await expect(page.getByTestId('screen-settings')).toHaveCount(0);
    await openSettings(page);
    await expect(line).toBeVisible();
    await page.unroute(REFRESH);
    await signIn(page);
    await expect(page.getByTestId('signed-in')).toBeVisible();
    await expect(line).toHaveCount(0);
  });

  test('Settings → Account says so, also after a restart, until Dismiss', async ({ page }) => {
    await expire(page);
    // Kept: the app closed and opened again still says it.
    await page.reload();
    await openSettings(page);
    await expect(page.getByTestId('login-expired')).toBeVisible();
    const dismiss = page.getByTestId('login-expired-dismiss');
    expect((await dismiss.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await dismiss.click();
    await expect(page.getByTestId('login-expired')).toHaveCount(0);
    await expect(page.getByTestId('signin-open')).toBeFocused();
    // Dismissed for good.
    await page.reload();
    await openSettings(page);
    await expect(page.getByTestId('signin-open')).toBeVisible();
    await expect(page.getByTestId('login-expired')).toHaveCount(0);
  });
});

test('a sign-in still out when Settings is closed: reopened, it shows it going, starts no second one, then its error', async ({ page, backend }) => {
  await start(page);
  // The answer comes late: only once Settings has been reopened and checked.
  let answer = () => {};
  const answered = new Promise<void>((r) => (answer = r));
  await page.route(/^https:\/\/identitytoolkit\.googleapis\.com\//, async (route) => {
    await answered;
    await route.fallback();
  });
  await openSignIn(page);
  await page.getByTestId('signin-email').fill(AUTH_USER.email);
  await page.getByTestId('signin-password').fill('wrong password');
  await page.getByTestId('signin-submit').click();
  await expect(page.getByTestId('signin-submit')).toHaveAttribute('aria-busy', 'true');
  await page.getByTestId('settings-back').click();
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await openSettings(page);
  await expect(page.getByTestId('signin-email')).toHaveValue(AUTH_USER.email);
  await expect(page.getByTestId('signin-submit')).toHaveAttribute('aria-busy', 'true');
  answer();
  await expect(page.getByTestId('signin-error')).toBeVisible();
  await expect(page.getByTestId('signin-submit')).toHaveAttribute('aria-busy', 'false');
  expect(backend.calls.signIn).toBe(1);
});

test('signed in, Up next tags a members-only track [members], as every other list does', async ({ page }) => {
  await start(page);
  await signIn(page);
  await expect(page.getByTestId('signed-in')).toBeVisible();
  await page.getByTestId('tab-home').click();
  await waitForTracks(page);
  // A public track plays; a members-only one is queued after it.
  await page.getByTestId('screen-home').getByTestId('track-row').nth(MEMBERS_POSTS.length).getByTestId('track-play').click();
  await homeRow(page, MEMBERS_POSTS[0].title).getByTestId('track-more').click();
  await page.getByTestId('menu-add-queue').click();
  await page.getByTestId('mini-open').click();
  const queued = page.getByTestId('upnext-row').filter({ hasText: MEMBERS_POSTS[0].title });
  await expect(queued.getByTestId('members-tag')).toHaveText('[members]');
});
