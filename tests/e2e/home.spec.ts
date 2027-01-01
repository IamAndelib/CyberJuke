import { expect, newPost, test, POSTS_URL, apiJson, postsQuery } from '../fixtures';
import {
  box,
  isFeedQuery,
  openNowPlaying,
  openSettings,
  playerCalls,
  seedStorage,
  setOffline,
  SETTINGS_KEY,
  start,
  textSize,
  toastsGone,
  touchDrag,
  waitForTracks,
  queueState,
  isFreshnessQuery,
  newerPosts,
  homeSettled,
  isCatalogQuery,
} from '../helpers';
import { AUTOPLAY_BATCH } from '../../src/player/types';

/** Home: the Latest feed, genre chips, Top picks, the new-tracks pill and the CI autoplay hook. */

test('tracks load on Home', async ({ page }) => {
  await start(page);
  const rows = page.getByTestId('track-row');
  expect(await rows.count()).toBeGreaterThanOrEqual(5);
  const titles = await page.getByTestId('track-title').allTextContents();
  expect(titles.every((t) => t.trim().length > 0)).toBe(true);
  await expect(rows.first()).toContainText('posted by @');
  await expect(page.getByTestId('sort-latest')).toHaveAttribute('aria-checked', 'true');
  // Home has no Play all (genre pages and Library keep theirs).
  await expect(page.getByTestId('screen-home').locator('.actions')).toHaveCount(0);
  // Signed out: no members-only, banned or deleted posts.
  await expect(page.getByTestId('members-tag')).toHaveCount(0);
});

test('offline at the end of the list: it says more comes once back, asks for nothing, and loads more on reconnect', async ({ page, backend }) => {
  await start(page);
  const rows = page.getByTestId('track-row');
  const before = await rows.count();
  await setOffline(page, backend, true);
  const asked = backend.queries.length;
  await rows.last().scrollIntoViewIfNeeded();
  const foot = page.locator('.list-foot').last();
  await expect(foot).toHaveText("No carrier. More loads when you're back.");
  await expect(page.getByRole('button', { name: 'Retry loading more' })).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(backend.queries.length).toBe(asked);
  // Back online: the next page comes by itself.
  await setOffline(page, backend, false);
  await rows.last().scrollIntoViewIfNeeded();
  await expect.poll(() => rows.count()).toBeGreaterThan(before);
});

test('a genre chip filters the list', async ({ page }) => {
  await start(page);
  const chip = page.getByTestId('genre-chip').first();
  const genre = (await chip.getAttribute('data-genre'))!;
  expect(genre).toBeTruthy();
  // Toggle buttons (aria-pressed), not tabs.
  await expect(page.getByTestId('genre-chips')).not.toHaveAttribute('role', 'tablist');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('chip-all')).toHaveAttribute('aria-pressed', 'false');
  await waitForTracks(page);
  const tags = await page.getByTestId('track-list').locator('.tag').allTextContents();
  expect(tags.length).toBeGreaterThan(0);
  for (const t of tags) expect(t.trim()).toBe(genre);
  await page.getByTestId('chip-all').click();
  await expect(page.getByTestId('chip-all')).toHaveAttribute('aria-pressed', 'true');
});

test('a genre of several words fills its chip too', async ({ page }) => {
  await start(page);
  const genre = (await page.locator('[data-testid="genre-chip"][data-genre*=" "]').first().getAttribute('data-genre'))!;
  // By name: the chips may reorder as the catalog loads.
  await page.locator(`[data-testid="genre-chip"][data-genre="${genre}"]`).click();
  await waitForTracks(page);
  const tags = await page.getByTestId('track-list').locator('.tag').allTextContents();
  expect(tags.length).toBeGreaterThan(0);
  for (const t of tags) expect(t.trim()).toBe(genre);
});

test('?autoplay=latest starts the newest track (CI hook, test builds only)', async ({ page }) => {
  await page.goto('/?autoplay=latest');
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await waitForTracks(page);
  const first = (await page.getByTestId('track-title').first().innerText()).trim();
  await expect(page.getByTestId('mini-title')).toHaveText(first);
});

