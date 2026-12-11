import { expect, test } from '../fixtures';
import type { Page } from '@playwright/test';
import {
  lineCount,
  musicCalls,
  nextRows,
  openNowPlaying,
  openSearch,
  openSettings,
  saved,
  scrollTo,
  seedStorage,
  setOffline,
  start,
  waitForTracks,
  openLibrary,
} from '../helpers';

/** Search: Jukebox (the local catalog), Global (the music plugin) and Here (the screen it was opened from). */

const BOT_TEXT = "Global isn't available on this network right now. Try again later.";

test('search opens straight to the latest tracks, in chunks, with no hint text', async ({ page }) => {
  await start(page);
  const newest = (await page.getByTestId('track-title').first().textContent())!.trim();
  await openSearch(page);
  await expect(page.getByTestId('mode-jukebox')).toHaveAttribute('aria-selected', 'true');
  const latest = page.getByTestId('search-latest');
  await expect(latest).toBeVisible();
  await expect(page.getByTestId('search')).not.toContainText('Search all');
  await expect(latest.getByTestId('track-title').first()).toHaveText(newest);
  const rows = latest.getByTestId('track-row');
  // About a screen first (the frame after the tap draws only that), more as you scroll.
  const first = await rows.count();
  expect(first).toBeLessThanOrEqual(30);
  await scrollTo(page, 'search', 1e6);
  await expect.poll(() => rows.count()).toBeGreaterThan(first);
  const title = (await rows.nth(3).getByTestId('track-title').textContent())!.trim();
  await rows.nth(3).getByTestId('track-play').click();
  await expect(page.getByTestId('mini-title')).toHaveText(title);
});

test('search finds an artist from the first page and plays it; Escape closes', async ({ page }) => {
  await start(page);
  const row = page
    .getByTestId('track-row')
    .filter({ has: page.locator('.row-artist', { hasText: /^[^,]{4,}$/ }) })
    .first();
  const artist = (await row.locator('.row-artist').textContent())!.trim();
  const title = (await row.getByTestId('track-title').textContent())!.trim();
  await openSearch(page);
  await page.getByTestId('search-input').fill(artist);
  const results = page.getByTestId('search-results');
  const hit = results.getByTestId('track-row').filter({ hasText: title }).filter({ hasText: artist }).first();
  await expect(hit).toBeVisible();
  await hit.getByTestId('track-play').click();
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  await page.getByTestId('search-clear').click();
  await expect(page.getByTestId('search-latest')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('search')).toHaveCount(0);
  await expect(page.getByTestId('screen-home')).toBeVisible();
});

test('search tolerates a typo and offers genre chips', async ({ page }) => {
  await page.goto('/');
  await openSearch(page);
  await page.getByTestId('search-input').fill('electronik');
  await expect(page.getByTestId('search-genre').first()).toBeVisible();
  const genre = (await page.getByTestId('search-genre').first().getAttribute('data-genre'))!;
  await page.getByTestId('search-genre').first().click();
  // The genre opens in place, over Search; Back returns to the results.
  await expect(page.getByTestId('screen-genre')).toBeVisible();
  await expect(page.getByTestId('search')).toBeHidden();
  await expect(page.getByTestId('screen-genre').locator('.topbar-title')).toHaveText(genre);
  await page.getByTestId('genre-back').click();
  await expect(page.getByTestId('search-genre').first()).toBeVisible();
});

