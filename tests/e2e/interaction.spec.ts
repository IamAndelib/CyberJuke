import type { Page } from '@playwright/test';
import { expect, test, POSTS_URL, postsQuery } from '../fixtures';
import {
  androidBack,
  backCalls,
  box,
  clockStart,
  expectStable,
  openNowPlaying,
  openSearch,
  openSettings,
  playAndOpen,
  playerCalls,
  scrollTo,
  scrollTopOf,
  seedStorage,
  start,
  toastsGone,
  touchDrag,
  touchSwipe,
  touchTap,
  waitForTracks,
  openLibrary,
  isCatalogQuery,
  openGenres,
} from '../helpers';

/**
 * Wave 1c interaction: navigation in place (P4, P5, SM7, M10), undo toasts and confirm
 * sheets (C1, M1, M3), favourites (M8, since reworked: a starred tile moves up), row taps
 * (M9, P10), Search (P9, P7), play contexts and full lists (P2, P3, P8), Settings (C3, U2).
 */

const queues = async (page: Page) => (await playerCalls(page, 'setQueue')).map((c) => c[1] as { n: number; context: { label: string; mode: string } });

/** Wall time in the page has moved on by `ms` (a condition, not a sleep). */
async function elapsed(page: Page, ms: number): Promise<void> {
  const t0 = await page.evaluate(() => performance.now());
  await expect.poll(() => page.evaluate(() => performance.now()), { intervals: [50] }).toBeGreaterThan(t0 + ms);
}

test('an artist opens in place on Home; Back returns to the same scroll position (P4, SM7)', async ({ page }) => {
  await start(page);
  await scrollTo(page, 'screen-home', 900);
  // Mark Home's DOM: it must survive the round trip (kept mounted, not rebuilt).
  await page.getByTestId('screen-home').evaluate((el) => ((el as unknown as { __mark: number }).__mark = 1));
  const row = page
    .locator('[data-testid="track-row"]:visible')
    .filter({ has: page.locator('.row-artist', { hasText: /^[^,]+$/ }) })
    .nth(12);
  await row.getByTestId('track-more').click();
  // (the click may scroll its row into view: this is where we leave from)
  const y = await scrollTopOf(page, 'screen-home');
  expect(y).toBeGreaterThan(300);
  await page.getByTestId('menu-more-by').first().click();
  const artist = page.getByTestId('screen-artist');
  await expect(artist).toBeVisible();
  await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('screen-home')).toBeHidden();
  await page.getByTestId('artist-back').click();
  await expect(artist).toHaveCount(0);
  await expect(page.getByTestId('screen-home')).toBeVisible();
  expect(Math.abs((await scrollTopOf(page, 'screen-home')) - y)).toBeLessThanOrEqual(2);
  expect(await page.getByTestId('screen-home').evaluate((el) => (el as unknown as { __mark?: number }).__mark)).toBe(1);
});

test('visited tabs keep their place; each tab keeps its own pages (SM7, P4)', async ({ page }) => {
  await start(page);
  await scrollTo(page, 'screen-home', 700);
  const y = await scrollTopOf(page, 'screen-home');
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-grid').getByTestId('genre-tile').first().click();
  await expect(page.getByTestId('screen-genre')).toBeVisible();
  await page.getByTestId('tab-home').click();
  await expect(page.getByTestId('screen-home')).toBeVisible();
  expect(Math.abs((await scrollTopOf(page, 'screen-home')) - y)).toBeLessThanOrEqual(2);
  // Hidden tabs are kept but not rendered, and can't be reached.
  const hidden = page.locator('[data-pane="genres"]');
  await expect(hidden).toHaveAttribute('inert', '');
  expect(await hidden.evaluate((el) => getComputedStyle(el).contentVisibility)).toBe('hidden');
  // Back on Genres, its genre page is still open.
  await page.getByTestId('tab-genres').click();
  await expect(page.getByTestId('screen-genre')).toBeVisible();
});

test('tapping the tab you are on scrolls to the top, then goes back to its root (P5)', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-grid').locator('[data-testid="genre-tile"][data-genre="pop"]').click();
  await waitForTracks(page);
  await scrollTo(page, 'screen-genre', 600);
  await page.getByTestId('tab-genres').click();
  await expect.poll(() => scrollTopOf(page, 'screen-genre')).toBe(0);
  await expect(page.getByTestId('screen-genre')).toBeVisible();
  await page.getByTestId('tab-genres').click();
  await expect(page.getByTestId('screen-genre')).toHaveCount(0);
  await expect(page.getByTestId('genre-grid')).toBeVisible();
});

test('a tap on the tab you are on scrolls to the top even right after the app starts, never taken for a second tap (P5)', async ({ page }) => {
  // The page's clock reads as if it had only just started, however long the steps below take.
  await page.addInitScript(() => {
    const real = performance.now.bind(performance);
    performance.now = () => real() - 1e6;
  });
  await page.goto('/');
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-grid').locator('[data-testid="genre-tile"][data-genre="pop"]').click();
  await waitForTracks(page);
  await scrollTo(page, 'screen-genre', 600);
  await page.getByTestId('tab-genres').click();
  await expect(page.getByTestId('screen-genre')).toBeVisible();
  await expect.poll(() => scrollTopOf(page, 'screen-genre')).toBe(0);
});