test('Latest | Top picks and the range are Rails, each a radio group for a screen reader', async ({ page }) => {
  await start(page);
  await expect(page.getByTestId('home-sort')).toHaveAttribute('role', 'radiogroup');
  await expect(page.getByTestId('home-sort').getByRole('radio')).toHaveCount(2);
  await expect(page.getByTestId('saved-range')).toHaveCount(0);
  await page.getByTestId('sort-saved').click();
  await expect(page.getByTestId('sort-saved')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('saved-range')).toHaveAttribute('role', 'radiogroup');
  await expect(page.getByTestId('range-month')).toHaveAttribute('aria-checked', 'true');
  // It's the last 30 days, not the calendar month, and says so.
  await expect(page.getByTestId('range-month')).toHaveText('past 30 days');
  await page.getByTestId('range-all').click();
  await expect(page.getByTestId('range-all')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('saved-list')).toBeVisible();
  await expect(page.locator('.sort-tab, .segmented.range')).toHaveCount(0);
});

test('Top picks with no saves in the past 30 days says so, and its next step, all time, is a primary button', async ({ page }) => {
  // A few years on: none of the Jukebox's posts is from the last month.
  await page.clock.install({ time: new Date('2031-01-15T12:00:00Z') });
  await start(page);
  await page.getByTestId('sort-saved').click();
  await expect(page.getByTestId('screen-home').getByTestId('empty')).toContainText('No saves in the past 30 days');
  const all = page.getByTestId('saved-all-time');
  await expect(all).toHaveText('Show all time');
  await expect(all).toHaveClass(/\bbtn primary\b/);
  await all.click();
  await expect(page.getByTestId('range-all')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('saved-list').getByTestId('track-row').first()).toBeVisible();
});

test('Top picks, all time, lists tracks by descending saves', async ({ page }) => {
  await start(page);
  await page.getByTestId('sort-saved').click();
  await page.getByTestId('range-all').click();
  const saves = page.getByTestId('saved-list').getByTestId('track-saves');
  await expect(saves.first()).toBeVisible();
  const counts = await saves.evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-saves'))));
  expect(counts.length).toBeGreaterThanOrEqual(10);
  expect(counts[0]).toBeGreaterThan(1);
  for (let i = 1; i < counts.length; i++) expect(counts[i]).toBeLessThanOrEqual(counts[i - 1]);
  expect(counts.every((c) => c >= 1)).toBe(true);
  await expect(saves.first()).toHaveText(String(counts[0]));
  // The sort survives a tab switch.
  await page.getByTestId('tab-library').click();
  await page.getByTestId('tab-home').click();
  await expect(page.getByTestId('sort-saved')).toHaveAttribute('aria-checked', 'true');
});

test('the search button sits above the tab bar, then above the mini player; hidden in Settings', async ({ page }) => {
  await start(page);
  const fab = page.getByTestId('search-fab');
  const f0 = await box(fab);
  expect(f0.y + f0.height).toBeLessThanOrEqual((await box(page.locator('.tabbar'))).y);
  await page.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await expect.poll(async () => (await box(fab)).y + (await box(fab)).height).toBeLessThanOrEqual((await box(page.getByTestId('mini-player'))).y);
  expect((await box(fab)).width).toBeGreaterThanOrEqual(44);
  await openSettings(page);
  await expect(fab).toHaveCount(0);
});