test('search header: lean, same height in both modes, underline on the rule, 44px targets', async ({ page }) => {
  await page.goto('/');
  await openSearch(page);
  const header = page.getByTestId('search').locator('header.search-bar');
  // Its arrow goes back, as every page's does, and is named so.
  await expect(page.getByTestId('search-close')).toHaveAttribute('aria-label', 'Back');
  const jukebox = (await header.boundingBox())!;
  expect(jukebox.height).toBeLessThanOrEqual(96);
  expect(await page.locator('.search-field').evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');

  await page.getByTestId('search-input').fill('lumen');
  await page.getByTestId('mode-global').click();
  await expect(page.getByTestId('search-input')).toHaveValue('lumen');
  await expect(page.getByTestId('search-input')).toBeFocused();
  await expect(page.getByTestId('filter-songs')).toBeVisible();
  const global = (await header.boundingBox())!;
  expect(global.height).toBeCloseTo(jukebox.height, 1);

  const on = page.getByTestId('mode-global');
  const under = await on.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const a = getComputedStyle(el, '::after');
    return { bottom: r.bottom - parseFloat(a.bottom), h: parseFloat(a.height), bg: a.backgroundColor };
  });
  expect(Math.abs(under.bottom - (global.y + global.height))).toBeLessThanOrEqual(1);
  expect(under.h).toBe(2);
  expect(under.bg).not.toBe('rgba(0, 0, 0, 0)');
  for (const id of ['mode-jukebox', 'mode-global', 'filter-songs', 'filter-albums']) {
    const b = (await page.getByTestId(id).boundingBox())!;
    expect(b.width, id).toBeGreaterThanOrEqual(44);
    expect(b.height, id).toBeGreaterThanOrEqual(44);
  }
  await on.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('mode-jukebox')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('mode-jukebox')).toBeFocused();
  await expect(page.getByTestId('mode-jukebox')).toHaveAttribute('tabindex', '0');
  await expect(page.getByTestId('mode-global')).toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('mode-global')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('search-input')).toHaveValue('lumen');
  expect(await page.evaluate(() => document.body.innerText)).not.toMatch(/youtube/i);
});