test('a menu open while the phone turns can be scrolled once it no longer fits', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 900 });
  await start(page);
  await page.getByTestId('track-more').first().click();
  const menu = page.getByTestId('track-menu');
  await expect(menu).toBeVisible();
  await expect(menu).not.toHaveClass(/scrolls/);
  await page.setViewportSize({ width: 900, height: 300 });
  await expect(menu).toHaveClass(/scrolls/);
  await page.setViewportSize({ width: 400, height: 900 });
  await expect(menu).not.toHaveClass(/scrolls/);
});

test('Back closes lyrics, then Now Playing; the app is inert only while the sheet is open (M10, SM5)', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  await expect.poll(() => page.locator('.app').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
  await page.getByTestId('np-lyrics-toggle').click();
  await expect(page.getByTestId('np-lyrics')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('np-lyrics')).toHaveCount(0);
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  // Closing: the app stays inert while the sheet slides away (no style pass over the whole
  // app on its first frame), and isn't once it is down.
  const inertAtClose = await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    return (document.querySelector('.app') as HTMLElement).inert;
  });
  expect(inertAtClose).toBe(true);
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await expect.poll(() => page.locator('.app').evaluate((el) => (el as HTMLElement).inert)).toBe(false);
});

test('a double tap on a row plays once; tapping the playing row opens Now Playing, a paused one resumes (M9)', async ({ page }) => {
  await start(page);
  const play = page.getByTestId('track-play').nth(2);
  await play.dblclick();
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Pause');
  expect(await queues(page)).toHaveLength(1);
  await elapsed(page, 550);
  await play.click();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  expect(await queues(page)).toHaveLength(1); // not restarted
  await page.getByTestId('np-close').click();
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await page.getByTestId('mini-toggle').click();
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Play');
  await elapsed(page, 550);
  await play.click();
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Pause');
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  expect(await queues(page)).toHaveLength(1);
});

test('the playing song tapped in another list starts that list from it, starting over; in its own list it opens Now Playing', async ({ page }) => {
  await start(page);
  const home = page.getByTestId('screen-home').getByTestId('track-play').nth(2);
  await home.click();
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Pause');
  const title = (await page.getByTestId('mini-title').textContent())!.trim();
  expect((await queues(page)).map((q) => q.context.label)).toEqual([`${title} radio`]);
  // The same song in Recently played, another list: a tap starts Recently played from it, from its
  // start, and Now Playing stays closed, as for any other song there.
  await openLibrary(page, 'recent');
  await elapsed(page, 550);
  await page.getByTestId('recent-list').getByTestId('track-play').first().click();
  await expect.poll(async () => (await queues(page)).map((q) => q.context.label)).toEqual([`${title} radio`, 'Recently played']);
  expect('positionMs' in (await queues(page)).at(-1)!).toBe(false);
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  // Tapped again there, its own list now: Now Playing opens, nothing restarts.
  await elapsed(page, 550);
  await page.getByTestId('recent-list').getByTestId('track-play').first().click();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  expect(await queues(page)).toHaveLength(2);
});

/** The Genres grid in its final order (it reorders once the whole catalog has loaded). */
async function genresLoaded(page: Page): Promise<void> {
  await openGenres(page);
}

test('the second tap of a double tap on a tile does not land on the new page (M9)', async ({ page }) => {
  await page.goto('/');
  await genresLoaded(page);
  const tile = page.getByTestId('genre-grid').getByTestId('genre-tile').nth(6);
  await expect(tile).toBeVisible();
  const b = await box(tile);
  await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.getByTestId('screen-genre')).toBeVisible();
  await waitForTracks(page);
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
});

test('a long press on a row opens its menu, and lifting the finger plays nothing (P10)', async ({ page }) => {
  await start(page);
  const b = await box(page.getByTestId('track-play').nth(1));
  const cdp = await page.context().newCDPSession(page);
  const pt = [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
  await expect(page.getByTestId('track-menu')).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(page.getByTestId('track-menu')).toBeVisible();
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
});

test('however long the finger stays down, lifting it after a long press does nothing; the next tap works (P10)', async ({ page }) => {
  await start(page);
  const b = await box(page.getByTestId('track-play').nth(1));
  const cdp = await page.context().newCDPSession(page);
  const pt = [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
  await expect(page.getByTestId('track-menu')).toBeVisible();
  // Held well past the menu opening.
  await elapsed(page, 2000);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(page.getByTestId('track-menu')).toBeVisible();
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
  await page.getByTestId('menu-like').click();
  await expect(page.getByTestId('toast').last()).toHaveText('Added to Liked');
});

test('a scroll that starts on a row never opens its menu (P10)', async ({ page }) => {
  await start(page);
  const b = await box(page.getByTestId('track-play').nth(1));
  const cdp = await page.context().newCDPSession(page);
  const x = b.x + 40;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: b.y + 20, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: b.y - 40, id: 1 }] });
  await elapsed(page, 700);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(page.getByTestId('track-menu')).toBeHidden();
});

