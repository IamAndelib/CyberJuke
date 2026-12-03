import { expect, test } from '../fixtures';
import { seedStorage, SETTINGS_KEY, start, openLibrary } from '../helpers';

/**
 * Playback must not re-render the screen. Counts Preact renders through the dev/test
 * `options` hook (window.__cyberjukeRenders) while a track plays with Now Playing
 * closed. Before this was fixed: App re-rendered every second and the tree did ~200
 * component renders a second.
 */

type Renders = { counts: Record<string, number>; reset(): void };

test('playback with the sheet closed re-renders (almost) nothing', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Pause');
  // Wait for playback to have settled (buffering over: the progress bar moves).
  // Percent played: the fill's scaleX as last written (not mid-transition).
  const progress = () => page.getByTestId('mini-progress').evaluate((el) => 100 * Number(/scaleX\(([\d.]+)\)/.exec((el.firstElementChild as HTMLElement).style.transform)?.[1] ?? 0));
  const p0 = await progress();
  await expect.poll(progress).toBeGreaterThan(p0);

  await page.evaluate(() => (window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.reset());
  const t0 = Date.now();
  // About 4 s of playback: the fake player's clock (and our progress bar) keeps moving.
  const p1 = await progress();
  await expect.poll(async () => (await progress()) - p1, { timeout: 10_000 }).toBeGreaterThan((4 / 247) * 100);
  const secs = (Date.now() - t0) / 1000;
  const counts = await page.evaluate(() => ({ ...(window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.counts }));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  console.info(`renders over ${secs.toFixed(1)} s: ${JSON.stringify(counts)} (${(total / secs).toFixed(2)}/s)`);
  expect((counts.App ?? 0) / secs, 'full-app renders per second').toBeLessThan(2);
  expect(counts.App ?? 0).toBe(0);
  expect(counts.TrackRow ?? 0).toBe(0);
  expect(total / secs, 'component renders per second').toBeLessThan(2);

  // Control: the counter does count (opening Now Playing renders it).
  await page.getByTestId('mini-open').click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.counts.NowPlaying ?? 0)).toBeGreaterThan(0);
});

/**
 * With Now Playing open, the clock ticking re-renders the clock and the seek bar, not the
 * sheet. Before this was fixed, the whole sheet (Up next, every row's art) re-rendered every
 * second: about 120 component renders a second with a full Up next.
 */