test('Search opens on Jukebox; Global shows every filter; the bridge appears for few results', async ({ page }) => {
  await page.goto('/');
  await openSearch(page);
  await expect(page.getByTestId('mode-jukebox')).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('search-input').fill('the');
  await expect(page.getByTestId('search-results')).toBeVisible();
  await expect(page.getByTestId('search-bridge')).toHaveCount(0);
  await page.getByTestId('search-input').fill('qzxv nebulon');
  await expect(page.getByTestId('search-empty')).toBeVisible();
  const bridge = page.getByTestId('search-bridge');
  await expect(bridge).toHaveText('Search Global for “qzxv nebulon” →');
  await bridge.click();
  await expect(page.getByTestId('mode-global')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('filter-songs')).toHaveAttribute('aria-checked', 'true');
  const results = page.getByTestId('global-results');
  await expect(results).toHaveAttribute('data-filter', 'songs');
  await expect(results.getByTestId('track-row')).toHaveCount(10);
  await results.getByTestId('load-more').click();
  await expect(results.getByTestId('track-row')).toHaveCount(20);
  for (const f of ['albums', 'artists', 'playlists'] as const) {
    await page.getByTestId(`filter-${f}`).click();
    await expect(page.getByTestId('global-results')).toHaveAttribute('data-filter', f);
    await expect(page.getByTestId('music-row').first()).toBeVisible();
    const kinds = await page.getByTestId('music-row').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
    expect(new Set(kinds)).toEqual(new Set([f === 'albums' ? 'album' : f === 'artists' ? 'artist' : 'playlist']));
  }
  // Counts read right, one track too.
  await expect(page.getByTestId('music-row').nth(0)).toContainText('42 tracks');
  // Each opens a page: the chevron at 16 px, as Library's rows and Here's places have.
  const go = page.getByTestId('music-row').first().locator('.row-go svg');
  await expect(go).toHaveAttribute('data-icon', 'chevron');
  await expect(go).toHaveAttribute('width', '16');
  await expect(go).not.toHaveClass(/\bflip\b/);
  await expect(page.getByTestId('music-row').nth(1)).toContainText(/· 1 track$/);
  await page.getByTestId('music-open').first().click();
  await expect(page.getByTestId('screen-album').getByTestId('track-row').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('screen-album')).toHaveCount(0);
  await expect(page.getByTestId('search')).toBeVisible();
  await page.getByTestId('filter-artists').click();
  await page.getByTestId('music-open').first().click();
  await expect(page.getByTestId('screen-artist')).toBeVisible();
  await expect(page.getByTestId('screen-artist').locator('.topbar-title')).toHaveText('qzxv nebulon');
  await openSearch(page);
  await expect(page.getByTestId('mode-here')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Search in qzxv nebulon');
  // P9: a new Here scope starts empty; the last searches are offered under the field.
  await expect(page.getByTestId('search-input')).toHaveValue('');
  await expect(page.getByTestId('recent-search').first()).toHaveText(/qzxv nebulon/);
  await page.getByTestId('search-close').click();
  // P5: tapping Home (the tab you're on) twice goes back to its root.
  await page.getByTestId('tab-home').click();
  await page.getByTestId('tab-home').click();
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await openSearch(page);
  await expect(page.getByTestId('mode-here')).toHaveCount(0);
  await expect(page.getByTestId('mode-jukebox')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('search-latest')).toBeVisible();
});

test('Global search runs from the first letter, debounced; no "at least 2 letters" text', async ({ page }) => {
  await page.goto('/');
  await openSearch(page);
  await page.getByTestId('mode-global').click();
  await expect(page.getByTestId('global-idle')).toBeVisible();
  await expect(page.getByTestId('search')).not.toContainText(/at least/i);
  await page.getByTestId('search-input').fill('q');
  await expect(page.getByTestId('global-results')).toBeVisible();
  expect(await musicCalls(page)).toContainEqual(['search', 'q', 'songs']);
  const n = (await musicCalls(page)).length;
  await page.getByTestId('search-input').pressSequentially('rst', { delay: 30 });
  // The stub credits songs to the query: results for "qrst" mean the last query landed.
  await expect(page.getByTestId('global-results').locator('.row-artist').first()).toContainText('qrst');
  const after = (await musicCalls(page)).slice(n).filter((c) => c[0] === 'search');
  expect(after).toEqual([['search', 'qrst', 'songs']]);
});

/** Words the app no longer uses (docs/STYLE.md); shown or only spoken, none may come back. */
const RETIRED = [
  /Most saved/i,
  /Recent tracks cache/i,
  /Search globally/i,
  /Nothing queued\./i,
  /Saved as /,
  /Jukebox shuffle/i,
  /Download using mobile data/,
  /listening history/i,
  /Next from:/,
  /Next: similar/,
  /Members-only post/,
  /Nothing up next/,
];

/** Everything on the page a person reads or a screen reader says: its text, and its labels, placeholders and titles. */
const wordsOn = (page: Page) =>
  page.evaluate(() => {
    const said = [...document.body.querySelectorAll('*')].flatMap((el) =>
      ['aria-label', 'placeholder', 'title', 'aria-valuetext'].map((a) => el.getAttribute(a) ?? ''),
    );
    return [document.body.innerText, ...said.filter(Boolean)].join('\n');
  });

const noRetired = (seen: string[]) => {
  for (const text of seen) for (const word of RETIRED) expect(text).not.toMatch(word);
};

test('a Global track shows "From Global"; no visible text names YouTube or says "song", or uses a retired term', async ({ page }) => {
  const seen: string[] = [];
  const grab = async () => seen.push(await wordsOn(page));
  await start(page);
  await grab();
  await openSearch(page);
  await grab();
  await page.getByTestId('mode-global').click();
  await grab();
  await page.getByTestId('search-input').fill('Night Owls');
  const results = page.getByTestId('global-results');
  await expect(results.getByTestId('track-row').first()).toBeVisible();
  await grab();
  await results.getByTestId('track-play').nth(2).click();
  await page.getByTestId('search-close').click();
  await page.getByTestId('mini-open').click();
  await expect(page.getByTestId('np-global')).toHaveText('From Global');
  // Nowhere to go: a plain caption, not a card or a button.
  await expect(page.getByRole('button', { name: /From Global/ })).toHaveCount(0);
  expect(await page.getByTestId('np-global').evaluate((el) => [el.tagName, getComputedStyle(el).borderStyle, el.querySelector('svg') == null])).toEqual([
    'P',
    'none',
    true,
  ]);
  await expect(page.getByTestId('np-post')).toHaveCount(0);
  await expect(page.getByTestId('np-genre')).toHaveCount(0);
  await expect(page.getByTestId('np-artist')).toBeVisible();
  await grab();
  await page.getByTestId('np-more').click();
  await expect(page.getByTestId('menu-open-post')).toHaveCount(0);
  await expect(page.getByTestId('menu-open-youtube')).toHaveCount(0); // only while blocked
  await expect(page.getByTestId('menu-more-by').first()).toBeVisible();
  await page.getByTestId('menu-like').click();
  await page.getByTestId('np-close').click();
  for (const t of ['genres', 'artists', 'library', 'radio'] as const) {
    await page.getByTestId(`tab-${t}`).click();
    await expect(page.getByTestId(`screen-${t}`)).toBeVisible();
    await grab();
  }
  await openLibrary(page, 'liked');
  await expect(page.getByTestId('liked-list').getByTestId('track-row')).toHaveCount(1);
  await openLibrary(page, 'recent');
  await expect(page.getByTestId('recent-list').getByTestId('track-row').first()).toBeVisible();
  await openSettings(page);
  await page.locator('details').evaluateAll((els) => els.forEach((d) => ((d as HTMLDetailsElement).open = true)));
  await grab();
  for (const text of seen) expect(text).not.toMatch(/youtube/i);
  // One word for each thing: tracks, not songs (no title here has the word).
  for (const text of seen) expect(text).not.toMatch(/\bsongs?\b/i);
  noRetired(seen);
});

test('no screen shows or speaks a retired term: Top picks, Shuffle the Jukebox, Created, Audio cache, Nothing up next', async ({ page, backend }) => {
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
  const seen: string[] = [];
  const grab = async () => seen.push(await wordsOn(page));
  await start(page);
  await grab();
  await page.getByTestId('sort-saved').click();
  await expect(page.getByTestId('saved-list').getByTestId('track-row').first()).toBeVisible();
  await grab();
  await page.getByTestId('saved-list').getByTestId('track-play').first().click();
  await openNowPlaying(page);
  // A tapped song plays as its radio, named after it.
  await expect(page.getByTestId('np-from')).toHaveText(/^Playing from .+ radio$/);
  await grab();
  await page.getByTestId('np-close').click();
  await page.getByTestId('sort-latest').click();

  // Home's Shuffle: Now Playing and Up next name it; saving Up next says what it made.
  await page.getByTestId('shuffle-all').click();
  await openNowPlaying(page);
  await expect(page.getByTestId('np-from')).toHaveText('Playing from Shuffle the Jukebox');
  await expect(page.getByTestId('upnext-list-label').locator('.upnext-title')).toHaveText('Next from Shuffle the Jukebox');
  await grab();
  await page.getByTestId('upnext-save').click();
  await page.getByTestId('name-input').fill('Mix');
  await page.getByTestId('name-ok').click();
  await expect(page.getByTestId('toast').last()).toHaveText('Created Mix[Open]');
  await grab();
  await page.getByTestId('np-close').click();

  // Library: Liked, Recently played and its Clear confirm, the playlist just made.
  await openLibrary(page, 'liked');
  await expect(page.getByTestId('liked-list').getByTestId('track-row')).toHaveCount(1);
  await grab();
  await openLibrary(page, 'recent');
  await expect(page.getByTestId('recent-list').getByTestId('track-row').first()).toBeVisible();
  await grab();
  await page.getByTestId('lib-clear').click();
  await expect(page.getByTestId('confirm-sheet')).toContainText('Clear Recently played?');
  await grab();
  await page.getByTestId('confirm-cancel').click();
  await page.getByTestId('tab-library').click();
  const mix = page.getByTestId('lib-playlist').filter({ hasText: 'Mix' });
  if (!(await mix.isVisible())) await page.getByTestId('tab-library').click();
  await mix.click();
  await expect(page.getByTestId('screen-playlist').getByTestId('track-row').first()).toBeVisible();
  await grab();

  // An artist page, then one of its albums.
  await page.getByTestId('tab-artists').click();
  await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
  await expect(page.getByTestId('artist-albums').getByTestId('release-card').first()).toBeVisible();
  await grab();
  await page.getByTestId('artist-albums').getByTestId('release-card').first().click();
  await expect(page.getByTestId('screen-album').getByTestId('track-row').first()).toBeVisible();
  await grab();
  await page.getByTestId('tab-home').click();

  // Search, both modes, with few results: the line to the other.
  await openSearch(page);
  await page.getByTestId('search-input').fill('qzxv nebulon');
  await expect(page.getByTestId('search-bridge')).toBeVisible();
  await grab();
  await page.getByTestId('search-bridge').click();
  await expect(page.getByTestId('search-input')).toHaveAttribute('aria-label', 'Search Global');
  await grab();
  await page.getByTestId('search-close').click();

  // Settings, every card open, and the Audio cache's confirm.
  await openSettings(page);
  await page.locator('details').evaluateAll((els) => els.forEach((d) => ((d as HTMLDetailsElement).open = true)));
  await grab();
  await page.getByTestId('cache-clear').click();
  await expect(page.getByTestId('confirm-sheet')).toContainText('Clear audio cache?');
  await grab();
  await page.getByTestId('confirm-cancel').click();

  // Offline, the one saved liked track plays alone: Up next has nothing next, and nothing can come.
  await openLibrary(page, 'liked');
  await saved(page, [liked.ytId]);
  await setOffline(page, backend, true);
  await page.getByTestId('liked-list').getByTestId('track-play').first().click();
  await openNowPlaying(page);
  await expect(page.getByTestId('upnext-row')).toHaveCount(0);
  await expect(page.getByTestId('up-next').locator('.upnext-empty')).toHaveCount(0);
  await grab();
  noRetired(seen);
});

test.describe('Global behind a bot check', () => {
  test.use({ musicOptions: { botCheck: true } });
  test('shows the empty state, then the bot-check message', async ({ page }) => {
    await page.goto('/');
    await openSearch(page);
    await page.getByTestId('mode-global').click();
    await expect(page.getByTestId('global-idle')).toBeVisible();
    expect(await musicCalls(page)).toHaveLength(0);
    await page.getByTestId('search-input').fill('ab');
    await expect(page.getByTestId('global-error')).toContainText(BOT_TEXT);
  });
});

test.describe('while the Jukebox is still indexing', () => {
  test.use({ backendOptions: { delay: 6000 } });

  test('a typed query offers Search Global under "Indexing the Jukebox…"', async ({ page }) => {
    await page.goto('/');
    await openSearch(page);
    await page.getByTestId('search-input').fill('neon');
    await expect(page.getByTestId('search-indexing')).toBeVisible();
    await expect(page.getByTestId('search-bridge')).toHaveText('Search Global for “neon” →');
    await page.getByTestId('search-bridge').click();
    await expect(page.getByTestId('mode-global')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('global-results')).toBeVisible();
  });
});

test("when the Jukebox couldn't load, a typed query still offers Search Global under the error", async ({ page, backend }) => {
  backend.offline = true;
  await page.goto('/');
  await openSearch(page);
  await page.getByTestId('search-input').fill('neon');
  await expect(page.getByTestId('search').getByTestId('retry')).toBeVisible();
  await expect(page.getByTestId('search-bridge')).toHaveText('Search Global for “neon” →');
  await page.getByTestId('search-bridge').click();
  await expect(page.getByTestId('global-results')).toBeVisible();
});

test('Here: search from a genre page is scoped to it; Home has no Here', async ({ page }) => {
  await page.goto('/');
  await openSearch(page);
  await expect(page.getByTestId('mode-here')).toHaveCount(0);
  await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Search the Jukebox');
  await expect(page.getByTestId('search-latest')).toBeVisible();
  await page.getByTestId('search-close').click();
  await page.getByTestId('tab-genres').click();

  const tile = page.getByTestId('genre-grid').locator('[data-testid="genre-tile"][data-genre="pop"]');
  await tile.click();
  await expect(page.getByTestId('screen-genre').getByTestId('track-row').first()).toBeVisible();
  await openSearch(page);
  await expect(page.getByTestId('mode-here')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Search in pop');
  const list = page.getByTestId('here-list');
  await expect(list.getByTestId('track-row').first()).toBeVisible();
  const tags = await list.locator('.tag').allTextContents();
  expect(tags.length).toBeGreaterThan(0);
  for (const t of tags) expect(t.trim()).toBe('pop');
  const firstTitle = (await list.getByTestId('track-title').first().textContent())!.trim();
  await page.getByTestId('search-input').fill(firstTitle);
  const results = page.getByTestId('here-results');
  await expect(results.getByTestId('track-title').first()).toBeVisible();
  for (const t of await results.locator('.tag').allTextContents()) expect(t.trim()).toBe('pop');
  await page.getByTestId('mode-jukebox').click();
  await expect(page.getByTestId('search-input')).toHaveValue(firstTitle);
  await expect(page.getByTestId('search-results')).toBeVisible();
  await page.getByTestId('mode-global').click();
  await expect(page.getByTestId('global-results')).toBeVisible();
  await page.getByTestId('mode-here').click();
  await expect(page.getByTestId('here-results')).toBeVisible();
});

test('Here: search from an album page searches the album, above it', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-artists').click();
  await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
  await page.getByTestId('artist-albums').getByTestId('release-card').first().click();
  const album = page.getByTestId('screen-album');
  await expect(album.getByTestId('track-row').first()).toBeVisible();
  const title = (await page.getByTestId('album-title').textContent())!.trim();
  await openSearch(page);
  await expect(page.getByTestId('mode-here')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', `Search in ${title}`);
  await expect(page.getByTestId('here-list').getByTestId('track-row')).toHaveCount(8);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('search')).toHaveCount(0);
  await expect(album).toBeVisible();
});

test('Here: a song found in an album plays the album from it, as a tap on the album page does', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-artists').click();
  await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
  await page.getByTestId('artist-albums').getByTestId('release-card').first().click();
  const album = page.getByTestId('screen-album');
  await expect(album.getByTestId('track-row')).toHaveCount(8);
  const title = (await page.getByTestId('album-title').textContent())!.trim();
  const titles = (await album.getByTestId('track-title').allTextContents()).map((t) => t.trim());
  await openSearch(page);
  await page.getByTestId('search-input').fill(titles[2]);
  await page.getByTestId('here-results').getByTestId('track-title').getByText(titles[2], { exact: true }).click();
  await openNowPlaying(page);
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
  await expect(page.getByTestId('np-from')).toHaveText(`Playing from ${title}`);
  // The album's songs after it are up next.
  await expect(nextRows(page, 'list').locator('.row-title')).toHaveText(titles.slice(3));
  // A list offers Repeat all (a radio goes from off straight to one).
  const repeat = page.getByTestId('np-repeat');
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'all');
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'one');
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'off');
});