test('favouriting a genre tile: a plain toast, Favourites follows at once; removing has Undo (C1, M1, P6)', async ({ page }) => {
  await page.goto('/');
  await genresLoaded(page);
  const grid = page.getByTestId('genre-grid');
  const genre = (await grid.getByTestId('genre-cell').nth(3).getAttribute('data-genre'))!;
  // By name: the tile moves between the grid and ★ Favourites.
  const cellOf = (g: string) => grid.locator(`[data-testid="genre-cell"][data-genre="${g}"]`);
  const star = cellOf(genre).getByTestId('genre-fav');
  await expect(star.locator('svg')).toHaveAttribute('data-icon', 'starOutline');
  await star.click();
  // Adding: a confirmation, nothing to undo (tapping the star again does that).
  const toast = page.getByTestId('toast').last();
  await expect(toast).toHaveText(`Added ${genre} to Favourites`);
  await expect(toast.getByTestId('toast-action')).toHaveCount(0);
  // It moves up into ★ Favourites at once, starred; no copy stays in the grid.
  const favs = page.getByTestId('fav-genres');
  await expect(favs.getByTestId('genre-tile')).toHaveText([genre]);
  await expect(favs.getByTestId('genre-fav').locator('svg')).toHaveAttribute('data-icon', 'star');
  await expect(cellOf(genre)).toHaveCount(0);

  // Favourite a second one, then unfavourite the first from the Favourites section: it goes
  // at once, and Undo puts it back first.
  const other = (await grid.getByTestId('genre-cell').nth(5).getAttribute('data-genre'))!;
  await cellOf(other).getByTestId('genre-fav').click();
  await expect(favs.getByTestId('genre-tile')).toHaveText([genre, other]);
  // One message at a time: the newer one replaces the last.
  await expect(page.getByTestId('toast')).toHaveCount(1);
  await expect(page.getByTestId('toast')).toHaveText(`Added ${other} to Favourites`);
  await favs.getByTestId('genre-fav').first().click();
  await expect(favs.getByTestId('genre-tile')).toHaveText([other]);
  // Back in the grid, unstarred.
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  const removed = page.getByTestId('toast').last();
  await expect(removed).toContainText(`Removed ${genre} from Favourites`);
  const undo = removed.getByTestId('toast-action');
  expect((await box(undo)).height).toBeGreaterThanOrEqual(48);
  expect(await removed.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('auto');
  await undo.click();
  await expect(favs.getByTestId('genre-tile')).toHaveText([genre, other]);
  await expect(cellOf(genre)).toHaveCount(0);
});

/** Star a genre tile, then unstar it in ★ Favourites: leaves the "removed … Undo" toast on screen. */
async function removedToast(page: Page, nth: number) {
  const grid = page.getByTestId('genre-grid');
  const genre = (await grid.getByTestId('genre-cell').nth(nth).getAttribute('data-genre'))!;
  const star = grid.locator(`[data-testid="genre-cell"][data-genre="${genre}"]`).getByTestId('genre-fav');
  await star.click();
  await page.getByTestId('fav-genres').locator(`[data-testid="genre-cell"][data-genre="${genre}"]`).getByTestId('genre-fav').click();
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  const toast = page.getByTestId('toast').last();
  await expect(toast).toContainText(/^Removed .+ from Favourites/);
  return { toast, star };
}

test('a toast swiped left or right goes; a short drag springs back; a swipe from Undo does not undo', async ({ page }) => {
  await page.goto('/');
  await genresLoaded(page);
  for (const dir of [-1, 1]) {
    const { toast, star } = await removedToast(page, 2);
    const b = await box(toast);
    const y = b.y + b.height / 2;
    const x = b.x + b.width / 3;
    await touchSwipe(page, x, x + dir * b.width * 0.6, y, 200);
    await expect(page.getByTestId('toast')).toHaveCount(0);
    // Dismissed, not undone.
    await expect(star).toHaveAttribute('aria-pressed', 'false');
  }

  // A short drag springs back: the toast stays, back in place, and still has its Undo.
  const { toast, star } = await removedToast(page, 4);
  const b = await box(toast);
  await touchSwipe(page, b.x + b.width / 3, b.x + b.width / 3 + 30, b.y + b.height / 2, 600);
  await expect(toast).toBeVisible();
  await expect.poll(() => toast.evaluate((el) => getComputedStyle(el).transform)).toMatch(/^(none|matrix\(1, 0, 0, 1, 0, 0\))$/);
  await expect(toast.getByTestId('toast-action')).toBeVisible();

  // A swipe that starts on the Undo button dismisses; it doesn't press Undo.
  const undo = await box(toast.getByTestId('toast-action'));
  await touchSwipe(page, undo.x + undo.width / 2, undo.x + undo.width / 2 - b.width * 0.6, undo.y + undo.height / 2, 200);
  await expect(page.getByTestId('toast')).toHaveCount(0);
  await expect(star).toHaveAttribute('aria-pressed', 'false');
});

test('an Undo message stays while its button has focus (TalkBack, a keyboard), and runs its time once focus leaves', async ({ page }) => {
  await clockStart(page);
  await page.goto('/');
  await genresLoaded(page);
  const { toast } = await removedToast(page, 2);
  await toast.getByTestId('toast-action').focus();
  await page.clock.runFor(10_000);
  await expect(toast).toBeVisible();
  await page.getByTestId('tab-home').focus();
  await page.clock.runFor(5_000);
  await expect(page.getByTestId('toast')).toHaveCount(0);
});

test('after swiping a toast away, the next tap on the heart works the first time', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  const heart = page.getByTestId('np-like');
  const undoToast = () => page.evaluate(() => window.__cyberjukeToast('Removed from the playlist', undefined, { label: 'Undo', run: () => {} }));
  for (const how of ['flick', 'slow'] as const) {
    await expect(heart).toHaveAttribute('aria-pressed', 'false');
    await undoToast();
    const toast = page.getByTestId('toast').last();
    await expect(toast).toContainText('Removed from the playlist');
    const b = await box(toast);
    const x = b.x + b.width / 3;
    await touchSwipe(page, x, x + b.width * 0.7, b.y + b.height / 2, how === 'flick' ? 90 : 500, how === 'flick' ? 4 : 12);
    await expect(page.getByTestId('toast')).toHaveCount(0);
    // One finger tap, straight after: it likes the song.
    await touchTap(page, heart);
    await expect(heart, `after a ${how} swipe`).toHaveAttribute('aria-pressed', 'true');
    // A toggle keeps its name; pressed says it's liked (WAI-ARIA's button pattern).
    await expect(heart).toHaveAccessibleName('Like');
    await heart.click();
    await expect(heart).toHaveAttribute('aria-pressed', 'false');
  }
});