test('playback with Now Playing open re-renders the clock, not the sheet', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await page.getByTestId('mini-open').click();
  await expect(page.getByTestId('upnext-row').first()).toBeVisible();
  const time = page.getByTestId('time-pos');
  const t1 = await time.textContent();
  await expect(time).not.toHaveText(t1!);
  await page.evaluate(() => (window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.reset());
  const t0 = Date.now();
  const t2 = await time.textContent();
  // Four ticks of the clock.
  for (let i = 0; i < 4; i++) {
    const t = await time.textContent();
    await expect(time).not.toHaveText(t!);
  }
  const secs = (Date.now() - t0) / 1000;
  const counts = await page.evaluate(() => ({ ...(window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.counts }));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  console.info(`Now Playing open, ${t2} on, renders over ${secs.toFixed(1)} s: ${JSON.stringify(counts)} (${(total / secs).toFixed(2)}/s)`);
  expect(counts.NowPlaying ?? 0).toBe(0);
  // About 1 a second; room for an incidental render (a feed refresh) on a slow runner.
  expect(total / secs, 'component renders per second').toBeLessThan(5);
});

/**
 * A station on air: the source card in Now Playing (SignalSource) follows which station plays, not the clock,
 * so a position tick re-renders it no more than it does the sheet.
 */
test('a station on air: a position tick re-renders no SignalSource', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-radio').click();
  await page.getByTestId('station-tune').first().click();
  await page.getByTestId('mini-open').click();
  await expect(page.getByTestId('np-station-next')).toBeVisible();
  const time = page.getByTestId('time-pos');
  const t1 = await time.textContent();
  await expect(time).not.toHaveText(t1!);
  await page.evaluate(() => (window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.reset());
  for (let i = 0; i < 4; i++) {
    const t = await time.textContent();
    await expect(time).not.toHaveText(t!);
  }
  const counts = await page.evaluate(() => ({ ...(window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.counts }));
  console.info(`station on air, four ticks: ${JSON.stringify(counts)}`);
  expect(counts.SignalSource ?? 0).toBe(0);
});

/**
 * Up next shows the whole queue: a 2000-track list (the bridge's most) renders a screen's rows past the playing one
 * at first, as Liked does, and every row as you scroll down to it; the clock ticking re-renders no row, nor Up next.
 */
test('a 2000-track list: every row is in Up next, and a position tick re-renders none of them', async ({ page }) => {
  const tr = (i: number) => ({ id: `big${i}`, ytId: `bigsong${String(i).padStart(4, '0')}`, title: `Big ${i}`, artist: 'Big Artist', genre: 'test', by: 'someone' });
  await seedStorage(page, { 'CapacitorStorage.liked': Array.from({ length: 2000 }, (_, i) => tr(i)), [SETTINGS_KEY]: { autoplay: false } });
  await start(page);
  await openLibrary(page, 'liked');
  await page.getByTestId('liked-list').getByTestId('track-play').first().click();
  await page.getByTestId('mini-open').click();
  const rows = page.getByTestId('up-next').locator('li[data-track-id]');
  await expect(rows.first()).toBeVisible();
  // A screen's rows, not all 2000 at once.
  expect(await rows.count()).toBeLessThan(200);
  const time = page.getByTestId('time-pos');
  const t1 = await time.textContent();
  await expect(time).not.toHaveText(t1!);
  await page.evaluate(() => (window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.reset());
  for (let i = 0; i < 4; i++) {
    const t = await time.textContent();
    await expect(time).not.toHaveText(t!);
  }
  const counts = await page.evaluate(() => ({ ...(window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.counts }));
  console.info(`2000 rows, four ticks: ${JSON.stringify(counts)}`);
  expect(counts.UpNext ?? 0).toBe(0);
  expect(counts.UpRow ?? 0).toBe(0);
  // Every row comes as you scroll down to it, the last one too.
  for (let n = await rows.count(); n < 2000; n = await rows.count()) {
    await rows.last().scrollIntoViewIfNeeded();
    await expect.poll(() => rows.count()).toBeGreaterThan(n);
  }
  await rows.last().scrollIntoViewIfNeeded();
  await expect(rows.last()).toBeInViewport();
  await expect(rows.last()).toHaveAttribute('data-track-id', 'big1999');
});

/**
 * Deep in a 2000-track list (track 1991, found with Search in Library: Liked plays from it), opening Now Playing
 * renders Up next's first chunk of rows from the top, not every row down to the playing one; a tick re-renders none.
 */
test('a 2000-track list played near its end: Now Playing opens on a chunk of Up next rows, and a tick re-renders none', async ({ page }) => {
  const tr = (i: number) => ({ id: `big${i}`, ytId: `bigsong${String(i).padStart(4, '0')}`, title: `Big ${i}`, artist: 'Big Artist', genre: 'test', by: 'someone' });
  await seedStorage(page, { 'CapacitorStorage.liked': Array.from({ length: 2000 }, (_, i) => tr(i)), [SETTINGS_KEY]: { autoplay: false } });
  await page.goto('/');
  await page.getByTestId('tab-library').click();
  await page.getByTestId('search-fab').click();
  await page.getByTestId('search-input').fill('Big 1990');
  await page.getByTestId('here-results').getByTestId('track-title').getByText('Big 1990', { exact: true }).click();
  await expect(page.getByTestId('mini-title')).toHaveText('Big 1990');
  const renders = () => page.evaluate(() => ({ ...(window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.counts }));
  const reset = () => page.evaluate(() => (window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.reset());
  await reset();
  await page.getByTestId('mini-open').click();
  const rows = page.getByTestId('up-next').locator('li[data-track-id]');
  await expect(rows.first()).toHaveAttribute('data-track-id', 'big0');
  const opened = await renders();
  console.info(`Now Playing opened at track 1991 of 2000: ${JSON.stringify(opened)}`);
  expect(opened.UpRow ?? 0).toBeLessThanOrEqual(70);
  expect(await rows.count()).toBeLessThanOrEqual(70);
  const time = page.getByTestId('time-pos');
  const t1 = await time.textContent();
  await expect(time).not.toHaveText(t1!);
  await reset();
  for (let i = 0; i < 3; i++) {
    const t = await time.textContent();
    await expect(time).not.toHaveText(t!);
  }
  expect((await renders()).UpRow ?? 0).toBe(0);
});

/**
 * A star tap re-renders the star (and its tile), never the grid or page around it. Before
 * this was fixed, the favourites were read at the top of the grids and pages: one tap
 * re-rendered every tile of the Artists grid, even from an artist page on top of it.
 * Times are logged with the CPU slowed 4×, like a mid-range phone.
 */
test('a favourite star tap re-renders the star, not the grid or page around it', async ({ page }) => {
  await start(page);
  const renders = () => page.evaluate(() => ({ ...(window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.counts }));
  const reset = () => page.evaluate(() => (window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.reset());
  // Tap, then wait for the frame that shows it: what the finger feels.
  const tap = (selector: string) =>
    page.evaluate(async (sel) => {
      const el = document.querySelector<HTMLElement>(sel)!;
      const t0 = performance.now();
      el.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return Math.round(performance.now() - t0);
    }, selector);
  const cdp = await page.context().newCDPSession(page);
  // The page has finished loading (its shelves, its tracks): nothing renders for 600 ms.
  const quiet = () =>
    expect(async () => {
      await reset();
      await page.waitForTimeout(600);
      expect(Object.keys(await renders())).toHaveLength(0);
    }).toPass({ timeout: 15_000 });

  await page.getByTestId('tab-artists').click();
  // Every tile rendered (the grid fills in chunks).
  await expect.poll(() => page.getByTestId('artist-cell').count(), { timeout: 15_000 }).toBeGreaterThan(300);
  // Its last chunk renders in idle time, which can come late on a busy machine.
  await quiet();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const results: Record<string, unknown> = {};

  // 1. A tile's star on the Artists grid.
  await reset();
  results.gridMs = await tap('[data-testid="artist-grid"] [data-testid="artist-fav"]');
  // Moved up into ★ Favourites (gone from the grid).
  await expect(page.getByTestId('fav-artists').getByTestId('artist-fav')).toHaveAttribute('aria-pressed', 'true');
  const grid = await renders();
  results.grid = grid;

  // 2. The star on an artist page, with the Artists grid mounted behind it.
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.locator('[data-testid="artist-grid"] [data-testid="artist-tile"]').nth(3).click();
  await expect(page.getByTestId('artist-page-fav')).toBeVisible();
  await quiet();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await reset();
  results.artistPageMs = await tap('[data-testid="artist-page-fav"]');
  await expect(page.getByTestId('artist-page-fav')).toHaveAttribute('aria-pressed', 'true');
  const artistPage = await renders();
  results.artistPage = artistPage;

  // 3. The star on a genre page.
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').first().click();
  await expect(page.getByTestId('genre-page-fav')).toBeVisible();
  await quiet();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await reset();
  results.genrePageMs = await tap('[data-testid="genre-page-fav"]');
  await expect(page.getByTestId('genre-page-fav')).toHaveAttribute('aria-pressed', 'true');
  const genrePage = await renders();
  results.genrePage = genrePage;
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  console.info(`favourite taps (CPU 4× slower): ${JSON.stringify(results)}`);

  for (const c of [grid, artistPage, genrePage]) {
    for (const big of ['App', 'ArtistGrid', 'ArtistTiles', 'ArtistPage', 'GenreGrid', 'GenreTiles', 'GenreDetail', 'TrackRow']) {
      expect(c[big] ?? 0, `${big} re-rendered`).toBe(0);
    }
  }
  // The tapped tile, and its copy in ★ Favourites.
  expect(grid.ArtistTile ?? 0).toBeLessThanOrEqual(2);
  expect(artistPage.ArtistTile ?? 0).toBeLessThanOrEqual(2);
});

/**
 * A track change re-renders the rows it concerns (the one that stops and the one that
 * starts being current), not the lists around them. Before this was fixed, the Library
 * re-rendered on every track change (its Recently played count), and every row with it;
 * Recently played rendered its whole history (up to 1000 rows) at once.
 */
test('a track change re-renders the current rows, not the lists; history renders in chunks', async ({ page }) => {
  const tr = (i: number) => ({ id: `seed${i}`, ytId: `abcdefg${String(i).padStart(4, '0')}`, title: `Seeded ${i}`, artist: 'Seeded Artist', genre: 'test', by: 'someone' });
  const now = Date.now();
  await seedStorage(page, {
    'CapacitorStorage.liked': Array.from({ length: 200 }, (_, i) => tr(i)),
    'CapacitorStorage.history': Array.from({ length: 400 }, (_, i) => ({ track: tr(1000 + i), playedAt: now - i * 60_000 })),
  });
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openLibrary(page, 'liked');
  await expect(page.getByTestId('liked-list').getByTestId('track-row').first()).toBeVisible();
  const renders = () => page.evaluate(() => ({ ...(window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.counts }));
  const reset = () => page.evaluate(() => (window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.reset());
  await reset();
  for (let i = 0; i < 3; i++) {
    const title = await page.getByTestId('mini-title').textContent();
    await page.getByTestId('mini-next').click();
    await expect(page.getByTestId('mini-title')).not.toHaveText(title!);
  }
  const liked = await renders();
  console.info(`3 track changes on Liked: ${JSON.stringify(liked)}`);
  expect(liked.Library ?? 0).toBe(0);
  expect(liked.TrackRow ?? 0).toBeLessThanOrEqual(6);

  await openLibrary(page, 'recent');
  await expect(page.getByTestId('recent-list').getByTestId('track-row').first()).toBeVisible();
  // The first chunk, not all 400 plays.
  expect(await page.getByTestId('recent-list').getByTestId('track-row').count()).toBeLessThan(150);

  // Each track that plays goes on top of Recently played: the rows already there stay as they are.
  await reset();
  for (let i = 0; i < 3; i++) {
    const title = await page.getByTestId('mini-title').textContent();
    await page.getByTestId('mini-next').click();
    await expect(page.getByTestId('mini-title')).not.toHaveText(title!);
    await expect(page.getByTestId('recent-list').getByTestId('track-title').first()).toHaveText(await page.getByTestId('mini-title').textContent() ?? '');
  }
  const recent = await renders();
  console.info(`3 track changes on Recently played: ${JSON.stringify(recent)}`);
  expect(recent.TrackRow ?? 0).toBeLessThanOrEqual(12);
});

test('opening Search draws about a screen of the Jukebox in its first frame, not 60 rows', async ({ page }) => {
  await start(page);
  await expect(page.getByTestId('track-row').first()).toBeVisible();
  const rows = await page.getByTestId('search-fab').evaluate(async (el) => {
    (el as HTMLElement).click();
    return new Promise<number>((r) => {
      const f = () => {
        const list = document.querySelector('[data-testid="search-latest"]');
        if (list) r(list.querySelectorAll('[data-testid="track-row"]').length);
        else requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
  });
  expect(rows).toBeGreaterThan(0);
  expect(rows).toBeLessThanOrEqual(15);
});


test('the first visit to Artists draws about a screen of tiles in its first frame, the rest after', async ({ page }) => {
  await start(page);
  await expect(page.getByTestId('track-row').first()).toBeVisible();
  const tiles = await page.getByTestId('tab-artists').evaluate(async (el) => {
    (el as HTMLElement).click();
    return new Promise<number>((r) => {
      const f = () => {
        const grid = document.querySelector('[data-testid="artist-grid"]');
        if (grid) r(grid.querySelectorAll('[data-testid="artist-tile"]').length);
        else requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
  });
  expect(tiles).toBeGreaterThan(0);
  expect(tiles).toBeLessThanOrEqual(24);
  // The rest follow in idle time, in full chunks (a screenful only comes first): each idle
  // pass re-renders every tile so far, so small steps all the way would cost ~5x the renders.
  const next = await page.getByTestId('artist-grid').evaluate(async (grid) => {
    const count = () => grid.querySelectorAll('[data-testid="artist-tile"]').length;
    for (let i = 0; i < 500 && count() <= 24; i++) await new Promise((r) => setTimeout(r, 10));
    return count();
  });
  expect(next).toBeGreaterThanOrEqual(24 + 120);
});
