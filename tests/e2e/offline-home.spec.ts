import { AUTH_USER, MEMBERS_POSTS, expect, newPost, test } from '../fixtures';
import type { Page } from '@playwright/test';
import { openSearch, openSettings, playerCalls, saved, seedStorage, setOffline, start, fileKey, pastOpenGuard } from '../helpers';

/**
 * Opened offline, Home and Search still lead to music: Home's hero shuffles the liked songs
 * saved on the phone and its list is the Jukebox saved from before (unsaved rows dimmed);
 * Search finds the saved Jukebox. Nothing points to a connection it can't use.
 */

/** Reopens the app with the device offline from the start (navigator.onLine, as core/network.ts reads it on the web). */
async function relaunchOffline(page: Page, backend: { offline: boolean }) {
  // The Jukebox is kept on the phone first (it loads in idle time after the first list).
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k) != null, fileKey('data/cyberjuke/catalog-members.json'))).toBe(true);
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false });
  });
  backend.offline = true;
  await page.reload();
  await expect(page.getByTestId('offline-banner')).toBeVisible();
}

/** Likes Home's rows [i] and returns their video ids. */
async function like(page: Page, rows: number[]): Promise<string[]> {
  const ids: string[] = [];
  for (const i of rows) {
    await page.getByTestId('track-more').nth(i).click();
    await page.getByTestId('menu-like').click();
    const src = (await page.getByTestId('track-row').nth(i).locator('img').first().getAttribute('src')) ?? '';
    ids.push(/\/vi\/([^/]+)\//.exec(src)?.[1] ?? '');
  }
  return ids;
}

test('opened offline, Home shuffles the saved liked songs and lists the Jukebox saved from before, unsaved rows dimmed', async ({ page, backend }) => {
  await start(page);
  const ids = await like(page, [0, 2]);
  const titles = await page.getByTestId('track-title').allTextContents();
  await relaunchOffline(page, backend);
  await saved(page, ids);

  const home = page.getByTestId('screen-home');
  await expect(home.getByTestId('offline')).toHaveCount(0);
  await expect(home.getByTestId('track-row').first()).toBeVisible();
  // The saved ones play, the rest are dimmed.
  await expect(home.getByTestId('track-row').filter({ hasText: titles[0] }).first()).not.toHaveClass(/\boff\b/);
  await expect(home.getByTestId('track-row').filter({ hasText: titles[1] }).first()).toHaveClass(/\boff\b/);

  const hero = page.getByTestId('shuffle-all');
  await expect(hero).toContainText('Shuffle liked tracks');
  await expect(hero).toContainText('Saved on this phone · plays offline');
  await hero.click();
  const last = async () => (await playerCalls(page, 'setQueue')).map((c) => c[1] as { n: number; context: { label: string } }).at(-1);
  await expect.poll(async () => (await last())?.n).toBe(2);
  expect((await last())?.context.label).toBe('Liked');
});

test('opened offline with no Jukebox saved before, Home says no carrier, and with liked songs saved it offers Liked', async ({ page, backend }) => {
  const liked = {
    id: 'l1',
    ytId: 'abcdefghij1',
    title: 'Track l1',
    artist: 'A',
    genre: '',
    by: '',
    postTitle: '',
    postUrl: '',
    createdAt: '2026-01-01T00:00:00Z',
    nsfw: false,
    artworkUrl: '',
  };
  await seedStorage(page, { 'CapacitorStorage.liked': [liked] });
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false });
  });
  backend.offline = true;
  await page.goto('/');
  const home = page.getByTestId('screen-home');
  await expect(home.getByTestId('offline')).toBeVisible();
  await expect(home.getByTestId('offline-library')).toHaveCount(0);
  await expect(page.getByTestId('shuffle-all')).toContainText('Shuffle the Jukebox');
  // A liked song saved on the phone: the state offers Library, and the hero shuffles them.
  await saved(page, [liked.ytId]);
  await expect(page.getByTestId('shuffle-all')).toContainText('Shuffle liked tracks');
  await home.getByTestId('offline-library').click();
  await expect(page.getByTestId('screen-library')).toBeVisible();
});

test('offline, Search finds the saved Jukebox, with no way to Global', async ({ page, backend }) => {
  await start(page);
  const title = (await page.getByTestId('track-title').first().textContent())!.trim();
  await relaunchOffline(page, backend);
  await openSearch(page);
  await page.getByTestId('search-input').fill(title.slice(0, 6));
  const search = page.getByTestId('search');
  await expect(search.getByTestId('track-row').first()).toBeVisible();
  await expect(search.getByTestId('offline')).toHaveCount(0);
  await expect(search.getByText('Search Global')).toHaveCount(0);
});

