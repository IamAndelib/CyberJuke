import { POSTS_URL, expect, postsQuery, test } from '../fixtures';
import { CATALOG_META, fileKey, homeSettled, isCatalogQuery, openSearch, start, touchDrag } from '../helpers';
import type { Page } from '@playwright/test';

/**
 * The whole Jukebox can take minutes to read (a page at a time, under the API's limit):
 * nothing on screen waits for all of it, neither a pull to refresh nor a first sign-in.
 */

/** Hold every page of the whole list but the first, until `release`. */
async function holdLaterPages(page: Page): Promise<() => void> {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(POSTS_URL, async (route) => {
    const q = postsQuery(route);
    if (isCatalogQuery(q) && q?.cursor) await held;
    return route.fallback().catch(() => {});
  });
  return release;
}

test('a pull to refresh ends once the newest posts are in, on every page of the Jukebox, while the whole list is read again', async ({ page, backend }) => {
  await start(page);
  await homeSettled(page, backend);
  expect(await page.evaluate((k) => localStorage.getItem(k) != null, fileKey('data/cyberjuke/catalog-members.json'))).toBe(true);
  // The whole list is due again.
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ fullAt: 1, checkedAt: 1 })), CATALOG_META);
  const release = await holdLaterPages(page);
  await page.reload();
  const pull = async (what: string) => {
    await touchDrag(page, 200, 320, 720, 400);
    await expect(page.locator('[data-testid="ptr"]:visible'), what).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('[data-testid="ptr"][aria-busy="true"]'), what).toHaveCount(0, { timeout: 5000 });
  };
  await page.getByTestId('tab-genres').click();
  await expect(page.getByTestId('genre-grid').getByTestId('genre-tile').first()).toBeVisible();
  await pull('Genres');
  await page.getByTestId('genre-grid').getByTestId('genre-tile').first().click();
  await expect(page.getByTestId('screen-genre').getByTestId('track-row').first()).toBeVisible();
  await pull("a genre's page");
  await page.getByTestId('tab-artists').click();
  await expect(page.getByTestId('artist-grid').getByTestId('artist-tile').first()).toBeVisible();
  await pull('Artists');
  await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
  await expect(page.getByTestId('screen-artist').getByTestId('track-row').first()).toBeVisible();
  await pull("an artist's page");
  await page.getByTestId('tab-home').click();
  await page.getByTestId('genre-chip').first().click();
  await pull("Home's genre");
  await page.getByTestId('sort-saved').click();
  await expect(page.getByTestId('saved-list')).toBeVisible();
  await pull('Top picks');
  release();
});

test('a first sign-in shows genres and artists from the first posts on, not only once the whole Jukebox is read', async ({ page }) => {
  const release = await holdLaterPages(page);
  await start(page);
  await page.getByTestId('tab-artists').click();
  const tiles = page.getByTestId('artist-grid').getByTestId('artist-tile');
  await expect(tiles.first()).toBeVisible({ timeout: 8000 });
  const early = await tiles.count();
  // Nothing is said of the rest: no count yet, and no "No matches".
  const sub = page.getByTestId('screen-artists').locator('.topbar-sub');
  await expect(sub).toHaveText('Browse by artist');
  await openSearch(page);
  await page.getByTestId('search-input').fill('zzqx nothing');
  await expect(page.getByTestId('search')).not.toContainText('No matches');
  release();
  await expect(page.getByTestId('search')).toContainText('No matches');
  await page.keyboard.press('Escape');
  await expect(sub).toHaveText(/^\d+ artists on the Jukebox$/);
  expect(await tiles.count()).toBeGreaterThan(early);
});

test('a first load cut short goes on from there after a restart, not from the start', async ({ page, backend }) => {
  const release = await holdLaterPages(page);
  await start(page);
  await page.getByTestId('tab-artists').click();
  const tiles = page.getByTestId('artist-grid').getByTestId('artist-tile');
  await expect(tiles.first()).toBeVisible({ timeout: 8000 });
  const early = await tiles.count();
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k) != null, fileKey('data/cyberjuke/catalog-members.json'))).toBe(true);
  // The app's start: what was being read is gone with the page.
  await page.goto('about:blank');
  release();
  backend.queries.length = 0;
  await start(page);
  await page.getByTestId('tab-artists').click();
  await expect.poll(() => tiles.count(), { timeout: 20_000 }).toBeGreaterThan(early);
  const asked = backend.queries.filter(isCatalogQuery);
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.filter((q) => !q.cursor)).toEqual([]);
});