test('a toast with a button (Undo) stays through a scroll, a tap elsewhere and the wheel; one without goes at once', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  const heart = page.getByTestId('np-like');
  const toast = page.getByTestId('toast');
  const np = await box(page.getByTestId('now-playing'));

  // An Undo message (4 s); its Undo likes the song.
  const removed = async () => {
    await page.evaluate(() =>
      window.__cyberjukeToast('Removed from the playlist', undefined, {
        label: 'Undo',
        run: () => document.querySelector<HTMLElement>('[data-testid="np-like"]')?.click(),
      }),
    );
    await expect(toast).toContainText('Removed from the playlist');
  };
  const stays = async () => {
    await page.waitForTimeout(300);
    await expect(toast).toContainText('Removed from the playlist');
    await expect(toast.getByTestId('toast-action')).toBeVisible();
  };
  // A message with no button.
  const plain = () => page.evaluate(() => window.__cyberjukeToast('Just saying'));
  const goneAtOnce = () => expect(toast).toHaveCount(0, { timeout: 1000 });

  // A finger scrolls Now Playing, to check where the song went: Undo is still there.
  await removed();
  // A toast shows at once: no slide in (the app has no animations).
  expect(await toast.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  await touchDrag(page, np.x + np.width / 2, np.y + np.height * 0.7, np.y + np.height * 0.4, 300);
  await stays();
  // A tap somewhere else (the cover), and the mouse wheel: still there.
  await page.getByTestId('np-art').click();
  await stays();
  await page.mouse.move(np.x + np.width / 2, np.y + np.height / 2);
  await page.mouse.wheel(0, 200);
  await stays();
  // Undo on the toast itself works, and it goes.
  await toast.getByTestId('toast-action').click();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await expect(toast).toHaveCount(0);

  // Another toast replaces it.
  await removed();
  await plain();
  await expect(toast).toHaveText('Just saying');

  // Without a button: a finger scrolling, a tap elsewhere or the wheel and it goes at once.
  await touchDrag(page, np.x + np.width / 2, np.y + np.height * 0.7, np.y + np.height * 0.4, 300);
  await goneAtOnce();
  await plain();
  await page.getByTestId('np-shuffle').click();
  await goneAtOnce();
  await page.getByTestId('np-shuffle').click();
  await plain();
  await page.mouse.wheel(0, 200);
  await goneAtOnce();

  // With its button, it goes when its time is up.
  await removed();
  await expect(toast).toHaveCount(0, { timeout: 9000 });
});

test('Clear history asks first, away from Play; Undo brings the plays back (M3, M1)', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').nth(0).click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await page.getByTestId('track-play').nth(1).click();
  await page.getByTestId('tab-library').click();
  await expect(page.getByTestId('screen-library').locator('.topbar-sub')).toHaveText('Your music');
  await openLibrary(page, 'recent');
  await expect(page.getByTestId('recent-list').getByTestId('track-row')).toHaveCount(2);
  const clear = page.getByTestId('lib-clear');
  const play = page.getByTestId('lib-play-all');
  await expect(play).toHaveText(/Play$/);
  expect((await box(play)).y - (await box(clear)).y).toBeGreaterThan(40);
  await clear.click();
  const sheet = page.getByTestId('confirm-sheet');
  await expect(sheet).toBeVisible();
  await expect(page.getByTestId('confirm-ok')).toHaveText('Clear 2 tracks');
  // A warning: focus starts on the safe choice, so Enter or a stray tap doesn't clear anything.
  await expect(sheet).toHaveAttribute('role', 'alertdialog');
  // TalkBack reads its explanation with its title, not only when explored.
  await expect(sheet).toHaveAccessibleDescription(/\S/);
  await expect(page.getByTestId('confirm-cancel')).toBeFocused();
  await page.getByTestId('confirm-cancel').click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('recent-list').getByTestId('track-row')).toHaveCount(2);
  await clear.click();
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('recent-list').getByTestId('track-row')).toHaveCount(0);
  // Clear has gone with the plays: focus stays on the page, not lost to the document.
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="screen-recent"]'))).toBe(true);
  const toast = page.getByTestId('toast').last();
  await expect(toast).toContainText('Recently played cleared');
  await toast.getByTestId('toast-action').click();
  await expect(page.getByTestId('recent-list').getByTestId('track-row')).toHaveCount(2);
});