test('offline, Play and Shuffle with nothing under them that plays look off (aria-disabled), and a tap says why', async ({ page, backend }) => {
  await start(page);
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').first().click();
  const screen = page.getByTestId('screen-genre');
  await expect(screen.getByTestId('track-row').first()).toBeVisible();
  const play = screen.getByTestId('genre-play-all');
  await expect(play).not.toHaveAttribute('aria-disabled');
  // Play sits where the tile was: a tap this soon would be the tile's double tap (M9).
  await pastOpenGuard(page);
  await setOffline(page, backend, true);
  for (const b of [play, screen.getByTestId('genre-shuffle')]) {
    await expect(b).toHaveAttribute('aria-disabled', 'true');
    // Why, heard without a tap: the offline bar's words.
    await expect(b).toHaveAccessibleDescription(/no carrier/);
    await expect(b).toHaveClass(/\boff\b/);
    // One dim look for what can't be used now: as a disabled button's, and an offline row's (once its fade is over).
    const dim = await b.evaluate((el) => {
      const off = document.createElement('button');
      off.className = 'btn';
      off.disabled = true;
      document.body.append(off);
      const disabled = getComputedStyle(off).opacity;
      off.remove();
      return { own: getComputedStyle(el).opacity, disabled };
    });
    expect(Number(dim.own)).toBeLessThan(1);
    expect(dim.disabled).toBe(dim.own);
    await expect
      .poll(() =>
        screen
          .locator('.row.off .row-main')
          .first()
          .evaluate((el) => getComputedStyle(el).opacity),
      )
      .toBe(dim.own);
  }
  // Tapped anyway (Playwright clicks what's aria-disabled only with force): it says why.
  await play.click({ force: true });
  await expect(page.getByTestId('toast').last()).toHaveText('No carrier. Connect to play.');
  await setOffline(page, backend, false);
  await expect(play).not.toHaveAttribute('aria-disabled');
  await expect(play).not.toHaveClass(/\boff\b/);
});

test("offline with no liked tracks saved, Home's Shuffle looks off (aria-disabled), and a tap says why", async ({ page, backend }) => {
  await start(page);
  const hero = page.getByTestId('shuffle-all');
  await expect(hero).not.toHaveAttribute('aria-disabled');
  await setOffline(page, backend, true);
  await expect(hero).toHaveAttribute('aria-disabled', 'true');
  await expect(hero).toHaveClass(/\boff\b/);
  await expect(hero).toHaveAccessibleDescription(/no carrier/);
  await hero.click({ force: true });
  await expect(page.getByTestId('toast').last()).toHaveText('No carrier. Connect to play.');
  await setOffline(page, backend, false);
  await expect(hero).not.toHaveAttribute('aria-disabled');
});

test('opened offline and scrolled down the saved Jukebox, Home keeps your place when the connection comes back', async ({ page, backend }) => {
  await start(page);
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k) != null, fileKey('data/cyberjuke/catalog-members.json'))).toBe(true);
  await page.addInitScript(() => {
    const w = window as unknown as { __netUp: boolean };
    w.__netUp = false;
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => w.__netUp });
  });
  backend.offline = true;
  await page.reload();
  await expect(page.getByTestId('offline-banner')).toBeVisible();
  const home = page.getByTestId('screen-home');
  const rows = home.getByTestId('track-row');
  await expect(rows.nth(40)).toBeAttached();
  // Well down the list: the row at the top of the screen.
  await rows.nth(40).scrollIntoViewIfNeeded();
  await home.evaluate((el) => el.scrollBy(0, 0));
  const topRow = () =>
    home.evaluate((el) => {
      const top = el.getBoundingClientRect().top + 120;
      const r = [...el.querySelectorAll('[data-testid="track-row"]')].find((x) => x.getBoundingClientRect().bottom > top);
      return r?.getAttribute('data-track-id') ?? null;
    });
  const before = await topRow();
  expect(before).not.toBeNull();
  // Back online.
  backend.offline = false;
  await page.evaluate(() => {
    (window as unknown as { __netUp: boolean }).__netUp = true;
    window.dispatchEvent(new Event('online'));
  });
  await expect(page.getByTestId('offline-banner')).toHaveCount(0);
  // The list may refresh; the row you were at stays where it was.
  await page.waitForTimeout(1500);
  expect(await topRow()).toBe(before);
});

