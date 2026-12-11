import { ATTACHMENT_ONLY_GENRE, expect, test } from '../fixtures';
import { isFeedQuery, openNowPlaying, start, waitForTracks, isCatalogQuery } from '../helpers';

/** Genres and Artists grids: Popular / A–Z, favorites, genre pages. */

test('the Genres tab lists genres and opens a genre list', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-genres').click();
  const tile = page.getByTestId('genre-tile').first();
  await expect(tile).toBeVisible();
  const genre = (await tile.getAttribute('data-genre'))!;
  await tile.click();
  await expect(page.getByTestId('screen-genre')).toBeVisible();
  await waitForTracks(page);
  await expect(page.getByTestId('genre-play-all')).toBeEnabled();
  await expect(page.getByTestId('screen-genre').locator('.topbar-title')).toHaveText(genre);
  for (const t of await page.getByTestId('screen-genre').locator('.tag').allTextContents()) expect(t).toBe(genre);
  await page.getByTestId('genre-back').click();
  await expect(page.getByTestId('genre-grid')).toBeVisible();
});

test('hearting a genre adds Favorite genres, which survive a reload and lead Home', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-genres').click();
  const grid = page.getByTestId('genre-grid');
  await expect(grid).toBeVisible();
  await expect(page.getByTestId('fav-genres')).toHaveCount(0);
  await expect(page.getByTestId('screen-genres').locator('.topbar-sub')).toContainText(/\d+ genres/);
  // Rendered in chunks: the rest of the grid follows in idle time.
  await expect.poll(() => grid.getByTestId('genre-tile').count()).toBeGreaterThan(100);

  const genre = (await grid.getByTestId('genre-cell').nth(1).getAttribute('data-genre'))!;
  // By name: the tile moves when starred.
  const inGrid = grid.locator(`[data-testid="genre-cell"][data-genre="${genre}"]`);
  const heart = inGrid.getByTestId('genre-fav');
  await expect(heart).toHaveAttribute('aria-pressed', 'false');
  // A toggle: one name, its state in aria-pressed (it doesn't rename itself).
  await expect(heart).toHaveAttribute('aria-label', `Favourite ${genre}`);
  await heart.click();
  await expect(page.getByTestId('toast').last()).toHaveText(`Added ${genre} to Favourites`);
  // It moves up into ★ Favourites at once; no copy stays in the grid.
  const favs = page.getByTestId('fav-genres');
  await expect(favs.locator('.section-title')).toHaveText('★ Favourites');
  await expect(favs.getByTestId('genre-tile')).toHaveText([genre]);
  await expect(favs.getByTestId('genre-fav')).toHaveAttribute('aria-pressed', 'true');
  await expect(favs.getByTestId('genre-fav')).toHaveAttribute('aria-label', `Favourite ${genre}`);
  await expect(inGrid).toHaveCount(0);

  await page.reload();
  await page.getByTestId('tab-genres').click();
  await expect(page.getByTestId('fav-genres').getByTestId('genre-tile')).toHaveText([genre]);
  await page.getByTestId('tab-home').click();
  await expect(page.getByTestId('genre-chip').first()).toHaveAttribute('data-genre', genre);
  await page.getByTestId('tab-genres').click();
  const favHeart = page.getByTestId('fav-genres').getByTestId('genre-fav');
  await favHeart.click();
  // Gone from Favourites at once, and back in its place in the grid.
  await expect(page.getByTestId('fav-genres')).toHaveCount(0);
  await expect(inGrid).toHaveCount(1);
  await expect(heart).toHaveAttribute('aria-pressed', 'false');
  await expect(grid.getByTestId('genre-cell').nth(1)).toHaveAttribute('data-genre', genre);
});