test('the members-only and banned posts never show signed out', async ({ page }) => {
  await page.goto('/');
  await openSearch(page);
  for (const q of ['Velvet Underground Hours', 'Banned Broadcast']) {
    await page.getByTestId('search-input').fill(q);
    await expect(page.getByTestId('search-results').or(page.getByTestId('search-empty'))).toBeVisible();
    await expect(page.getByTestId('search').getByTestId('track-title').getByText(q, { exact: true })).toHaveCount(0);
  }
  await page.getByTestId('search-close').click();
  await waitForTracks(page);
});

test('Here on the Genres tab finds genres by name, typos included; a tap opens the genre', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-genres').click();
  await expect(page.getByTestId('genre-grid').getByTestId('genre-tile').first()).toBeVisible();
  await openSearch(page);
  await expect(page.getByTestId('mode-here')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Search in Genres');
  // Empty: every genre, A to Z.
  const places = page.getByTestId('here-places').getByTestId('here-place');
  await expect(places.first()).toBeVisible();
  const names = await places.evaluateAll((els) => els.map((e) => e.getAttribute('data-place')!));
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })));
  // A typo still finds it.
  await page.getByTestId('search-input').fill('synthwav');
  await expect(places.first()).toHaveAttribute('data-place', 'synthwave');
  // Its arrow is the one every row that opens a page has: the chevron, 16 px.
  await expect(places.first().locator('svg.place-go')).toHaveAttribute('data-icon', 'chevron');
  await expect(places.first().locator('svg.place-go')).toHaveAttribute('width', '16');
  await expect(places.first()).not.toContainText('>');
  await places.first().click();
  await expect(page.getByTestId('screen-genre').locator('.topbar-title')).toHaveText(/synthwave/i);
  // Back returns to Search, query kept.
  await page.getByTestId('genre-back').click();
  await expect(page.getByTestId('search-input')).toHaveValue('synthwav');
});