test('lists play with their context: Home is a radio, a genre plays its whole list, Play turns shuffle off (P2, P3, P8)', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  const first = (await page.getByTestId('screen-home').getByTestId('track-title').first().textContent())!.trim();
  await expect.poll(async () => (await queues(page)).at(-1)?.context).toEqual({ label: `${first} radio`, mode: 'song' });

  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-grid').locator('[data-testid="genre-tile"][data-genre="pop"]').click();
  await waitForTracks(page);
  const sub = page.getByTestId('screen-genre').locator('.topbar-sub');
  await expect(sub).toHaveText(/^\d+ tracks?$/);
  const total = Number(/\d+/.exec((await sub.textContent())!)![0]);
  const loaded = await page.getByTestId('screen-genre').getByTestId('track-row').count();
  expect(total).toBeGreaterThanOrEqual(loaded);
  await page.getByTestId('genre-shuffle').click();
  await expect.poll(async () => (await queues(page)).at(-1)?.context).toEqual({ label: 'pop', mode: 'list' });
  expect((await queues(page)).at(-1)!.n).toBe(total);
  await openNowPlaying(page);
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('np-close').click();
  await expect(page.getByTestId('genre-play-all')).toHaveText(/Play$/);
  await page.getByTestId('genre-play-all').click();
  await expect.poll(async () => (await queues(page)).length).toBe(3);
  await openNowPlaying(page);
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'false');
});

test('Search: the last query comes back selected, recent searches can be reused and cleared (P9)', async ({ page }) => {
  await start(page);
  await openSearch(page);
  const input = page.getByTestId('search-input');
  await input.fill('lumen');
  await input.press('Enter');
  await page.getByTestId('search-close').click();
  await openSearch(page);
  await expect(input).toHaveValue('lumen');
  expect(await input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 5]);
  await page.getByTestId('search-clear').click();
  const recent = page.getByTestId('recent-search');
  await expect(recent).toHaveText([/lumen/]);
  // Kept across a restart (the query itself isn't).
  await page.reload();
  await waitForTracks(page);
  await openSearch(page);
  await expect(input).toHaveValue('');
  await expect(recent).toHaveText([/lumen/]);
  await recent.first().click();
  await expect(input).toHaveValue('lumen');
  await expect(page.getByTestId('search-results').or(page.getByTestId('search-empty'))).toBeVisible();
  await page.getByTestId('search-clear').click();
  await page.getByTestId('recent-search-remove').first().click();
  await expect(page.getByTestId('recent-searches')).toHaveCount(0);
});

test.describe('Global results', () => {
  test.use({ musicOptions: { delay: 1500 } });
  test('stay on screen, dimmed with a progress line, while the next ones load (P7)', async ({ page }) => {
    await page.goto('/');
    await openSearch(page);
    await page.getByTestId('mode-global').click();
    const input = page.getByTestId('search-input');
    await input.fill('night');
    await expect(page.getByTestId('global-results')).toBeVisible();
    await input.fill('night owls');
    await expect(page.getByTestId('global-stale')).toBeVisible();
    await expect(page.getByTestId('global-loading')).toBeVisible();
    await expect(page.getByTestId('skeleton')).toHaveCount(0);
    await expect(page.getByTestId('global-results').locator('.row-artist').first()).toContainText('night owls');
    await expect(page.getByTestId('global-stale')).toHaveCount(0);
  });
});

test('the artist page says when the Jukebox could not load, and Retry loads it (P7)', async ({ page }) => {
  // The catalog (field-masked, 300-row pages) fails until let through.
  let failing = true;
  await page.route(POSTS_URL, async (route) => {
    const q = postsQuery(route);
    if (failing && isCatalogQuery(q)) return route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: '{}' });
    return route.fallback();
  });
  await page.goto('/');
  await openSearch(page);
  await page.getByTestId('mode-global').click();
  await page.getByTestId('search-input').fill('Lumen');
  await page.getByTestId('filter-artists').click();
  await page.getByTestId('music-open').first().click();
  const jukebox = page.getByTestId('screen-artist').getByTestId('artist-jukebox');
  await expect(jukebox.getByTestId('error')).toContainText("Couldn't load the Jukebox");
  await expect(jukebox.getByTestId('skeleton')).toHaveCount(0);
  failing = false;
  await jukebox.getByTestId('retry').click();
  await expect(jukebox.getByTestId('error')).toHaveCount(0);
  await expect(jukebox.getByTestId('track-row').first().or(jukebox.locator('.section-note'))).toBeVisible();
});