test('the new-tracks pill appears when there are newer posts; tapping it refreshes and scrolls to the top', async ({ page, backend }) => {
  let latestFetches = 0;
  await page.route(POSTS_URL, async (route) => {
    const q = postsQuery(route);
    // The freshness check: the newest 25, counted from the newest one shown.
    if (isFreshnessQuery(q)) return route.fulfill(apiJson(200, newerPosts(4, 1)));
    if (isFeedQuery(q) && !q?.cursor) latestFetches++;
    return route.fallback();
  });
  await start(page);
  const first = (await page.getByTestId('track-title').first().innerText()).trim();
  const before = latestFetches;
  await page.getByTestId('screen-home').evaluate((el) => el.scrollTo(0, 900));

  await page.evaluate(() => window.__cyberjukeFreshness.check());
  const pill = page.getByTestId('new-tracks-pill');
  // The NSFW post isn't counted while NSFW is hidden.
  await expect(pill).toHaveText(/3 new tracks/);
  // It shows at once: no slide or fade (the app has no animations).
  expect(await pill.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
  expect((await page.getByTestId('track-title').first().innerText()).trim()).toBe(first);
  expect(latestFetches).toBe(before);
  // Offline it can't load them: hidden until the connection is back, and still there then.
  await setOffline(page, backend, true);
  await expect(pill).toHaveCount(0);
  await setOffline(page, backend, false);
  await expect(pill).toHaveText(/3 new tracks/);

  // Tapped, it goes at once once the list refreshes: never a fading pill left on screen.
  await page.evaluate(() => {
    const w = window as unknown as { __pillFaded: boolean };
    w.__pillFaded = false;
    new MutationObserver(() => {
      const el = document.querySelector('[data-testid="new-tracks-pill"]');
      if (el && (el.classList.contains('out') || getComputedStyle(el).transitionDuration !== '0s')) w.__pillFaded = true;
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  await pill.click();
  await expect(pill).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __pillFaded: boolean }).__pillFaded)).toBe(false);
  await expect.poll(() => page.getByTestId('screen-home').evaluate((el) => el.scrollTop)).toBeLessThan(5);
  await expect.poll(() => latestFetches).toBeGreaterThan(before);
  await waitForTracks(page);
  await toastsGone(page);
});

test('the new-tracks pill on Top picks or a genre chip shows Latest from every genre, where the new posts are', async ({ page }) => {
  await page.route(POSTS_URL, async (route) => {
    const q = postsQuery(route);
    if (isFreshnessQuery(q)) return route.fulfill(apiJson(200, newerPosts(1)));
    return route.fallback();
  });
  await start(page);
  // Latest was left scrolled down: the pill still lands at its top, where the new posts are.
  const home = page.getByTestId('screen-home');
  await home.evaluate((el) => el.scrollTo(0, 900));
  await expect.poll(() => home.evaluate((el) => el.scrollTop)).toBeGreaterThan(500);
  await page.getByTestId('genre-chip').first().click();
  await page.getByTestId('sort-saved').click();
  await page.evaluate(() => window.__cyberjukeFreshness.check());
  const pill = page.getByTestId('new-tracks-pill');
  await expect(pill).toHaveText(/1 new track/);
  await pill.click();
  await expect(pill).toHaveCount(0);
  await expect(page.getByTestId('sort-latest')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('chip-all')).toHaveAttribute('aria-pressed', 'true');
  await waitForTracks(page);
  await expect.poll(() => home.evaluate((el) => el.scrollTop)).toBeLessThan(5);
});

test('pulling to refresh refreshes what you see, a genre or Top picks, also while new posts are waiting; the pill still takes you to them', async ({
  page,
}) => {
  await page.route(POSTS_URL, async (route) => {
    const q = postsQuery(route);
    if (isFreshnessQuery(q)) return route.fulfill(apiJson(200, newerPosts(1)));
    return route.fallback();
  });
  await start(page);
  const chip = page.getByTestId('genre-chip').first();
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  // Nothing new yet: a pull refreshes the genre and stays on it.
  await touchDrag(page, 200, 320, 720, 400);
  await expect(page.getByTestId('ptr')).not.toHaveAttribute('aria-busy', 'true');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => window.__cyberjukeFreshness.check());
  const pill = page.getByTestId('new-tracks-pill');
  await expect(pill).toHaveText(/1 new track/);
  // New posts are waiting, likely in another genre: a pull still refreshes this genre, and stays on it.
  await touchDrag(page, 200, 320, 720, 400);
  await expect(page.getByTestId('ptr')).not.toHaveAttribute('aria-busy', 'true');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(pill).toHaveText(/1 new track/);
  // On Top picks too.
  await page.getByTestId('sort-saved').click();
  await expect(page.getByTestId('saved-list')).toBeVisible();
  await touchDrag(page, 200, 320, 720, 400);
  await expect(page.getByTestId('ptr')).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.getByTestId('sort-saved')).toHaveAttribute('aria-checked', 'true');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(pill).toHaveText(/1 new track/);
  // The pill takes you where the new posts are: Latest from every genre.
  await pill.click();
  await expect(page.getByTestId('chip-all')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('sort-latest')).toHaveAttribute('aria-checked', 'true');
  await expect(pill).toHaveCount(0);
  await waitForTracks(page);
});