test('Here on the Artists tab finds artists by name and opens the artist page', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-artists').click();
  const tile = page.getByTestId('artist-grid').getByTestId('artist-tile').first();
  await expect(tile).toBeVisible();
  const name = (await tile.getAttribute('data-artist'))!;
  await openSearch(page);
  await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Search in Artists');
  await page.getByTestId('search-input').fill(name.slice(0, Math.max(3, name.length - 1)));
  const hit = page.getByTestId('here-places').locator(`[data-testid="here-place"][data-place="${name}"]`);
  await expect(hit).toBeVisible();
  // With their track count, as genres have, the one their page shows.
  await expect(hit).toContainText(/\d+ tracks?/);
  const count = (await hit.innerText()).match(/(\d+) tracks?/)![0];
  await hit.click();
  await expect(page.getByTestId('screen-artist')).toBeVisible();
  await expect(page.getByTestId('artist-jukebox').locator('.section-head')).toContainText(count);
  // Nothing matching: a way on to the whole Jukebox.
  await page.getByTestId('artist-back').click();
  await page.getByTestId('search-input').fill('zzqqxx');
  await expect(page.getByTestId('here-empty')).toBeVisible();
});

test('Recent searches: [Clear all] asks first, then empties the list with Undo; × removes one, also with Undo', async ({ page }) => {
  await page.goto('/');
  for (const q of ['neon', 'drive', 'lumen']) {
    await openSearch(page);
    await page.getByTestId('search-input').fill(q);
    await page.getByTestId('search-input').press('Enter');
    await page.getByTestId('search-close').click();
  }
  await openSearch(page);
  await page.getByTestId('search-input').fill('');
  const items = page.getByTestId('recent-search');
  await expect(items).toHaveText([/lumen/, /drive/, /neon/]);
  // A whole list asks first, as Recently played's [Clear] does; [Cancel] keeps it.
  await page.getByTestId('recent-clear').click();
  const confirm = page.getByTestId('confirm-sheet');
  await expect(confirm).toContainText('Clear recent searches?');
  await expect(page.getByTestId('confirm-ok')).toHaveText('Clear 3 searches');
  await confirm.getByRole('button', { name: 'Cancel' }).click();
  await expect(items).toHaveCount(3);
  await page.getByTestId('recent-clear').click();
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('recent-searches')).toHaveCount(0);
  const t = page.getByTestId('toast').filter({ hasText: 'Recent searches cleared' });
  await t.getByTestId('toast-action').click();
  await expect(items).toHaveText([/lumen/, /drive/, /neon/]);
  // One removed with ×: gone at once, and Undo puts it back in its place.
  await page.getByTestId('recent-search-remove').nth(1).click();
  await expect(items).toHaveText([/lumen/, /neon/]);
  const one = page.getByTestId('toast').last();
  await expect(one).toContainText('Removed “drive”');
  await one.getByRole('button', { name: 'Undo' }).click();
  await expect(items).toHaveText([/lumen/, /drive/, /neon/]);
});