const NEW = { id: 'newPost0001', title: 'Brand New Signal', artist: 'Fresh Voice', genre: 'ambient', yt: 'NewSig00001' };

/**
 * Opened offline on the saved Jukebox (fetched over an hour ago, so coming back refreshes it),
 * then back online with a post made meanwhile, and the saved Jukebox has taken it in. Returns the
 * first row's id from before.
 */
async function savedThenOnline(page: Page, backend: { offline: boolean; posts: unknown[] }): Promise<string | null> {
  await start(page);
  const meta = 'CapacitorStorage.catalog.v1.members.meta';
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k) != null, fileKey('data/cyberjuke/catalog-members.json'))).toBe(true);
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k) != null, meta)).toBe(true);
  await page.evaluate((k) => {
    const m = JSON.parse(localStorage.getItem(k) ?? '{}') as { checkedAt: number };
    m.checkedAt -= 2 * 3_600_000;
    localStorage.setItem(k, JSON.stringify(m));
  }, meta);
  await page.addInitScript(() => {
    const w = window as unknown as { __netUp: boolean };
    w.__netUp = false;
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => w.__netUp });
  });
  backend.offline = true;
  await page.reload();
  await expect(page.getByTestId('offline-banner')).toBeVisible();
  const rows = page.getByTestId('screen-home').getByTestId('track-row');
  await expect(rows.first()).toBeVisible();
  const first = await rows.first().getAttribute('data-track-id');
  backend.posts.push(newPost({ ...NEW, createdAt: new Date().toISOString() }));
  backend.offline = false;
  await page.evaluate(() => {
    (window as unknown as { __netUp: boolean }).__netUp = true;
    window.dispatchEvent(new Event('online'));
  });
  await expect(page.getByTestId('offline-banner')).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(([k, title]) => localStorage.getItem(k)?.includes(title) ?? false, [fileKey('data/cyberjuke/catalog-members.json'), NEW.title]))
    .toBe(true);
  return first;
}

test('opened offline, the saved Jukebox holds still once back online: a new post waits for the pill or a pull', async ({ page, backend }) => {
  const first = await savedThenOnline(page, backend);
  const home = page.getByTestId('screen-home');
  await page.waitForTimeout(500);
  expect(await home.getByTestId('track-row').first().getAttribute('data-track-id')).toBe(first);
  await expect(home.getByText(NEW.title)).toHaveCount(0);
});

test('a genre chip opened after coming back online shows the held saved list too, not the post made meanwhile', async ({ page, backend }) => {
  await savedThenOnline(page, backend);
  const home = page.getByTestId('screen-home');
  await home.locator(`[data-testid="genre-chip"][data-genre="${NEW.genre}"]`).click();
  await expect(home.getByTestId('track-row').first()).toBeVisible();
  await expect(home.getByText(NEW.title)).toHaveCount(0);
});

test('the new-tracks pill on the saved Jukebox brings the live Latest, the new post on top', async ({ page, backend }) => {
  await savedThenOnline(page, backend);
  const home = page.getByTestId('screen-home');
  await page.evaluate(() => window.__cyberjukeFreshness.check());
  const pill = page.getByTestId('new-tracks-pill');
  await expect(pill).toBeVisible();
  await pill.click();
  await expect(home.getByTestId('track-title').first()).toHaveText(NEW.title);
  await expect.poll(() => home.evaluate((el) => el.scrollTop)).toBeLessThan(5);
});

test('the held saved Jukebox gives way when another account signs in: Home shows the live Latest with the members-only posts', async ({ page, backend }) => {
  await savedThenOnline(page, backend);
  // Another account: out, then in.
  await openSettings(page);
  await page.getByTestId('signout').click();
  await page.getByTestId('confirm-ok').click();
  const open = page.getByTestId('signin-open');
  if ((await open.getAttribute('aria-expanded')) === 'false') await open.click();
  await page.getByTestId('signin-email').fill(AUTH_USER.email);
  await page.getByTestId('signin-password').fill(AUTH_USER.password);
  await page.getByTestId('signin-submit').click();
  await expect(page.getByTestId('signed-in')).toBeVisible();
  await page.getByTestId('tab-home').click();
  // The live Latest for the account: the post made meanwhile, then the members-only posts.
  const titles = page.getByTestId('screen-home').getByTestId('track-title');
  await expect(titles.nth(0)).toHaveText(NEW.title);
  await expect(titles.nth(1)).toHaveText(MEMBERS_POSTS[0].title);
});