test('a song picture still on its way leaves a dark box, not a bright square (dark theme)', async ({ page }) => {
  await seedStorage(page, { 'CapacitorStorage.settings': { theme: 'dark' } });
  // The pictures never arrive (a slow connection, or a list that just opened).
  await page.route(/^https:\/\/i\.ytimg\.com\//, () => undefined);
  await start(page);
  const png = await page.getByTestId('track-row').first().locator('.art').screenshot();
  // Mean luminance of the box (0 black, 1 white), decoded in the page (no network, so no CSP).
  const lum = await page.evaluate(
    async (bytes) => {
      const bmp = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
      const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      const d = ctx.getImageData(0, 0, bmp.width, bmp.height).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      return sum / (d.length / 4) / 255;
    },
    [...png],
  );
  expect(lum).toBeLessThan(0.3);
});

test("Shuffle follows the genre chip: that genre's songs, and more of them after", async ({ page, backend }) => {
  await start(page);
  await homeSettled(page, backend);
  const hero = page.getByTestId('shuffle-all');
  await expect(hero).toContainText('Shuffle the Jukebox');
  await expect(hero).toContainText('Random picks from the whole Jukebox');
  const chip = page.getByTestId('genre-chip').first();
  const genre = (await chip.getAttribute('data-genre'))!;
  await chip.click();
  await expect(hero).toContainText(`Shuffle ${genre}`);
  await expect(hero).toContainText(`Random picks from ${genre}`);
  await hero.click();
  await expect.poll(async () => (await queueState(page)).list.length).toBeGreaterThan(0);
  expect((await queueState(page)).context?.label).toBe(`Shuffle the Jukebox · ${genre}`);
  // S2: it starts with 25 random songs.
  const started = (await playerCalls(page, 'setQueue')).map((c) => (c[1] as { n: number }).n);
  expect(started).toEqual([AUTOPLAY_BATCH]);
  // Already random: played in that order, and the Shuffle button stays off for the next list.
  await openNowPlaying(page);
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('np-close').click();
  // Near the end of the list: more of the genre after it, the queue's own songs (an endless queue, S2, A2).
  await openNowPlaying(page);
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  await rows
    .nth(Math.max(0, (await rows.count()) - 5))
    .locator('.row-main')
    .click();
  await expect.poll(async () => (await queueState(page)).list.length, { message: 'more of the genre after the list' }).toBeGreaterThan(4);
  await expect(page.getByTestId('upnext-autoplay-label')).toHaveCount(0);
  const q = await queueState(page);
  expect(q.context).toEqual({ label: `Shuffle the Jukebox · ${genre}`, mode: 'radio' });
  expect(q.autoplay).toEqual([]);
  expect(q.list.every((t) => t.genre === genre)).toBe(true);
  await page.getByTestId('np-close').click();
  // Back to All: the whole Jukebox again.
  await page.getByTestId('chip-all').click();
  await expect(hero).toContainText('Shuffle the Jukebox');
});

test('a song started while Shuffle is still loading keeps playing', async ({ page, backend }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  let holdAll = false;
  // The Jukebox isn't read yet: Shuffle asks for posts of its own.
  await page.route(POSTS_URL, async (route) => {
    if (holdAll || isCatalogQuery(postsQuery(route))) await held;
    return route.fallback().catch(() => {});
  });
  await start(page);
  holdAll = true;
  const asked = backend.calls.posts;
  await page.getByTestId('shuffle-all').click();
  await expect(page.getByTestId('shuffle-all')).toHaveAttribute('aria-busy', 'true');
  const title = (await page.getByTestId('track-title').first().innerText()).trim();
  await page.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  const starts = (await playerCalls(page, 'setQueue')).length;
  release();
  await expect(page.getByTestId('shuffle-all')).toHaveAttribute('aria-busy', 'false');
  expect(backend.calls.posts).toBeGreaterThan(asked);
  expect((await playerCalls(page, 'setQueue')).length).toBe(starts);
  await expect(page.getByTestId('mini-title')).toHaveText(title);
});

test('the new-tracks pill that could not load the new posts says so and stays', async ({ page, backend }) => {
  await page.route(POSTS_URL, async (route) => {
    if (isFreshnessQuery(postsQuery(route))) return route.fulfill(apiJson(200, newerPosts(2)));
    return route.fallback();
  });
  await start(page);
  await homeSettled(page, backend);
  await page.evaluate(() => window.__cyberjukeFreshness.check());
  const pill = page.getByTestId('new-tracks-pill');
  await expect(pill).toHaveText(/2 new tracks/);
  backend.offline = true;
  await pill.click();
  await expect(page.getByTestId('toast')).toContainText('refresh');
  await expect(pill).toHaveText(/2 new tracks/);
  // And it works once they can be read.
  backend.offline = false;
  await pill.click();
  await expect(pill).toHaveCount(0);
});

test('a long right-to-left title shows its first words, at the left like every other; the "…" is at its end', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const long = 'أغنية طويلة جدا عن القمر والبحر والليل والنجوم التي لا تنتهي أبدا في هذا المساء الجميل';
  await page.route(POSTS_URL, async (route) => {
    if (!isFeedQuery(postsQuery(route))) return route.fallback();
    const posts = [long, 'قمر'].map(
      (title, i) => newPost({ id: `rtl${i}`, title, artist: title, genre: 'rock', yt: `rtlrtlrtl0${i}`, createdAt: new Date().toISOString() }).entry,
    );
    return route.fulfill(apiJson(200, { data: posts, cursor: null }));
  });
  await start(page);
  /** Where the first letter is drawn, in the line's own box. */
  const letter = (sel: string, i: number) =>
    page
      .locator(sel)
      .nth(i)
      .evaluate((el) => {
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const r = document.createRange();
        const node = walk.nextNode()!;
        r.setStart(node, 0);
        r.setEnd(node, 1);
        const [l, b] = [r.getBoundingClientRect(), el.getBoundingClientRect()];
        return { shown: l.left >= b.left - 1 && l.right <= b.right + 1, fromLeft: l.left - b.left, width: b.width };
      });
  for (const sel of ['#app .row-title', '#app .row-artist']) {
    expect((await letter(sel, 0)).shown, sel).toBe(true);
    // A short one stays by the cover, not across the row.
    expect((await letter(sel, 1)).fromLeft, sel).toBeLessThan(80);
  }
  // The mini player's line scrolls from its first words too.
  await page.getByTestId('track-play').first().click();
  await expect(page.locator('[data-testid="mini-title"] .marquee')).toHaveClass(/run/);
  for (const sel of ['[data-testid="mini-title"] .marquee', '.mini-artist']) expect((await letter(sel, 0)).shown, sel).toBe(true);
});