test('Autoplay is on by default and the setting is kept; Settings lines are short (C3, U2)', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  const toggle = page.getByTestId('autoplay-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  const settings = page.getByTestId('screen-settings');
  await expect(page.locator('#autoplay-desc')).toHaveText('When a list or a track ends, similar tracks keep playing.');
  for (const line of [
    'Off: tracks marked NSFW stay hidden.',
    'Adapts to your connection.',
    'Shows a button on Home when new tracks are posted.',
    'Switches to IPv4 by itself when tracks fail to play.',
  ]) {
    await expect(settings).toContainText(line);
  }
  // Every description is one short line (STYLE.md §10); the connection line is a readout.
  const descs = await settings.locator('.setting-desc:not(.net-status)').allTextContents();
  expect(descs.length).toBeGreaterThan(10);
  expect(descs.filter((d) => d.trim().length > 60)).toEqual([]);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await page.reload();
  await openSettings(page);
  await expect(page.getByTestId('autoplay-toggle')).toHaveAttribute('aria-checked', 'false');
});

test('saved settings without the Autoplay key keep it on', async ({ page }) => {
  await seedStorage(page, { 'CapacitorStorage.settings': { theme: 'dark', showNsfw: false, quality: 'high' } });
  await page.goto('/');
  await openSettings(page);
  await expect(page.getByTestId('autoplay-toggle')).toHaveAttribute('aria-checked', 'true');
  await toastsGone(page);
});

