import { AUTH_USER, AUTH_USER_B, MEMBERS_POSTS, POSTS_URL, apiJson, expect, postsQuery, test } from '../fixtures';
import type { Page, Route } from '@playwright/test';
import { openSettings, pastOpenGuard, playerCalls, seedStorage, toastsGone, waitForTracks, openLibrary, isCatalogQuery, fileKey } from '../helpers';

/** "Sign in to Cyberspace": the way in from each screen, members-only posts, errors, token refresh, sign-out. */
test.use({ signedIn: false });

/** Signed out, Account shows "[+] Sign in to Cyberspace"; it opens the form in place (left open if it is). */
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

/** Liked and history, where members-only likes and plays wait while signed out (the browser stand-in for the app files). */
const LISTS = ['liked', 'history'].map((f) => fileKey(`data/cyberjuke/${f}.json`));

const homeRow = (page: Page, title: string) =>
  page
    .getByTestId('screen-home')
    .getByTestId('track-row')
    .filter({ has: page.getByTestId('track-title').getByText(title, { exact: true }) });

test('a text field has one edge: dashed with the cursor in it, solid without', async ({ page }) => {
  const edge = (id: string) =>
    page.getByTestId(id).evaluate((el) => {
      const s = getComputedStyle(el);
      return `${s.outlineStyle} ${s.borderTopColor === 'rgba(0, 0, 0, 0)' ? 'none' : s.borderTopStyle}`;
    });
  await page.goto('/');
  await openSettings(page);
  await page.getByTestId('signin-open').click();
  await page.getByTestId('signin-email').focus();
  expect([await edge('signin-email'), await edge('signin-password')]).toEqual(['dashed none', 'none solid']);
  await page.goto('/');
  await page.getByTestId('tab-library').click();
  await page.getByTestId('lib-make-playlist').click();
  await expect(page.getByTestId('name-input')).toBeFocused();
  expect(await edge('name-input')).toBe('dashed none');
});