test('a genre page opened before the catalog has loaded fills in by itself', async ({ page }) => {
  // Hold the catalog (field-masked, 300-row pages) until the genre page is open.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(/firestore\.googleapis\.com\/.*:runQuery/, async (route) => {
    const q = route.request().method() === 'POST' ? JSON.parse(route.request().postData() ?? '{}').structuredQuery : null;
    if (isCatalogQuery(q)) await held;
    return route.fallback();
  });
  await start(page);
  const row = page
    .getByTestId('screen-home')
    .getByTestId('track-row')
    .filter({ has: page.locator('.tag', { hasText: ATTACHMENT_ONLY_GENRE }) })
    .first();
  await row.getByTestId('track-play').click();
  await openNowPlaying(page);
  await page.getByTestId('np-genre').click();
  const genrePage = page.getByTestId('screen-genre');
  await expect(genrePage).toBeVisible();
  await expect(genrePage.getByTestId('skeleton')).toBeVisible();
  release();
  // The genre query finds nothing (the genre is only on the attachments): the catalog does.
  await expect(genrePage.getByTestId('track-row')).toHaveCount(4);
  await expect(genrePage.getByTestId('empty')).toHaveCount(0);
});

for (const kind of ['genres', 'artists'] as const) {
  test(`${kind}: A–Z sections with separators; the choice persists`, async ({ page }) => {
    await page.goto('/');
    await page.getByTestId(`tab-${kind}`).click();
    const grid = page.getByTestId(kind === 'genres' ? 'genre-grid' : 'artist-grid');
    await expect(grid).toHaveAttribute('data-sort', 'popular');
    // A sort is a choice, not a tab: a screen reader hears a radio group.
    await expect(page.getByTestId(`${kind}-sort`)).toHaveAttribute('role', 'radiogroup');
    await expect(page.getByTestId('grid-sort-popular')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('grid-sort-az').click();
    await expect(grid).toHaveAttribute('data-sort', 'az');
    const heads = grid.getByTestId('az-head');
    await expect.poll(() => heads.count()).toBeGreaterThan(5);
    const tile = kind === 'genres' ? 'genre-tile' : 'artist-tile';
    const attr = kind === 'genres' ? 'data-genre' : 'data-artist';
    const total = page.getByTestId(`screen-${kind}`).locator('.topbar-sub');
    const n = Number(/\d+/.exec((await total.textContent())!)![0]);
    await expect(grid.getByTestId(tile)).toHaveCount(n); // every chunk rendered
    const letters = await heads.evaluateAll((els) => els.map((e) => e.getAttribute('data-letter')!));
    expect(new Set(letters).size).toBe(letters.length);
    expect(letters.every((l) => l === '#' || l === l.toUpperCase())).toBe(true);
    if (letters.includes('#')) expect(letters[0]).toBe('#');
    const ok = await grid.getByTestId('az-section').evaluateAll(
      (secs, [tile, attr]) =>
        secs.every((s) => {
          const l = s.getAttribute('data-letter')!;
          return Array.from(s.querySelectorAll(`[data-testid="${tile}"]`)).every((t) => {
            const c =
              [
                ...t
                  .getAttribute(attr)!
                  .trim()
                  .normalize('NFKD')
                  .replace(/\p{M}+/gu, ''),
              ][0] ?? '';
            if (/[a-z]/i.test(c)) return c.toUpperCase() === l;
            return /\p{L}/u.test(c) ? l !== '#' : l === '#';
          });
        }),
      [tile, attr],
    );
    expect(ok).toBe(true);
    const rule = (await heads.first().locator('.az-rule').boundingBox())!;
    expect(rule.width).toBeGreaterThan(100);

    await page.reload();
    await page.getByTestId(`tab-${kind}`).click();
    await expect(page.getByTestId('grid-sort-az')).toHaveAttribute('aria-checked', 'true');
    await expect(grid).toHaveAttribute('data-sort', 'az');
    await page.getByTestId('grid-sort-popular').click();
    await expect(grid).toHaveAttribute('data-sort', 'popular');
  });
}

test('★ on a genre page: adds it to Favourites, Undo takes it back, and it follows the grid', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-genres').click();
  const grid = page.getByTestId('genre-grid');
  const genre = (await grid.getByTestId('genre-cell').nth(2).getAttribute('data-genre'))!;
  // By name: the grid may still be re-ordering as it fills in.
  await grid.locator(`[data-testid="genre-tile"][data-genre="${genre}"]`).click();
  const star = page.getByTestId('genre-page-fav');
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await expect(star).toHaveAttribute('aria-label', `Favourite ${genre}`);

  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(star).toHaveAttribute('aria-label', `Favourite ${genre}`);
  await expect(page.getByTestId('toast').last()).toHaveText(`Added ${genre} to Favourites`);
  await page.getByTestId('genre-back').click();
  await expect(page.getByTestId('fav-genres').getByTestId('genre-tile')).toHaveText([genre]);

  // Undo from inside the page.
  await page.getByTestId('fav-genres').getByTestId('genre-tile').click();
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('toast').last().getByRole('button', { name: 'Undo' }).click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');

  // Unstarred from the page: gone from Favourites.
  await star.click();
  await page.getByTestId('genre-back').click();
  await page.getByTestId('tab-home').click();
  await page.getByTestId('tab-genres').click();
  await expect(page.getByTestId('fav-genres')).toHaveCount(0);
});