test('a sheet is modal: what is behind it is inert and takes no pan, focus goes in and comes back', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  const np = page.getByTestId('now-playing');
  const more = page.getByTestId('np-more');
  await more.click();
  const menu = page.getByTestId('track-menu');
  await expect(menu).toBeVisible();
  // Now Playing (and the app under it) can't be touched or scrolled from under the sheet.
  await expect.poll(() => np.evaluate((el) => (el as HTMLElement).inert)).toBe(true);
  expect(await page.locator('.app').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
  expect(await menu.evaluate((el) => getComputedStyle(el).touchAction)).toBe('none');
  expect(await page.locator('.sheet-wrap.open').evaluate((el) => getComputedStyle(el).touchAction)).toBe('none');
  // Focus is in the sheet; Cancel gives it back to the ⋯ button, and Now Playing is live again.
  await expect.poll(() => menu.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await menu.getByRole('button', { name: '[Cancel]' }).click();
  await expect.poll(() => np.evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  await expect(more).toBeFocused();
  expect(await page.locator('.app').evaluate((el) => (el as HTMLElement).inert)).toBe(true); // still behind Now Playing

  // From a row: the app is inert while the menu is up, and comes back after.
  await page.getByTestId('np-close').click();
  await expect.poll(() => page.locator('.app').evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  const rowMore = page.getByTestId('track-more').nth(1);
  await rowMore.click();
  await expect.poll(() => page.locator('.app').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect.poll(() => page.locator('.app').evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  await expect(rowMore).toBeFocused();
});

test('a toast never covers back-to-top or the block toast, and a plain one lets taps through', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  const home = page.getByTestId('screen-home');
  await home.evaluate((el) => el.scrollTo(0, el.clientHeight * 3));
  const top = home.getByTestId('back-to-top');
  await expect(top).toBeVisible();
  const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

  // An Undo toast sits clear of back-to-top, which still works.
  await page.evaluate(() => window.__cyberjukeToast('Removed from the playlist', undefined, { label: 'Undo', run: () => {} }));
  const toast = page.getByTestId('toast');
  await expect(toast).toHaveText(/Removed from the playlist/);
  expect(overlaps(await box(toast), await box(top))).toBe(false);
  await touchTap(page, top);
  await expect.poll(() => scrollTopOf(page, 'screen-home')).toBe(0);

  // A plain toast, wherever it sits, never takes a tap: the tap lands on what's under it.
  await expect(toast).toHaveCount(0);
  await page.getByTestId('track-more').first().click();
  await page.getByTestId('menu-like').click();
  await expect(toast).toHaveText('Added to Liked');
  expect(await toast.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');

  // While YouTube is blocked, its toast sits above the mini player: a message sits above both.
  await page.evaluate(() => window.__cyberjukeBlock.blocked({ until: Date.now() + 5 * 60_000, reason: 'BOT_CHECK' }));
  const warning = page.getByTestId('block-toast');
  await expect(warning).toBeVisible();
  await page.getByTestId('track-more').first().click();
  await page.getByTestId('menu-like').click();
  await expect(toast).toHaveText(/Removed from Liked/);
  const t = await box(toast);
  expect(t.y + t.height).toBeLessThanOrEqual((await box(warning)).y);
});

test('a second tap where a starred tile was does not star the tile that took its place', async ({ page }) => {
  await page.goto('/');
  await genresLoaded(page);
  const grid = page.getByTestId('genre-grid');
  const favs = page.getByTestId('fav-genres').getByTestId('genre-tile');
  // One favourite already: the next fills its row, so the grid below doesn't move.
  const first = (await grid.getByTestId('genre-cell').nth(0).getAttribute('data-genre'))!;
  await grid.getByTestId('genre-cell').nth(0).getByTestId('genre-fav').click();
  await expect(favs).toHaveText([first]);
  await expect(page.getByTestId('toast')).toHaveCount(0, { timeout: 5000 });
  const genre = (await grid.getByTestId('genre-cell').nth(3).getAttribute('data-genre'))!;
  const next = (await grid.getByTestId('genre-cell').nth(4).getAttribute('data-genre'))!;
  const b = await box(grid.getByTestId('genre-cell').nth(3).getByTestId('genre-fav'));
  // A double tap on the star: the first stars it (it moves up), the second lands on the next.
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await elapsed(page, 300);
  await expect(favs).toHaveText([first, genre]);
  const nextStar = grid.locator(`[data-testid="genre-cell"][data-genre="${next}"]`).getByTestId('genre-fav');
  await expect(nextStar).toHaveAttribute('aria-pressed', 'false');
  // It took the starred one's place; a moment later, a tap there works again.
  expect(Math.abs((await box(nextStar)).y - b.y)).toBeLessThan(2);
  await elapsed(page, 800);
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await expect(favs).toHaveText([first, genre, next]);
});

test('starring from the keyboard keeps focus on the star, which moves with its tile', async ({ page }) => {
  await page.goto('/');
  await genresLoaded(page);
  const grid = page.getByTestId('genre-grid');
  const genre = (await grid.getByTestId('genre-cell').nth(2).getAttribute('data-genre'))!;
  const focused = () =>
    page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return a
        ? `${a.dataset.testid}:${a.closest('[data-genre]')?.getAttribute('data-genre')}:${a.closest('[data-testid="fav-genres"]') ? 'favs' : 'grid'}`
        : null;
    });
  await grid.locator(`[data-testid="genre-cell"][data-genre="${genre}"]`).getByTestId('genre-fav').focus();
  await page.keyboard.press('Enter');
  await expect.poll(focused).toBe(`genre-fav:${genre}:favs`);
  await page.keyboard.press('Enter');
  await expect.poll(focused).toBe(`genre-fav:${genre}:grid`);
});

test('an Undo message never sits on the search button', async ({ page }) => {
  await page.goto('/');
  await genresLoaded(page);
  const grid = page.getByTestId('genre-grid');
  const genre = (await grid.getByTestId('genre-cell').nth(1).getAttribute('data-genre'))!;
  await grid.locator(`[data-testid="genre-cell"][data-genre="${genre}"]`).getByTestId('genre-fav').click();
  await page.getByTestId('fav-genres').getByTestId('genre-fav').first().click();
  const toast = page.getByTestId('toast');
  await expect(toast).toContainText(/^Removed .+ from Favourites/);
  const t = await box(toast);
  const f = await box(page.getByTestId('search-fab'));
  expect(t.y + t.height <= f.y || f.x + f.width <= t.x || t.x + t.width <= f.x).toBe(true);
});

test('a message showing when the block toast appears moves above it', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await page.getByTestId('track-more').nth(2).click();
  await page.getByTestId('menu-like').click();
  await page.getByTestId('track-more').nth(2).click();
  await page.getByTestId('menu-like').click();
  const toast = page.getByTestId('toast');
  await expect(toast).toContainText('Removed from Liked');
  await page.evaluate(() => window.__cyberjukeBlock.blocked({ until: Date.now() + 5 * 60_000, reason: 'BOT_CHECK' }));
  const warning = page.getByTestId('block-toast');
  await expect(warning).toBeVisible();
  await expect.poll(async () => (await box(toast)).y + (await box(toast)).height <= (await box(warning)).y).toBe(true);
});

test('a message that wraps hugs its longest line, with Undo too and after the phone turns', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await start(page);
  const toast = page.getByTestId('toast');
  /** The toast's box against its text's longest line: what's left over besides padding (and Undo). */
  const fit = () =>
    toast.evaluate((t) => {
      const text = t.querySelector('.toast-text')!;
      const range = document.createRange();
      range.selectNodeContents(text);
      const rects = [...range.getClientRects()];
      const cs = getComputedStyle(t);
      const action = t.querySelector('.toast-action');
      const extra = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + (action ? action.getBoundingClientRect().width + parseFloat(cs.columnGap) : 0);
      return {
        lines: new Set(rects.map((r) => Math.round(r.top))).size,
        spare: t.getBoundingClientRect().width - extra - Math.max(...rects.map((r) => r.width)),
      };
    });
  const long = "Signal lost. “A Rather Long Track Title (Extended Club Mix)” picks up when you're back.";

  await page.evaluate((text) => window.__cyberjukeToast(text, 10_000), long);
  await expect(toast).toHaveText(long);
  let f = await fit();
  expect(f.lines).toBeGreaterThan(1);
  expect(f.spare).toBeGreaterThanOrEqual(0);
  expect(f.spare).toBeLessThanOrEqual(1);

  await page.evaluate((text) => window.__cyberjukeToast(text, 10_000, { label: 'Undo', run: () => {} }), long);
  await expect(page.getByTestId('toast-action')).toBeVisible();
  f = await fit();
  expect(f.lines).toBeGreaterThan(1);
  expect(f.spare).toBeGreaterThanOrEqual(0);
  expect(f.spare).toBeLessThanOrEqual(1);

  // Wider: measured again (fewer lines, still no spare room).
  await page.setViewportSize({ width: 412, height: 780 });
  await expect.poll(async () => (await fit()).spare).toBeLessThanOrEqual(1);
  expect((await fit()).spare).toBeGreaterThanOrEqual(0);
});

test('a long unbroken word wraps inside a message, and stays inside an Up next heading', async ({ page }) => {
  const word = 'Supercalifragilisticexpialidociousness';
  await start(page);
  // Wrapped, or (the heading beside [Save as playlist]) cut with "…".
  const inside = (l: ReturnType<Page['getByTestId']>) =>
    l.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const fits = el.scrollWidth <= el.clientWidth + 1 || getComputedStyle(el).textOverflow === 'ellipsis';
      return fits && r.left >= 0 && r.right <= document.documentElement.clientWidth + 1;
    });
  await page.evaluate((text) => window.__cyberjukeToast(text, 10_000), `${word}${word} added to Favourites`);
  const toast = page.getByTestId('toast');
  await expect(toast).toBeVisible();
  expect(await inside(toast)).toBe(true);

  // An artist named so: Up next says "Next from <name>".
  await openSearch(page);
  await page.getByTestId('mode-global').click();
  await page.getByTestId('search-input').fill(word);
  await page.getByTestId('filter-artists').click();
  await page.getByTestId('music-open').first().click();
  await page.getByTestId('artist-top-play').click();
  await openNowPlaying(page);
  const label = page.getByTestId('upnext-list-label');
  await expect(label).toContainText(word);
  expect(await inside(label)).toBe(true);
});