test('Sign in to Cyberspace opens and closes in place, [+] and [-] as How it works', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  const open = page.getByTestId('signin-open');
  const form = page.getByTestId('signin-form');
  const mark = () => open.evaluate((el) => getComputedStyle(el, '::before').content);
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  expect(await mark()).toBe('"[+]" / ""');
  // The mark is for the eye: a screen reader hears the name, and the state from aria-expanded.
  await expect(open).toHaveAccessibleName('Sign in to Cyberspace');
  await open.click();
  await expect(form).toBeVisible();
  await expect(open).toHaveAttribute('aria-expanded', 'true');
  await expect(open).toHaveAttribute('aria-controls', 'signin-form');
  expect(await mark()).toBe('"[-]" / ""');
  await expect(open).toHaveAccessibleName('Sign in to Cyberspace');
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

test('signed out: the Account card offers sign-in, and nothing is asked of Cyberspace', async ({ page, backend }) => {
  await page.goto('/');
  await openSettings(page);
  const card = page.getByTestId('account');
  // Collapsed: one button, no form, until it's wanted.
  await expect(page.getByTestId('signin-form')).toHaveCount(0);
  const open = card.getByTestId('signin-open');
  await expect(open).toHaveText('Sign in to Cyberspace');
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
  expect(backend.queries).toEqual([]);
});

test('signing in shows every post in Latest, search and Now Playing; signing out takes the Jukebox and the members-only ones away', async ({
  page,
  backend,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('signin-hero')).toBeVisible();
  await signIn(page);
  await expect(page.getByTestId('signed-in')).toBeVisible();
  await expect(page.getByTestId('account-name')).toHaveText('@' + AUTH_USER.username);
  await expect(page.getByTestId('signin-form')).toHaveCount(0);
  expect(backend.calls.signIn).toBe(1);

  // Home: members-only posts on top.
  await page.getByTestId('tab-home').click();
  await waitForTracks(page);
  const row = homeRow(page, MEMBERS_POSTS[0].title);
  await expect(row).toBeVisible();
  await expect(page.getByTestId('screen-home').getByTestId('track-title').first()).toHaveText(MEMBERS_POSTS[0].title);
  expect(backend.tokens.every((t) => t.startsWith('Bearer ') && t.endsWith('.fake-id-1'))).toBe(true);

  // Like it and play it (history), and look at its lyrics (cache): all members-only.
  await row.getByTestId('track-more').click();
  await page.getByTestId('menu-like').click();
  await row.getByTestId('track-play').click();
  await page.getByTestId('mini-open').click();
  await page.getByTestId('np-lyrics-toggle').click();
  await expect(page.getByTestId('np-lyrics')).not.toHaveAttribute('data-kind', 'loading');
  await page.getByTestId('np-close').click();

  // Search (the catalog, fully refreshed after sign-in) finds them.
  await page.getByTestId('search-fab').click();
  await page.getByTestId('search-input').fill(MEMBERS_POSTS[1].title);
  const results = page.getByTestId('search-results');
  await expect(results.getByTestId('track-title').first()).toHaveText(MEMBERS_POSTS[1].title);
  await page.getByTestId('search-close').click();

  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-grid').getByTestId('genre-tile').first().click();
  await expect(page.getByTestId('screen-genre').getByTestId('track-row').first()).toBeVisible();
  await page.getByTestId('genre-back').click();

  // The password and the refresh token are nowhere in web storage.
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  expect(stored).not.toContain(AUTH_USER.password);
  expect(stored).not.toContain('fake-refresh');
  expect(stored).toContain('cyberjuke/catalog-members.json');

  // Sign out: members posts are gone from Home, search, Liked, history, the lyrics cache and
  // storage, apart from the like and play kept, out of sight, for this account's next sign-in.
  await openSettings(page);
  // Sign out asks first (M3).
  await page.getByTestId('signout').click();
  const confirm = page.getByTestId('confirm-sheet');
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('members-only tracks wait until you sign in again');
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('signin-open')).toBeVisible();
  // The members-only track that was playing left the queue too (K5).
  await expect.poll(async () => (await playerCalls(page)).some((c) => c[0] === 'removeIds' && JSON.stringify(c[1]).includes(MEMBERS_POSTS[0].id))).toBe(true);
  await expect(page.getByTestId('mini-player')).not.toContainText(MEMBERS_POSTS[0].title);
  const before = backend.queries.length;
  await page.getByTestId('tab-home').click();
  await expect(page.getByTestId('signin-hero')).toBeVisible();
  await expect(page.getByTestId('screen-home').getByTestId('track-row')).toHaveCount(0);
  await openLibrary(page, 'liked');
  await expect(page.getByTestId('liked-list').getByTestId('track-row')).toHaveCount(0);
  await openLibrary(page, 'recent');
  await expect(page.getByTestId('recent-list').getByText(MEMBERS_POSTS[0].title)).toHaveCount(0);
  await page.getByTestId('search-fab').click();
  await page.getByTestId('mode-jukebox').click();
  await page.getByTestId('search-input').fill(MEMBERS_POSTS[1].title);
  await expect(page.getByTestId('search').getByTestId('signin-state')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        ([lists, ids]) => {
          const rest = JSON.stringify(Object.entries({ ...localStorage }).filter(([k]) => !lists.includes(k)));
          return (
            ids.some((id) => rest.includes(id)) ||
            rest.includes('cyberjuke/catalog-members.json') ||
            !lists.every((k) => localStorage.getItem(k)?.includes(ids[0]))
          );
        },
        [LISTS, MEMBERS_POSTS.map((p) => p.id)] as const,
      ),
    )
    .toBe(false);
  expect(backend.queries.length).toBe(before);
  await toastsGone(page);
});