test('after the catalog failed, Genres says so with Retry even when some genres show', async ({ page, backend }) => {
  backend.offline = true;
  await page.goto('/');
  const home = page.getByTestId('screen-home');
  await expect(home.getByTestId('retry')).toBeVisible();
  // The catalog's own first load (in idle time after startup) fails too: Genres says so.
  await page.getByTestId('tab-genres').click();
  const screen = page.getByTestId('screen-genres');
  await expect(screen.getByTestId('retry')).toBeVisible();
  await expect(screen.getByTestId('genre-tile')).toHaveCount(0);
  backend.offline = false;
  // Home loads again (the new-tracks pill's reload; Redial would refresh the catalog too):
  // its page brings some genres, the catalog itself is still the failed one.
  await page.getByTestId('tab-home').click();
  await page.evaluate(() => window.__cyberjukeFreshness.refreshLatest());
  await expect(page.getByTestId('track-play').first()).toBeVisible();
  await page.getByTestId('tab-genres').click();
  await expect(screen.getByTestId('genre-tile').first()).toBeVisible();
  await expect(screen.getByTestId('retry')).toBeVisible();
  await screen.getByTestId('retry').click();
  await expect(screen.locator('.topbar-sub')).toContainText('genres on the Jukebox');
  await expect(screen.getByTestId('retry')).toHaveCount(0);
});

test("a genre page shows the songs already on the phone while Cyberspace's page loads", async ({ page, backend }) => {
  await start(page);
  await page.getByTestId('tab-genres').click();
  const tile = page.getByTestId('genre-grid').getByTestId('genre-tile').first();
  await expect(tile).toBeVisible();
  // A slow network: the genre's page takes 3 s to come.
  backend.delay = 3000;
  const answered = page.waitForResponse((r) => r.url().includes(':runQuery'), { timeout: 10_000 });
  await tile.click();
  const rows = page.getByTestId('screen-genre').getByTestId('track-row');
  await expect(rows.first()).toBeVisible({ timeout: 1500 });
  const early = await rows.getByTestId('track-title').allTextContents();
  // Cyberspace's page takes over: the same songs, so nothing moves.
  await answered;
  await expect(page.getByTestId('screen-genre').getByTestId('skeleton')).toHaveCount(0);
  expect((await rows.getByTestId('track-title').allTextContents()).slice(0, early.length)).toEqual(early);
});