test('pressed, the Shuffle card inverts and its round button keeps its whole size', async ({ page }) => {
  await start(page);
  const hero = page.getByTestId('shuffle-all');
  const bg = await hero.evaluate((el) => getComputedStyle(el).backgroundColor);
  await hero.evaluate((el) => el.setAttribute('data-pressed', ''));
  await expect(hero).not.toHaveCSS('background-color', bg);
  // No ring: that look is Radio's Scan pressed on its own, and here it would shrink the circle.
  await expect(hero.locator('.hero-btn')).toHaveCSS('box-shadow', 'none');
});

for (const width of [320, 360, 412]) {
  test(`at ${width} px a row's genre keeps at least a few letters: a long @name gives way first`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await start(page);
    const meta = page.getByTestId('screen-home').locator('.row-meta');
    expect(await meta.locator('.genre').count()).toBeGreaterThan(5);
    // Squeezed by [members] and a long name, the genre showed one letter ("e"): it keeps about 5 now.
    const squeezed = await meta
      .locator('.genre')
      .evaluateAll((els) => els.filter((el) => el.clientWidth < Math.min(el.scrollWidth, 50)).map((el) => el.textContent));
    expect(squeezed).toEqual([]);
    // The credit is the @name; "posted by" is there for screen readers only.
    const poster = meta.locator('.poster').first();
    await expect(poster).toContainText(/^posted by @/);
    await expect(poster.locator('.sr-only')).toHaveText('posted by ');
  });
}