test('signed in, a genre feed opened while the members catalog loads has the members-only posts', async ({ page }) => {
  let held: Promise<void> | null = null;
  let release = () => {};
  await page.route(POSTS_URL, async (route) => {
    const q = postsQuery(route);
    if (isCatalogQuery(q) && held) await held;
    return route.fallback();
  });
  await page.goto('/');
  held = new Promise<void>((r) => (release = r));
  await signIn(page);
  await expect(page.getByTestId('signout')).toBeVisible();
  await page.getByTestId('tab-home').click();
  await waitForTracks(page);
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

  await page.goto('/');
  // Account A: a public like, then a members-only one on top, played.
  await signInAs(AUTH_USER);
  await page.getByTestId('tab-home').click();
  await waitForTracks(page);
  const publicTitle = (await page.getByTestId('screen-home').getByTestId('track-title').nth(MEMBERS_POSTS.length).textContent())!.trim();
  await likeAndPlay([publicTitle, a]);
  expect(await library()).toMatchObject({ liked: [a, publicTitle], recent: [a] });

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
  // After a restart (here the browser forgets the login: signed out) too: hidden, then back.
  await page.reload();
  expect((await library()).liked).toEqual([publicTitle]);
  await signInAs(AUTH_USER);
  await expect.poll(async () => (await library()).liked).toEqual([a, publicTitle]);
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

test('sign-in errors: wrong password, too many attempts, an email not verified, no network', async ({ page }) => {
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
  await signIn(page, 'new@example.com', 'x');
  await expect(err).toHaveText('! Verify your email first: open the link Cyberspace sent you, then sign in.');
  await signIn(page, 'offline@example.com', 'x');
  await expect(err).toHaveText("! Couldn't reach Cyberspace. Check your connection and try again.");
  await expect(page.getByTestId('signed-in')).toHaveCount(0);
});

test.describe('a token the API rejects', () => {
  test.use({ backendOptions: { rejectFirstToken: true } });
  test('is refreshed (401) and the request retried once', async ({ page, backend }) => {
    await page.goto('/');
    await signIn(page);
    await expect(page.getByTestId('signed-in')).toBeVisible();
    await page.getByTestId('tab-home').click();
    await expect(homeRow(page, MEMBERS_POSTS[0].title)).toBeVisible();
    expect(backend.calls.unauthorized).toBe(1);
    expect(backend.calls.refresh).toBe(1);
    expect(backend.tokens[0]).toMatch(/fake-id-1$/);
    expect(backend.tokens.some((t) => t.endsWith('.fake-id-2'))).toBe(true);
  });
});

test.describe('a login the server no longer takes', () => {
  test.use({ backendOptions: { rejectFirstToken: true } });
  const REFRESH = 'https://api.cyberspace.online/v1/auth/refresh';

  /** Signed in, then the first token and its refresh are refused: the login has expired (or was revoked). */
  async function expire(page: Page) {
    await page.goto('/');
    // The refusal waits until the test has seen "signed in": answered at once, the login can expire
    // before the check looks (the whole file under load), and the card has already gone.
    let seen = () => {};
    const signedInSeen = new Promise<void>((r) => (seen = r));
    await page.route(REFRESH, async (route: Route) => {
      await signedInSeen;
      await route.fulfill(apiJson(401, { error: { code: 'UNAUTHORIZED', message: 'expired' } }));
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
  await page.goto('/');
  // The answer comes late: only once Settings has been reopened and checked.
  let answer = () => {};
  const answered = new Promise<void>((r) => (answer = r));
  await page.route('https://api.cyberspace.online/v1/auth/login', async (route) => {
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

test('signed out, Home is the way in and what plays without it; nothing is asked of Cyberspace', async ({ page, backend }) => {
  await page.goto('/');
  const home = page.getByTestId('screen-home');
  await expect(home.getByTestId('signin-hero')).toContainText('Sign in to Cyberspace');
  await expect(home.getByTestId('signin-create')).toBeVisible();
  // Signal Radio, and Back returns here.
  await home.getByTestId('home-radio').click();
  await expect(page.getByTestId('screen-radio')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(home.getByTestId('signin-hero')).toBeVisible();
  // Global, open on Global.
  await home.getByTestId('home-global').click();
  await expect(page.getByTestId('mode-global')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(home.getByTestId('signin-hero')).toBeVisible();
  expect(backend.queries).toEqual([]);
});

test('signed out, the card opens the form; Back returns to Home, and signing in shows the Jukebox there', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('signin-hero').click();
  await expect(page.getByTestId('signin-form')).toBeInViewport();
  await expect(page.getByTestId('signin-email')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('signin-hero')).toBeFocused();
  await page.getByTestId('signin-hero').click();
  await page.getByTestId('signin-email').fill(AUTH_USER.email);
  await page.getByTestId('signin-password').fill(AUTH_USER.password);
  await page.getByTestId('signin-submit').click();
  await expect(page.getByTestId('screen-settings')).toHaveCount(0);
  await expect(homeRow(page, MEMBERS_POSTS[0].title)).toBeVisible();
  // The card has gone: a screen reader goes on from the page's title.
  await expect(page.getByTestId('screen-home').locator('h1.topbar-title')).toBeFocused();
});

test('signed out, Genres, Artists and the Jukebox side of Search ask to sign in; Search opens on Global', async ({ page }) => {
  await page.goto('/');
  for (const tab of ['genres', 'artists']) {
    await page.getByTestId(`tab-${tab}`).click();
    const screen = page.getByTestId(`screen-${tab}`);
    await expect(screen.getByTestId('signin-state')).toBeVisible();
    await expect(screen.getByTestId(`${tab}-sort`)).toHaveCount(0);
  }
  const fab = page.getByTestId('search-fab');
  await expect(fab).toHaveAttribute('aria-label', 'Search Global');
  await fab.click();
  await expect(page.getByTestId('mode-global')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('mode-here')).toHaveCount(0);
  await page.getByTestId('mode-jukebox').click();
  await expect(page.getByTestId('search').getByTestId('signin-state')).toBeVisible();
  await page.getByTestId('search-global-instead').click();
  await expect(page.getByTestId('mode-global')).toHaveAttribute('aria-selected', 'true');
});

test("signed out, an artist's page asks to sign in where the Jukebox's tracks would be, and shows Global's", async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('home-global').click();
  await page.getByTestId('search-input').fill('neon');
  await page.getByTestId('filter-artists').click();
  await page.getByTestId('search').getByTestId('global-results').getByRole('button').first().click();
  const artist = page.getByTestId('screen-artist');
  await expect(artist.getByTestId('artist-top').getByTestId('track-row').first()).toBeVisible();
  await expect(artist.getByTestId('artist-jukebox').getByTestId('track-row')).toHaveCount(0);
  await pastOpenGuard(page);
  await artist.getByTestId('artist-signin').click();
  await expect(page.getByTestId('signin-form')).toBeInViewport();
  // Back: the artist again.
  await page.keyboard.press('Escape');
  await expect(artist.getByTestId('artist-signin')).toBeVisible();
});

test('signed out, after a liked Jukebox song: no endless "Loading…" in Up next, no Autoplay offer, no Start radio', async ({ page }) => {
  const song = {
    id: 'p1',
    ytId: 'abcdefghij1',
    title: 'Public Liked',
    artist: 'Seeded Artist',
    genre: 'test',
    by: 'someone',
    postTitle: '',
    postUrl: '',
    createdAt: '2026-01-01T00:00:00Z',
    nsfw: false,
    artworkUrl: '',
  };
  await seedStorage(page, { 'CapacitorStorage.liked': [song] });
  await page.goto('/');
  await openLibrary(page, 'liked');
  const row = page.getByTestId('liked-list').getByTestId('track-row').first();
  await row.getByTestId('track-more').click();
  await expect(page.getByTestId('menu-like')).toBeVisible();
  await expect(page.getByTestId('menu-start-radio')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await row.getByTestId('track-play').click();
  await page.getByTestId('mini-open').click();
  await expect(page.getByTestId('upnext-playing')).toBeVisible();
  await expect(page.getByTestId('upnext-loading')).toHaveCount(0);
  await expect(page.getByTestId('upnext-autoplay-on')).toHaveCount(0);
});