test('clearing the field shows the empty-query view at once, never results for the old query', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-genres').click();
  await expect(page.getByTestId('genre-grid').getByTestId('genre-tile').first()).toBeVisible();
  await openSearch(page);
  await page.getByTestId('search-input').fill('zzqqxx');
  await expect(page.getByTestId('here-empty')).toBeVisible();
  // Clear and look in the same task: no debounce wait in between.
  const stale = await page.getByTestId('search-input').evaluate(async (el: HTMLInputElement) => {
    el.value = '';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    return !!document.querySelector('[data-testid="here-empty"]');
  });
  expect(stale).toBe(false);
  await expect(page.getByTestId('here-places')).toBeVisible();
});

test('Jukebox search finds music, not the people who posted it', async ({ page }) => {
  await start(page);
  // A poster's name, read off a row ("posted by @name").
  const by = (await page.getByTestId('track-row').first().locator('.by').textContent())!.replace(/^posted by @/, '').trim();
  await openSearch(page);
  await page.getByTestId('search-input').fill(by);
  await expect(page.getByTestId('search-empty')).toBeVisible();
  await expect(page.getByTestId('search').getByTestId('track-row')).toHaveCount(0);
  // An artist still finds their tracks.
  await page.getByTestId('search-input').fill('neon');
  await expect(page.getByTestId('search-results').getByTestId('track-row').first()).toBeVisible();
});