test('Android back closes the topmost thing; native gets back only while there is one, and at the root the app goes to the background', async ({ page }) => {
  await start(page);
  // Home's root: back is left to Android (its back-to-home animation, Android 12+).
  expect(await backCalls(page)).toEqual([false]);
  await playAndOpen(page);
  await expect.poll(() => backCalls(page)).toEqual([false, true]);
  await androidBack(page);
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await expect.poll(() => backCalls(page)).toEqual([false, true, false]);

  await page.getByTestId('open-settings').click();
  await androidBack(page);
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await expect.poll(() => backCalls(page)).toEqual([false, true, false, true, false]);

  // A page on another tab: back pops it, then goes to Home.
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').first().click();
  await expect(page.getByTestId('screen-genre')).toBeVisible();
  await androidBack(page);
  await expect(page.getByTestId('screen-genre')).toHaveCount(0);
  await expect(page.getByTestId('tab-genres')).toHaveAttribute('aria-current', 'page');
  await androidBack(page);
  await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');
  await expect.poll(() => backCalls(page)).toEqual([false, true, false, true, false, true, false]);

  // A back that still reaches the root (older Android): the app goes to the background, Home stays.
  await androidBack(page);
  await expect.poll(() => backCalls(page)).toEqual([false, true, false, true, false, true, false, 'background']);
  await expect(page.getByTestId('screen-home')).toBeVisible();
});

for (const { name, open, sheet, word } of [
  { name: 'the track menu', open: (page: Page) => page.getByTestId('track-more').first().click(), sheet: 'track-menu', word: '[Cancel]' },
  {
    name: 'a question (a station’s info)',
    open: async (page: Page) => {
      await page.getByTestId('tab-radio').click();
      await page.getByTestId('station-info').first().click();
    },
    sheet: 'confirm-sheet',
    // Information, with nothing to cancel.
    word: '[Close]',
  },
]) {
  test(`${name}: only the word ${word} closes and shows the press, not the strip it sits in`, async ({ page }) => {
    await start(page);
    await open(page);
    const s = page.getByTestId(sheet);
    const cancel = s.getByRole('button', { name: word });
    await expect(cancel).toBeVisible();
    const c = (await cancel.boundingBox())!;
    const b = (await s.boundingBox())!;
    expect(c.width).toBeLessThan(b.width / 2);
    expect(c.height).toBeGreaterThanOrEqual(44);
    // A tap on the strip beside the word: the sheet stays.
    await page.mouse.click(b.x + 24, c.y + c.height / 2);
    expect(await expectStable(() => s.isVisible(), 400)).toBe(true);
    await cancel.click();
    await expect(s).toBeHidden();
  });
}

test('a row names its song and describes its meta line, and the current one says so', async ({ page }) => {
  await start(page);
  const row = page
    .locator('[data-testid="track-row"]:visible')
    .filter({ has: page.locator('.row-meta .by') })
    .first();
  const play = row.getByTestId('track-play');
  const title = (await row.getByTestId('track-title').textContent())!;
  await expect(play).toHaveAccessibleName(new RegExp(`^Play ${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} by `));
  // The genre and the poster are read too, not hidden behind the label.
  const by = (await row.locator('.row-meta .by').textContent())!;
  await expect(play).toHaveAccessibleDescription(new RegExp(by.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await expect(play).not.toHaveAttribute('aria-current');
  await play.click();
  await expect(play).toHaveAttribute('aria-current', 'true');
});