test("a genre page keeps the songs on the phone when Cyberspace's page fails, with Retry under them", async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-genres').click();
  const tile = page.getByTestId('genre-grid').getByTestId('genre-tile').first();
  await expect(tile).toBeVisible();
  const genre = (await tile.getAttribute('data-genre'))!;
  // The genre's own page fails (the catalog is already on the phone).
  let fail = true;
  await page.route(/firestore\.googleapis\.com\/.*:runQuery/, (route) => {
    const q = JSON.parse(route.request().postData() ?? '{}').structuredQuery;
    if (fail && route.request().method() === 'POST' && isFeedQuery(q) && JSON.stringify(q.where).includes(`"${genre}"`))
      return route.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' }, body: '{}' });
    return route.fallback();
  });
  await tile.click();
  const screen = page.getByTestId('screen-genre');
  const rows = screen.getByTestId('track-row');
  const retry = screen.getByRole('button', { name: 'Retry loading more' });
  await expect(retry).toBeVisible();
  // The rows stay: no error screen in their place.
  await expect(rows.first()).toBeVisible();
  await expect(screen.getByTestId('error')).toHaveCount(0);
  // Retry, now that it answers: Cyberspace's page.
  fail = false;
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(rows.first()).toBeVisible();
});

test('a page opened from the keyboard takes focus at its title, and Back gives focus back to the tile that opened it', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-genres').click();
  const grid = page.getByTestId('genre-grid');
  await expect.poll(() => grid.getByTestId('genre-tile').count()).toBeGreaterThan(3);
  // Tab to the second tile (past the first tile's star).
  await grid.getByTestId('genre-tile').first().focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const tile = grid.getByTestId('genre-tile').nth(1);
  await expect(tile).toBeFocused();
  const genre = (await tile.getAttribute('data-genre'))!;
  await page.keyboard.press('Enter');
  const title = page.getByTestId('screen-genre').locator('h1.topbar-title');
  await expect(title).toHaveText(new RegExp(genre, 'i'));
  await expect(title).toBeFocused();
  // Focus is there for a screen reader's sake: a heading isn't a control, so no ring.
  expect(await title.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
  // Back (Escape on the web, as Android back): the tile has focus again, not the top of the page.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('screen-genre')).toHaveCount(0);
  await expect(grid.locator(`[data-testid="genre-tile"][data-genre="${genre}"]`)).toBeFocused();
  // The page's own Back arrow does the same.
  await page.keyboard.press('Enter');
  await expect(title).toBeFocused();
  await page.getByTestId('genre-back').click();
  await expect(grid.locator(`[data-testid="genre-tile"][data-genre="${genre}"]`)).toBeFocused();
});

test('Back after starring a genre on its page, which moves its tile, gives focus to the Genres title, not to nothing', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-genres').click();
  const grid = page.getByTestId('genre-grid');
  await expect.poll(() => grid.getByTestId('genre-tile').count()).toBeGreaterThan(3);
  await grid.getByTestId('genre-tile').nth(1).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('screen-genre').locator('h1.topbar-title')).toBeFocused();
  // ★: the tile that opened the page moves up into Favourites (a new one; the old one is gone).
  await page.getByTestId('genre-page-fav').click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('screen-genre')).toHaveCount(0);
  await expect(page.getByTestId('screen-genres').locator('h1.topbar-title')).toBeFocused();
});

test("after the new-tracks pill, a genre page seen before loads Cyberspace's page again, as Home does, instead of its old copy", async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes(':runQuery') && r.method() === 'POST') asked.push(r.postData() ?? '');
  });
  await start(page);
  await page.getByTestId('tab-genres').click();
  const tile = page.getByTestId('genre-grid').getByTestId('genre-tile').first();
  const name = (await tile.getAttribute('data-genre'))!;
  const forGenre = () => asked.filter((q) => q.includes(`"${name}"`)).length;
  await tile.click();
  await expect.poll(forGenre).toBe(1);
  await expect(page.getByTestId('screen-genre').getByTestId('track-row').first()).toBeVisible();
  await page.getByTestId('genre-back').click();
  // Seen again, unchanged: its copy, no new request.
  await page.getByTestId('genre-grid').getByTestId('genre-tile').first().click();
  await expect(page.getByTestId('screen-genre').getByTestId('track-row').first()).toBeVisible();
  expect(forGenre()).toBe(1);
  await page.getByTestId('genre-back').click();
  await page.evaluate(() => window.__cyberjukeFreshness.refreshLatest());
  await page.getByTestId('genre-grid').getByTestId('genre-tile').first().click();
  await expect.poll(forGenre).toBe(2);
});