test("Global's filters all fit on a 360 px phone, on a row of their own", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await start(page);
  await openSearch(page);
  await page.getByTestId('search-input').fill('qzxv nebulon');
  await page.getByTestId('search-bridge').click();
  await expect(page.getByTestId('global-results')).toBeVisible();
  for (const f of ['songs', 'albums', 'artists', 'playlists']) {
    const b = (await page.getByTestId(`filter-${f}`).boundingBox())!;
    expect(b.x, f).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, f).toBeLessThanOrEqual(360);
  }
});

test('Jukebox search offers the artists whose name matches, and one opens their page', async ({ page }) => {
  await start(page);
  // An artist with a name of two words or more, typed in part.
  const artist = (await page
    .locator('[data-testid="track-row"]:visible .row-artist')
    .filter({ hasText: /^\S+ \S+/ })
    .first()
    .textContent())!
    .split(',')[0]
    .trim();
  const word = artist.split(' ').find((w) => w.length > 3) ?? artist;
  await openSearch(page);
  await page.getByTestId('search-input').fill(word.toLowerCase());
  const found = page.getByTestId('search-artists').getByTestId('search-artist');
  await expect(found.filter({ hasText: artist }).first()).toBeVisible();
  await found.filter({ hasText: artist }).first().click();
  await expect(page.getByTestId('screen-artist').locator('.topbar-title')).toHaveText(artist);
});