for (const theme of ['dark', 'c64']) {
  test(`at 320 px the five tab labels show whole, a character's width apart (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 760 });
    await seedStorage(page, { [SETTINGS_KEY]: { theme } });
    await start(page);
    const labels = await page.locator('.tabbar .tab-label').evaluateAll((els) =>
      els.map((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        const rects = [...r.getClientRects()];
        return { lines: rects.length, left: rects[0].left, right: rects[0].right };
      }),
    );
    expect(labels.map((l) => l.lines)).toEqual([1, 1, 1, 1, 1]);
    // Labels run into each other when they are as wide as their tabs: keep 8px (about one letter) between them.
    const gaps = labels.slice(1).map((l, i) => Math.round(l.left - labels[i].right));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(8);
  });
}

test('the tabs are equally wide, and their names whole up to a third larger text', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await start(page);
  const tabs = page.locator('.tabbar .tab');
  const widths = await tabs.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
  expect(new Set(widths).size).toBe(1);
  await textSize(page, 130);
  expect(await tabs.locator('.tab-label').evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent))).toEqual([]);
});

test('at the largest text size the page is no wider than the phone: the tabs and Now Playing stay on it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await start(page);
  await textSize(page, 200);
  // Long tab names made the page wider than the screen, and Now Playing is laid out at the page's width.
  await page.getByTestId('screen-home').getByTestId('track-row').first().click();
  await page.getByTestId('tab-radio').click();
  await expect(page.getByTestId('screen-radio')).toBeVisible();
  expect(await page.evaluate(() => innerWidth)).toBe(360);
  // The mini player grows with its two lines, instead of cutting them off.
  const [mini, text] = [await box(page.getByTestId('mini-player')), await box(page.locator('.mini-text'))];
  expect(text.y).toBeGreaterThanOrEqual(mini.y);
  expect(text.y + text.height).toBeLessThanOrEqual(mini.y + mini.height);
  await page.getByTestId('mini-open').click();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  for (const id of ['np-like', 'np-repeat']) await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
});

test('new posts glow a moment where they land after the pill (a pull lights them the same way); the rows already there do not', async ({ page, backend }) => {
  await start(page);
  const home = page.getByTestId('screen-home');
  const rows = home.getByTestId('track-row');
  const lit = home.locator('.row.moved');
  const post = (n: number) =>
    newPost({
      id: `glow${n}`,
      title: `Fresh ${n}`,
      artist: 'Newcomer',
      genre: 'ambient',
      yt: `Glow00000${n}0`,
      createdAt: new Date(Date.now() + n * 1000).toISOString(),
    });
  const old = await rows.first().getAttribute('data-track-id');
  backend.posts.push(post(1), post(2));
  await page.evaluate(() => window.__cyberjukeFreshness.check());
  await page.getByTestId('new-tracks-pill').click();
  await expect(rows.first()).not.toHaveAttribute('data-track-id', old!);
  await expect(lit).toHaveCount(2);
  await expect(rows.nth(0)).toHaveClass(/\bmoved\b/);
  await expect(rows.nth(1)).toHaveClass(/\bmoved\b/);
  await expect(lit).toHaveCount(0, { timeout: 3000 });
});

test('the pill tapped on a genre chip at its top loads Latest with the new post, which glows', async ({ page, backend }) => {
  await start(page);
  const home = page.getByTestId('screen-home');
  const rows = home.getByTestId('track-row');
  await page.getByTestId('genre-chip').first().click();
  await waitForTracks(page);
  expect(await home.evaluate((el) => el.scrollTop)).toBe(0);
  backend.posts.push(
    newPost({
      id: 'chip1',
      title: 'Fresh from a chip',
      artist: 'Newcomer',
      genre: 'ambient',
      yt: 'Chip0000010',
      createdAt: new Date(Date.now() + 1000).toISOString(),
    }),
  );
  await page.evaluate(() => window.__cyberjukeFreshness.check());
  await page.getByTestId('new-tracks-pill').click();
  await expect(page.getByTestId('chip-all')).toHaveAttribute('aria-pressed', 'true');
  await expect(rows.first()).toContainText('Fresh from a chip');
  await expect(rows.first()).toHaveClass(/\bmoved\b/);
});

test('on a genre chip a pull lights a new post once: the next pull does not light it again', async ({ page, backend }) => {
  await start(page);
  const home = page.getByTestId('screen-home');
  const rows = home.getByTestId('track-row');
  await page.locator('[data-testid="genre-chip"][data-genre="ambient"]').click();
  await waitForTracks(page);
  backend.posts.push(
    newPost({
      id: 'pull1',
      title: 'Fresh in ambient',
      artist: 'Newcomer',
      genre: 'ambient',
      yt: 'Pull0000010',
      createdAt: new Date(Date.now() + 1000).toISOString(),
    }),
  );
  await page.evaluate(() => window.__cyberjukeFreshness.check());
  await expect(page.getByTestId('new-tracks-pill')).toBeVisible();
  const pull = async () => {
    await touchDrag(page, 200, 320, 720, 400);
    await expect(page.locator('[data-testid="ptr"][aria-busy="true"]')).toHaveCount(0, { timeout: 5000 });
  };
  await pull();
  await expect(rows.first()).toContainText('Fresh in ambient');
  await expect(rows.first()).toHaveClass(/\bmoved\b/);
  await expect(home.locator('.row.moved')).toHaveCount(0, { timeout: 3000 });
  await pull();
  await page.waitForTimeout(300);
  await expect(home.locator('.row.moved')).toHaveCount(0);
});