test('at 320 px, [Clear all] stays on one line beside Recent searches', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await start(page);
  for (const q of ['neon', 'drive']) {
    await openSearch(page);
    await page.getByTestId('search-input').fill(q);
    await page.getByTestId('search-input').press('Enter');
    await page.getByTestId('search-close').click();
  }
  await openSearch(page);
  await page.getByTestId('search-input').fill('');
  const clear = page.getByTestId('recent-clear');
  await expect(clear).toBeVisible();
  expect(await lineCount(clear)).toBe(1);
});

test.describe('Global finds nothing', () => {
  test.use({ musicOptions: { emptySearch: true } });
  test('it offers the Jukebox back when the Jukebox has matches, as the Jukebox offers Global; not when it has none', async ({ page }) => {
    await start(page);
    const title = (await page.getByTestId('track-title').first().innerText()).trim();
    await openSearch(page);
    await page.getByTestId('search-input').fill(title);
    await page.getByTestId('mode-global').click();
    await expect(page.getByTestId('global-empty')).toBeVisible();
    const back = page.getByTestId('jukebox-bridge');
    await expect(back).toHaveText(`Search the Jukebox for “${title}” →`);
    await back.click();
    await expect(page.getByTestId('mode-jukebox')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('search-results').getByTestId('track-title').first()).toBeVisible();
    // Nothing on the Jukebox either: no way back to another empty list.
    await page.getByTestId('search-input').fill('qzxv nebulon');
    await page.getByTestId('search-bridge').click();
    await expect(page.getByTestId('global-empty')).toBeVisible();
    await expect(page.getByTestId('jukebox-bridge')).toHaveCount(0);
  });
});
