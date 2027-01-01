import { expect, test } from '../fixtures';
import type { Locator, Page } from '@playwright/test';
import {
  expectStable,
  hold,
  musicCalls,
  openSearch,
  playerCalls,
  queueState,
  scrollTo,
  scrollTopOf,
  setOffline,
  start,
  touchDrag,
  pastOpenGuard,
} from '../helpers';

/** The Artists tab and artist pages: Jukebox tracks, the artist's own page, fallbacks, Here search. */

const BOT_TEXT = "Global isn't available on this network right now. Try again later.";
const y = async (l: Locator) => (await l.boundingBox())!.y;

async function openFirstArtist(page: Page): Promise<string> {
  await page.goto('/');
  await page.getByTestId('tab-artists').click();
  // All of the Jukebox: until then an artist has only their newest tracks.
  await expect(page.getByTestId('screen-artists').locator('.topbar-sub')).toContainText('artists on the Jukebox');
  const grid = page.getByTestId('artist-grid');
  const artist = (await grid.getByTestId('artist-tile').first().getAttribute('data-artist'))!;
  await grid.locator(`[data-testid="artist-tile"][data-artist="${artist.replace(/"/g, '\\"')}"]`).click();
  await expect(page.getByTestId('screen-artist')).toBeVisible();
  return artist;
}

test('the Artists tab lists artists; a heart adds Favorite artists, which survive a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-artists').click();
  await expect(page.getByTestId('screen-artists').locator('.topbar-sub')).toContainText(/\d{3} artists on the Jukebox/);
  const grid = page.getByTestId('artist-grid');
  await expect.poll(() => grid.getByTestId('artist-tile').count()).toBeGreaterThan(300);
  await expect(page.getByTestId('fav-artists')).toHaveCount(0);
  // "and" / "&" never split a name.
  const names = await grid.getByTestId('artist-tile').evaluateAll((els) => els.map((e) => e.getAttribute('data-artist')!));
  expect(names.some((n) => / & /.test(n))).toBe(true);
  expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);

  const artist = (await grid.getByTestId('artist-cell').nth(1).getAttribute('data-artist'))!;
  // By name: the tile moves when starred.
  const inGrid = grid.locator(`[data-testid="artist-cell"][data-artist="${artist}"]`);
  await inGrid.getByTestId('artist-fav').click();
  await expect(page.getByTestId('toast').last()).toHaveText(`Added ${artist} to Favourites`);
  // It moves up into ★ Favourites at once (no copy left in the grid), and stays after a restart.
  const favs = page.getByTestId('fav-artists');
  await expect(favs.getByTestId('artist-tile')).toHaveText([artist]);
  await expect(favs.getByTestId('artist-fav')).toHaveAttribute('aria-pressed', 'true');
  await expect(inGrid).toHaveCount(0);
  await page.reload();
  await page.getByTestId('tab-artists').click();
  await expect(favs.getByTestId('artist-tile')).toHaveText([artist]);
  await expect(inGrid).toHaveCount(0);
  await favs.getByTestId('artist-fav').click();
  await expect(favs).toHaveCount(0);
  await expect(page.getByTestId('toast').last()).toContainText(`Removed ${artist} from Favourites`);
  // Back in its place in the grid.
  await expect(inGrid.getByTestId('artist-fav')).toHaveAttribute('aria-pressed', 'false');
  await expect(grid.getByTestId('artist-cell').nth(1)).toHaveAttribute('data-artist', artist);
});

test('artist page: Jukebox, Top tracks, Albums, Live albums, EPs, Singles in order; Show all opens the grid', async ({ page }) => {
  const artist = await openFirstArtist(page);
  const sections = ['artist-jukebox', 'artist-top', 'artist-albums', 'artist-live', 'artist-eps', 'artist-singles'].map((id) => page.getByTestId(id));
  for (const s of sections.slice(1)) await expect(s).toBeVisible();
  for (let i = 1; i < sections.length; i++) expect(await y(sections[i - 1])).toBeLessThan(await y(sections[i]));
  await expect(page.locator('#app .section-title')).toHaveText(['Shared on the Jukebox', 'Top tracks', 'Albums', 'Live albums', 'EPs', 'Singles']);
  await expect(page.getByTestId('artist-more')).toHaveCount(0);
  await expect(page.getByTestId('screen-artist')).not.toContainText(/youtube/i);

  const top = page.getByTestId('artist-top');
  await expect(top.getByTestId('track-row')).toHaveCount(5);
  for (const a of await top.locator('.row-artist').allTextContents()) expect(a).toBe(artist);
  await top.getByTestId('top-load-more').click();
  await expect(top.getByTestId('track-row')).toHaveCount(12);
  await expect(top.getByTestId('top-load-more')).toHaveCount(0);
  await page.getByTestId('artist-top-play').click();
  await expect(page.getByTestId('mini-title')).toHaveText((await top.getByTestId('track-title').first().textContent())!.trim());

  const albums = page.getByTestId('artist-albums');
  await expect(albums.getByTestId('release-title')).toHaveText(['A Night in Neon', 'Analog Dreams', 'Alive', 'Blue Room Sessions']);
  await expect(albums.getByTestId('release-year').first()).toHaveText('2023');
  await expect(page.getByTestId('artist-live').getByTestId('release-title')).toHaveText(['Wembley Nights', 'Live at the Roxy']);
  await expect(page.getByTestId('artist-eps').getByTestId('release-title')).toHaveText(['Night Shift EP', 'Paper Moons EP']);
  await expect(page.getByTestId('artist-singles').getByTestId('release-title')).toContainText(['Static Hearts', 'Golden Hour', 'Live Forever']);
  const cover = (await albums.locator('.art').first().boundingBox())!;
  expect(Math.abs(cover.width - cover.height)).toBeLessThanOrEqual(1);
  expect((await albums.getByTestId('release-card').first().boundingBox())!.height).toBeGreaterThanOrEqual(44);

  const year = (await page.getByTestId('artist-live').getByTestId('release-card').nth(1).getByTestId('release-year').textContent())!.trim();
  await page.getByTestId('artist-live').getByTestId('release-card').nth(1).click();
  const album = page.getByTestId('screen-album');
  await expect(album.getByTestId('track-row').first()).toBeVisible();
  await expect(album.locator('.topbar-sub, .album-info .dim.small').first()).toContainText('Live album');
  // The year its card showed stays on its page, as a local album's page shows its year.
  await expect(album.locator('.album-info .dim.small')).toHaveText(new RegExp(`^Live album · ${year} · \\d+\\+? tracks?$`));
  await page.getByTestId('album-back').click();

  const showAll = page.getByTestId('artist-albums').getByTestId('see-all');
  await expect(showAll).toHaveText('[Show all]');
  await expect(showAll).toHaveAccessibleName(`Show all albums by ${artist}`);
  await showAll.click();
  const grid = page.getByTestId('screen-releases');
  await expect(grid.locator('.topbar-title')).toHaveText('Albums');
  await expect(grid.getByTestId('release-title')).toHaveText([
    'A Night in Neon',
    'Analog Dreams',
    'Alive',
    'Blue Room Sessions',
    'Early Tapes',
    'Glass Garden',
  ]);
  const [a, b] = [await grid.getByTestId('release-card').nth(0).boundingBox(), await grid.getByTestId('release-card').nth(1).boundingBox()];
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(2);
  await grid.getByTestId('release-card').first().click();
  await expect(page.getByTestId('screen-album')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('screen-album')).toHaveCount(0);
  await expect(grid).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('screen-artist')).toBeVisible();

  await page.getByTestId('artist-singles').getByTestId('see-all').click();
  await expect(grid.getByTestId('release-card')).toHaveCount(7);
  await expect(grid.locator('[data-testid="release-card"]:not([data-kind="single"])')).toHaveCount(0);
  await page.getByTestId('releases-back').click();
  await page.getByTestId('artist-eps').getByTestId('see-all').click();
  await expect(grid.getByTestId('release-title')).toHaveText(['Night Shift EP', 'Paper Moons EP', 'Satellite EP']);
  const calls = (await musicCalls(page, 'artistReleases')).map((c) => c[1]);
  expect(calls).toEqual([expect.stringMatching(/^rel\|albums\|/), expect.stringMatching(/^rel\|singles\|/)]);
});

test.describe('empty shelves', () => {
  test.use({ musicOptions: { shelves: ['single'] } });
  test('are hidden', async ({ page }) => {
    await openFirstArtist(page);
    await expect(page.getByTestId('artist-singles')).toBeVisible();
    await expect(page.getByTestId('artist-top')).toBeVisible();
    for (const id of ['artist-albums', 'artist-live', 'artist-eps']) await expect(page.getByTestId(id)).toHaveCount(0);
  });
});

test.describe('an expired See all token', () => {
  test.use({ musicOptions: { evictToken: true } });
  test('offers Retry, which reloads the artist page', async ({ page }) => {
    await openFirstArtist(page);
    await page.getByTestId('artist-albums').getByTestId('see-all').click();
    const err = page.getByTestId('releases-error');
    await expect(err).toContainText("Couldn't load this list.");
    // The error state's layout: glyph, title, body, action, as ErrorState's and the offline state's.
    await expect(err.locator('.state-title')).toHaveText("Global isn't answering");
    await expect(err).not.toContainText(/youtube/i);
    await page.getByTestId('global-retry').click();
    await expect(page.getByTestId('screen-releases').getByTestId('release-card')).toHaveCount(6);
    expect(await musicCalls(page, 'artistPage')).toHaveLength(2);
  });

  test('offline after it failed, it says No carrier like every Global list, and loads once back', async ({ page, backend }) => {
    await openFirstArtist(page);
    await page.getByTestId('artist-albums').getByTestId('see-all').click();
    const screen = page.getByTestId('screen-releases');
    await expect(screen.getByTestId('releases-error')).toBeVisible();
    await setOffline(page, backend, true);
    await expect(screen.getByTestId('offline')).toBeVisible();
    await expect(screen.getByTestId('releases-error')).toHaveCount(0);
    await setOffline(page, backend, false);
    await expect(screen.getByTestId('release-card')).toHaveCount(6);
  });
});

test('an album page is a page, not a dialog, and says what failed in its own words', async ({ page, backend }) => {
  await openFirstArtist(page);
  const card = page.getByTestId('artist-albums').getByTestId('release-card').first();
  await expect(card).toBeVisible();
  // Offline: it says what it can't load, in its own words.
  await setOffline(page, backend, true);
  await card.click();
  const album = page.getByTestId('screen-album');
  await expect(album).toBeVisible();
  await expect(album).not.toHaveAttribute('role', 'dialog');
  await expect(album.getByTestId('offline')).toContainText('Connect to the internet to load this album.');
});

test.describe("an album that can't be read", () => {
  test.use({ musicOptions: { noAlbum: true } });
  test('says so, not that Global search is down', async ({ page }) => {
    await openFirstArtist(page);
    await page.getByTestId('artist-albums').getByTestId('release-card').first().click();
    await expect(page.getByTestId('screen-album').getByTestId('global-error')).toContainText("Couldn't load this album.");
  });
  test("held on its cover, its menu says it couldn't load it, and adds nothing", async ({ page }) => {
    await openFirstArtist(page);
    const card = page.getByTestId('artist-albums').getByTestId('release-card').first();
    const title = (await card.getByTestId('release-title').textContent())!.trim();
    await hold(card, page.getByTestId('list-menu'));
    await page.getByTestId('list-add-queue').click();
    await expect(page.getByTestId('toast').last()).toHaveText(`Couldn't load “${title}”`);
    await expect(page.getByTestId('mini-player')).toHaveCount(0);
  });
});

test.describe('without the artist page', () => {
  test.use({ musicOptions: { noArtistPage: true } });

  test('pull to refresh asks for the artist page again, not only the Jukebox', async ({ page }) => {
    await openFirstArtist(page);
    await expect(page.getByTestId('artist-more')).toBeVisible();
    const asked = async () => (await musicCalls(page, 'artistPage')).length;
    const before = await asked();
    await touchDrag(page, 200, 220, 620, 400);
    await expect.poll(asked).toBeGreaterThan(before);
  });

  test('the page falls back to the Jukebox, More by and Albums; an album opens and plays; Back keeps the scroll, a new open starts at the top', async ({
    page,
  }) => {
    const artist = await openFirstArtist(page);
    await expect(page.getByTestId('screen-artist').locator('.topbar-title')).toHaveText(artist);
    const jukebox = page.getByTestId('artist-jukebox');
    const more = page.getByTestId('artist-more');
    const albums = page.getByTestId('artist-albums');
    await expect(jukebox.getByTestId('track-row').first()).toBeVisible();
    await expect(jukebox.getByTestId('track-row').first()).toContainText('posted by @');
    await expect(more).toContainText(`More by ${artist}`);
    await expect(more.getByTestId('track-row').first()).toBeVisible();
    await expect(albums.getByTestId('album-card').first()).toBeVisible();
    expect(await y(jukebox)).toBeLessThan(await y(more));
    expect(await y(more)).toBeLessThan(await y(albums));
    await expect(more.locator('.by')).toHaveCount(0);
    for (const a of await more.locator('.row-artist').allTextContents()) expect(a.toLowerCase()).toContain(artist.toLowerCase());
    const before = await more.getByTestId('track-row').count();
    await more.getByTestId('load-more').click();
    await expect.poll(() => more.getByTestId('track-row').count()).toBeGreaterThan(before);

    const firstMore = (await more.getByTestId('track-title').first().textContent())!.trim();
    await page.getByTestId('artist-more-play').click();
    await expect(page.getByTestId('mini-title')).toHaveText(firstMore);

    await albums.getByTestId('album-card').first().click();
    const album = page.getByTestId('screen-album');
    await expect(album.getByTestId('album-artist')).toHaveText(artist); // empty subtitle falls back to the artist
    await expect(album.getByTestId('track-row')).toHaveCount(8);
    const first = (await album.getByTestId('track-title').first().textContent())!.trim();
    await page.getByTestId('album-play').click();
    await expect(page.getByTestId('mini-title')).toHaveText(first);
    await page.getByTestId('album-back').click();
    await expect(album).toHaveCount(0);

    await scrollTo(page, 'screen-artist', 500);
    const ay = await scrollTopOf(page, 'screen-artist');
    expect(ay).toBeGreaterThan(400);
    await page.getByTestId('artist-back').click();
    await expect(page.getByTestId('artist-grid')).toBeVisible();
    // Opened again (a new open, not Back), it starts at the top.
    await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
    await expect(page.getByTestId('artist-more').getByTestId('track-row').first()).toBeVisible();
    await expectStable(() => scrollTopOf(page, 'screen-artist'), 500);
    expect(await scrollTopOf(page, 'screen-artist')).toBe(0);
  });

  test('"More by Queen" lists only Queen-channel items: no Ivy Queen, no Queen Butterfly', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('search-fab').click();
    await page.getByTestId('mode-global').click();
    await page.getByTestId('search-input').fill('Queen');
    await page.getByTestId('filter-artists').click();
    await expect(page.getByTestId('music-row').first()).toBeVisible();
    await page.getByTestId('music-open').first().click();
    await expect(page.getByTestId('screen-artist').locator('.topbar-title')).toHaveText('Queen');
    const more = page.getByTestId('artist-more');
    await expect(more.getByTestId('track-row').first()).toBeVisible();
    const artists = await more.locator('.row-artist').allTextContents();
    expect(artists.length).toBeGreaterThanOrEqual(10);
    for (const a of artists) {
      expect(a.split(', ')[0]).toBe('Queen');
      expect(a).not.toMatch(/Ivy Queen|Queen Butterfly/);
    }
    const titles = await more.getByTestId('track-title').allTextContents();
    expect(titles.some((t) => t.startsWith('Decoy'))).toBe(false);
    expect(titles.some((t) => t.startsWith('Unlinked Decoy'))).toBe(false);
    expect(titles.some((t) => t.startsWith('Unlinked Original'))).toBe(true);
    await expect(page.getByTestId('artist-albums').getByTestId('album-card').first()).toBeVisible();
    await expect(page.getByTestId('artist-albums')).not.toContainText('Decoy Album');
    expect(await musicCalls(page, 'artist')).toHaveLength(0);
  });

  test('an artist from the Artists tab is resolved by exact name', async ({ page }) => {
    const artist = await openFirstArtist(page);
    const more = page.getByTestId('artist-more');
    await expect(more.getByTestId('track-row').first()).toBeVisible();
    expect(await musicCalls(page, 'artist')).toEqual([['artist', artist]]);
    for (const a of await more.locator('.row-artist').allTextContents()) expect(a.split(', ')[0].toLowerCase()).toBe(artist.toLowerCase());
    const titles = await more.getByTestId('track-title').allTextContents();
    expect(titles.filter((t) => /Decoy/.test(t))).toEqual([]);
    await more.getByTestId('load-more').click();
    await expect.poll(() => more.getByTestId('track-row').count()).toBeGreaterThan(titles.length);
  });
});

test.describe('without the artist page, and search failing', () => {
  test.use({ musicOptions: { noArtistPage: true, noSearch: true } });
  test("More by and Albums say they couldn't load, not that Global search is down", async ({ page }) => {
    await openFirstArtist(page);
    await expect(page.getByTestId('artist-more').getByTestId('global-error')).toContainText("Couldn't load more by this artist.");
    await expect(page.getByTestId('albums-error')).toContainText("Couldn't load albums by this artist.");
    await expect(page.getByTestId('screen-artist')).not.toContainText("isn't available on this network");
  });

  test('offline, they say what they need the connection for, not Global search', async ({ page, backend }) => {
    await openFirstArtist(page);
    await expect(page.getByTestId('albums-error')).toBeVisible();
    await setOffline(page, backend, true);
    await expect(page.getByTestId('artist-more')).toContainText('Connect to the internet to load more by this artist.');
    await expect(page.getByTestId('artist-albums')).toContainText('Connect to the internet to load albums by this artist.');
    await expect(page.getByTestId('screen-artist')).not.toContainText('search Global');
  });
});

test.describe('a bot check', () => {
  test.use({ musicOptions: { botCheck: true } });
  test('only affects the Global sections', async ({ page }) => {
    await openFirstArtist(page);
    await expect(page.getByTestId('artist-jukebox').getByTestId('track-row').first()).toBeVisible();
    await expect(page.getByTestId('artist-more').getByTestId('global-error')).toContainText(BOT_TEXT);
    await expect(page.getByTestId('albums-error')).toBeVisible();
  });
});

test.describe('Here on an artist page', () => {
  test.use({ musicOptions: { topSongPages: 3, holdSongPages: true } });
  test('finds a top song, then a song only in the full list once it has loaded', async ({ page }) => {
    const artist = await openFirstArtist(page);
    await expect(page.getByTestId('artist-top').getByTestId('track-row')).toHaveCount(5);
    expect(await musicCalls(page, 'more')).toEqual([]);
    await openSearch(page);
    await expect(page.getByTestId('mode-here')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', `Search in ${artist}`);

    await page.getByTestId('search-input').fill('neon rain');
    const results = page.getByTestId('here-results');
    const neon = results.getByTestId('track-row').filter({ has: page.getByTestId('track-title').getByText('Neon Rain', { exact: true }) });
    await expect(neon).toHaveCount(1);
    await expect(neon.locator('.row-artist')).toHaveText(artist);

    await page.getByTestId('search-input').fill('moonlit');
    await expect(page.getByTestId('here-loading')).toHaveText('Searching all tracks…');
    await page.evaluate(() => window.__cyberjukeReleaseSongPages());
    await expect(results.getByTestId('track-title')).toHaveText(['Moonlit Rarity'], { timeout: 15_000 });
    await expect(page.getByTestId('here-loading')).toHaveCount(0);
    expect((await musicCalls(page, 'more')).map((c) => c[1])).toEqual([`tok|top|${artist}|1`, `tok|top|${artist}|2`]);

    await page.getByTestId('search-input').fill('');
    const list = page.getByTestId('here-list');
    await expect(list.getByTestId('track-title').getByText('Moonlit Rarity', { exact: true })).toHaveCount(1);
    const titles = await list.getByTestId('track-title').allTextContents();
    expect(titles.filter((t) => t === 'Neon Rain')).toHaveLength(1);
    expect(titles).toContain('Rarity 1');
    expect(titles).toContain('Midnight Drive');

    await page.getByTestId('search-input').fill('analog');
    const rels = page.getByTestId('here-releases');
    await expect(rels.getByTestId('release-title')).toHaveText(['Analog Dreams']);
    await rels.getByTestId('here-release').click();
    await expect(page.getByTestId('screen-album')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('here-releases')).toBeVisible();

    // Cached with the page: closing and reopening Search reads nothing again.
    await page.getByTestId('search-close').click();
    const before = (await musicCalls(page)).length;
    await openSearch(page);
    await page.getByTestId('search-input').fill('moonlit');
    await expect(page.getByTestId('here-results').getByTestId('track-title')).toHaveText(['Moonlit Rarity']);
    await expect(page.getByTestId('here-loading')).toHaveCount(0);
    expect((await musicCalls(page)).length).toBe(before);
  });
});

test('Here on an artist page: the artist Jukebox tracks come first', async ({ page }) => {
  await openFirstArtist(page);
  const shared = page.getByTestId('artist-jukebox').getByTestId('track-title');
  await expect(shared.first()).toBeVisible();
  const jukeboxTitles = (await shared.allTextContents()).map((t) => t.trim());
  await expect(page.getByTestId('artist-top').getByTestId('track-row').first()).toBeVisible();
  await openSearch(page);
  const list = page.getByTestId('here-list');
  await expect(list.getByTestId('track-title').filter({ hasText: 'Deep Cut' }).first()).toBeAttached();
  const titles = (await list.getByTestId('track-title').allTextContents()).map((t) => t.trim());
  expect(titles.slice(0, jukeboxTitles.length)).toEqual(jukeboxTitles);
});

test('the Jukebox tracks of an artist play from the artist page', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-artists').click();
  await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
  const jukebox = page.getByTestId('artist-jukebox');
  const first = (await jukebox.getByTestId('track-title').first().textContent())!.trim();
  // Play sits where the tile was: a tap this soon would be the tile's double tap (M9).
  await pastOpenGuard(page);
  await page.getByTestId('artist-jukebox-play').click();
  await expect(page.getByTestId('mini-title')).toHaveText(first);
});

test('★ on an artist page: adds the artist to Favourites, and unstarring removes it', async ({ page }) => {
  const artist = await openFirstArtist(page);
  const star = page.getByTestId('artist-page-fav');
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('toast').last()).toContainText(artist);
  await page.getByTestId('artist-back').click();
  await page.getByTestId('tab-home').click();
  await page.getByTestId('tab-artists').click();
  await expect(page.getByTestId('fav-artists').getByTestId('artist-tile')).toHaveText([artist]);
  await page.getByTestId('fav-artists').getByTestId('artist-tile').click();
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('artist-back').click();
  await page.getByTestId('tab-home').click();
  await page.getByTestId('tab-artists').click();
  await expect(page.getByTestId('fav-artists')).toHaveCount(0);
});

test("an artist page shows the Jukebox's 5 newest first, and the rest a tap away: [Show N more], as the list grows in place", async ({ page }) => {
  await openFirstArtist(page);
  const jukebox = page.getByTestId('artist-jukebox');
  const n = Number((await jukebox.locator('.section-head .dim').textContent())!.split(' ')[0]);
  expect(n).toBeGreaterThan(5);
  await expect(jukebox.getByTestId('track-row')).toHaveCount(5);
  const all = jukebox.getByTestId('artist-jukebox-all');
  await expect(all).toHaveText(`[Show ${n - 5} more]`);
  await all.focus();
  await page.keyboard.press('Enter');
  await expect(jukebox.getByTestId('track-row')).toHaveCount(n);
  await expect(all).toHaveCount(0);
  // Focus moves on to the first track shown, not off the page.
  await expect(jukebox.getByTestId('track-play').nth(5)).toBeFocused();
});

test("a tile's ☆ sits in the middle of the tile, also when a long name wraps it onto more lines", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto('/');
  await page.getByTestId('tab-artists').click();
  const cells = page.getByTestId('artist-grid').getByTestId('artist-cell');
  await expect.poll(() => cells.count()).toBeGreaterThan(300);
  const off = await cells.evaluateAll((els) =>
    els.map((c) => {
      const t = c.querySelector('.genre-tile')!.getBoundingClientRect();
      const s = c.querySelector('.genre-fav')!.getBoundingClientRect();
      return { h: t.height, d: Math.abs(t.top + t.height / 2 - (s.top + s.height / 2)) };
    }),
  );
  // On a narrow phone some names take three lines (taller than a tile's 60px), and every star is centred.
  expect(off.some((o) => o.h > 64)).toBe(true);
  expect(Math.max(...off.map((o) => o.d))).toBeLessThanOrEqual(1);
});

test("an album's ⋯ adds all its tracks to the queue, in order, or to a playlist", async ({ page }) => {
  await start(page);
  // Something plays, so Add to queue queues rather than starts.
  await page.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await page.getByTestId('tab-artists').click();
  await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
  await page.getByTestId('artist-albums').getByTestId('release-card').first().click();
  const album = page.getByTestId('screen-album');
  await expect(album.getByTestId('track-row')).toHaveCount(8);
  const title = (await page.getByTestId('album-title').textContent())!.trim();
  const titles = (await album.getByTestId('track-title').allTextContents()).map((t) => t.trim());
  const more = page.getByTestId('album-more');
  await expect(more).toHaveAttribute('aria-label', `More options for ${title}`);
  await more.click();
  const menu = page.getByTestId('list-menu');
  await expect(menu).toContainText(`${title}8 tracks`);
  await expect(menu.locator('.sheet-item')).toHaveText([/Add to queue$/, /Add to playlist$/]);
  await menu.getByTestId('list-add-queue').click();
  await expect(page.getByTestId('toast')).toHaveText('Added 8 tracks to queue');
  const queued = () => queueState(page).then((q) => q.queued.map((t) => t.title));
  await expect.poll(queued).toEqual(titles);

  // No playlists yet: Add to playlist asks for a new one's name, and it holds the album.
  await more.click();
  await menu.getByTestId('list-add-playlist').click();
  await expect(page.getByTestId('name-sheet')).toContainText(`With ${title} · 8 tracks`);
  await page.getByTestId('name-input').fill('Album night');
  await page.getByTestId('name-ok').click();
  await expect(page.getByTestId('toast')).toContainText('Created Album night');
  await page.getByTestId('tab-library').click();
  await expect(page.getByTestId('lib-playlist').filter({ hasText: 'Album night' })).toContainText('8 tracks');
});

test('pull to refresh on a Global album asks for the album again, as on an artist page', async ({ page }) => {
  await openFirstArtist(page);
  await page.getByTestId('artist-albums').getByTestId('release-card').first().click();
  const album = page.getByTestId('screen-album');
  await expect(album.getByTestId('track-row')).toHaveCount(8);
  const asked = async () => (await musicCalls(page, 'playlist')).length;
  const before = await asked();
  await touchDrag(page, 200, 220, 620, 400);
  await expect.poll(asked).toBeGreaterThan(before);
  await expect(album.getByTestId('track-row')).toHaveCount(8);
});

test('a cover held before its tracks load names what it is (Single, EP); offline its menu says it needs the connection, and adds nothing', async ({
  page,
  backend,
}) => {
  await openFirstArtist(page);
  const menu = page.getByTestId('list-menu');
  await hold(page.getByTestId('artist-singles').getByTestId('release-card').first(), menu);
  await expect(menu.locator('.sheet-head .row-artist')).toHaveText('Single');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await hold(page.getByTestId('artist-albums').getByTestId('release-card').first(), menu);
  await expect(menu.locator('.sheet-head .row-artist')).toHaveText('Album');
  // (Held first: the test's touch session would undo the browser's offline emulation.)
  await setOffline(page, backend, true);
  await expect(menu.locator('.sheet-head .row-artist')).toHaveText('Connect to the internet to load this album.');
  await expect(menu.getByTestId('list-add-queue')).toBeDisabled();
  await expect(menu.getByTestId('list-add-playlist')).toBeDisabled();
});

test("holding an album's cover, or a Global album row, opens the album's ⋯ menu, its tracks loaded first; a tap still opens it", async ({ page }) => {
  await start(page);
  // Something plays, so Add to queue queues rather than starts.
  await page.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await page.getByTestId('tab-artists').click();
  await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
  const card = page.getByTestId('artist-albums').getByTestId('release-card').first();
  const title = (await card.getByTestId('release-title').textContent())!.trim();
  const menu = page.getByTestId('list-menu');
  await hold(card, menu);
  await expect(menu.locator('.sheet-head .row-title')).toHaveText(title);
  await expect(menu.locator('.sheet-item')).toHaveText([/Add to queue$/, /Add to playlist$/]);
  await expect(page.getByTestId('screen-album')).toHaveCount(0);
  await menu.getByTestId('list-add-queue').click();
  await expect(page.getByTestId('toast')).toHaveText('Added 8 tracks to queue');
  // A tap still opens the album.
  await card.click();
  await expect(page.getByTestId('screen-album').getByTestId('track-row')).toHaveCount(8);
  await page.getByTestId('album-back').click();

  // A Global album row in Search.
  await openSearch(page);
  await page.getByTestId('mode-global').click();
  await page.getByTestId('search-input').fill('nebulon');
  await page.getByTestId('filter-albums').click();
  const row = page.getByTestId('music-row').first();
  await expect(row).toBeVisible();
  const name = (await row.getByTestId('music-title').textContent())!.trim();
  await hold(row.getByTestId('music-open'), menu);
  await expect(menu.locator('.sheet-head .row-title')).toHaveText(name);
  await expect(page.getByTestId('screen-album')).toHaveCount(0);
  // An artist row has no such menu: holding it does nothing.
  await page.keyboard.press('Escape');
  await page.getByTestId('filter-artists').click();
  const artist = page.getByTestId('music-row').first().getByTestId('music-open');
  const b = (await artist.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
  await page.waitForTimeout(800);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(menu).toBeHidden();
});

test.describe('an album that has more pages than are loaded', () => {
  test.use({ musicOptions: { albumPages: 3 } });
  test('Here on it searches all of it, loading the rest first, as on an artist page', async ({ page }) => {
    await start(page);
    await page.getByTestId('tab-artists').click();
    await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
    await page.getByTestId('artist-albums').getByTestId('release-card').first().click();
    await expect(page.getByTestId('screen-album').getByTestId('track-row')).toHaveCount(8);
    await openSearch(page);
    await expect(page.getByTestId('mode-here')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('search-input').fill('bonus 16');
    await expect(page.getByTestId('here-results').getByTestId('track-title')).toHaveText(['Bonus 16'], { timeout: 15_000 });
  });

  test('⋯ → Add to queue loads the rest first and queues all of it, in order', async ({ page }) => {
    await start(page);
    await page.getByTestId('track-play').first().click();
    await expect(page.getByTestId('mini-player')).toBeVisible();
    await page.getByTestId('tab-artists').click();
    await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
    await page.getByTestId('artist-albums').getByTestId('release-card').first().click();
    const album = page.getByTestId('screen-album');
    // One page shown, two more to come.
    await expect(album.getByTestId('track-row')).toHaveCount(8);
    await page.getByTestId('album-more').click();
    await page.getByTestId('list-add-queue').click();
    await expect(page.getByTestId('toast')).toHaveText('Added 24 tracks to queue');
    const queued = () => queueState(page).then((q) => q.queued.map((t) => t.title));
    await expect.poll(async () => (await queued()).length).toBe(24);
    expect((await queued()).slice(8)).toEqual(Array.from({ length: 16 }, (_, i) => `Bonus ${i + 1}`));
  });

  test('Play and Shuffle load the rest first and play all of it', async ({ page }) => {
    await start(page);
    await page.getByTestId('tab-artists').click();
    await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
    await page.getByTestId('artist-albums').getByTestId('release-card').first().click();
    const album = page.getByTestId('screen-album');
    await expect(album.getByTestId('track-row')).toHaveCount(8);
    const whole = async () => {
      const q = await queueState(page);
      return [q.current, ...q.list].filter(Boolean).length;
    };
    await page.getByTestId('album-play').click();
    await expect.poll(whole).toBe(24);
    expect((await queueState(page)).list.at(-1)?.title).toBe('Bonus 16');
    await page.getByTestId('album-shuffle').click();
    await expect.poll(whole).toBe(24);
  });

  test.describe('while the rest loads', () => {
    test.use({ musicOptions: { albumPages: 3, holdSongPages: true } });
    test("Add to playlist that loaded late waits for the name being typed: it doesn't take its place", async ({ page }) => {
      await start(page);
      await page.getByTestId('tab-artists').click();
      await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
      await page.getByTestId('artist-albums').getByTestId('release-card').first().click();
      await expect(page.getByTestId('screen-album').getByTestId('track-row')).toHaveCount(8);
      await page.getByTestId('album-more').click();
      await page.getByTestId('list-add-playlist').click();
      await page.getByTestId('tab-library').click();
      await page.getByTestId('lib-make-playlist').click();
      await page.getByTestId('name-input').fill('Road trip');
      await page.evaluate(() => window.__cyberjukeReleaseSongPages!());
      await page.waitForTimeout(500);
      await expect(page.getByTestId('name-input')).toHaveValue('Road trip');
      await expect(page.getByTestId('name-sheet')).not.toContainText('With ');
      await page.getByTestId('name-ok').click();
      // Then it asks, with the new playlist to choose.
      await expect(page.getByTestId('add-to-playlist').getByTestId('pl-pick')).toContainText('Road trip');
    });

    test('Play waits, once, and a song started meanwhile keeps playing', async ({ page }) => {
      await start(page);
      await page.getByTestId('tab-artists').click();
      await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
      await page.getByTestId('artist-albums').getByTestId('release-card').first().click();
      const album = page.getByTestId('screen-album');
      await expect(album.getByTestId('track-row')).toHaveCount(8);
      await page.getByTestId('album-play').click();
      // Loading: a second tap can't start it twice.
      await expect(page.getByTestId('album-play')).toBeDisabled();
      await expect(page.getByTestId('album-shuffle')).toBeDisabled();
      // Something else starts meanwhile: a Home song.
      await page.getByTestId('tab-home').click();
      const feed = page.getByTestId('screen-home');
      const home = (await feed.getByTestId('track-title').first().textContent())!.trim();
      await pastOpenGuard(page);
      await feed.getByTestId('track-play').first().click();
      await expect(page.getByTestId('mini-title')).toHaveText(home);
      const starts = (await playerCalls(page, 'setQueue')).length;
      await page.evaluate(() => window.__cyberjukeReleaseSongPages!());
      await expect(page.getByTestId('toast')).toHaveCount(0);
      // The album loaded, but the Home song stays.
      await page.waitForTimeout(500);
      expect((await playerCalls(page, 'setQueue')).length).toBe(starts);
      await expect(page.getByTestId('mini-title')).toHaveText(home);
    });
  });
});

test.describe('a See all that comes back empty', () => {
  test.use({ musicOptions: { emptyReleases: true } });
  test('says so and offers Retry, which reloads the artist page', async ({ page }) => {
    await openFirstArtist(page);
    await page.getByTestId('artist-albums').getByTestId('see-all').click();
    const screen = page.getByTestId('screen-releases');
    await expect(screen.getByTestId('empty')).toContainText('No albums found');
    // Not "Try again later" with nothing to try: Retry, as a list that failed has.
    await expect(screen.getByTestId('empty')).not.toContainText('Try again later');
    await screen.getByTestId('releases-retry').click();
    await expect(screen.getByTestId('release-card')).toHaveCount(6);
  });
});

test("a pull on an artist page asks for the artist's own page again, and says when that fails", async ({ page }) => {
  await openFirstArtist(page);
  const top = page.getByTestId('artist-top').getByTestId('track-row');
  await expect(top.first()).toBeVisible();
  const asked = async () => (await musicCalls(page, 'artistPage')).length;
  const before = await asked();
  await touchDrag(page, 200, 320, 720, 400);
  await expect.poll(asked).toBe(before + 1);
  // Sprung back into place too: until then a new pull isn't taken.
  await expect(page.getByTestId('screen-artist').getByTestId('ptr')).not.toHaveClass(/busy/);
  await expect(page.getByTestId('toast')).toHaveCount(0);
  await page.evaluate(
    () => ((window as unknown as { __cyberjukeMusicStubOptions: { noArtistPage?: boolean } }).__cyberjukeMusicStubOptions.noArtistPage = true),
  );
  await touchDrag(page, 200, 320, 720, 400);
  await expect(page.getByTestId('toast')).toContainText("Couldn't refresh");
  await expect(top.first()).toBeVisible();
});

test('a See all page\'s back arrow is "Back", as every page\'s', async ({ page }) => {
  await openFirstArtist(page);
  await page.getByTestId('artist-albums').getByTestId('see-all').click();
  await expect(page.getByTestId('releases-back')).toHaveAttribute('aria-label', 'Back');
});

test('at 360 px a section heading wraps rather than being cut, and its count stays on one line', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await openFirstArtist(page);
  const heads = page.getByTestId('screen-artist').locator('.section-head');
  const shared = heads.filter({ hasText: 'Shared on the Jukebox' });
  await expect(shared.locator('.dim.small')).toHaveText(/^\d+ tracks?$/);
  await expect(heads.filter({ hasText: 'Albums' })).toBeVisible();
  const cut = await heads.evaluateAll((els) =>
    els.flatMap((el) => {
      const t = el.querySelector('.section-title') as HTMLElement;
      const c = el.querySelector(':scope > .dim.small');
      const r = document.createRange();
      if (c) r.selectNodeContents(c);
      const lines = c ? new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size : 1;
      return [...(t.scrollWidth > t.clientWidth + 1 ? [`cut: ${t.textContent}`] : []), ...(lines > 1 ? [`count wraps: ${c!.textContent}`] : [])];
    }),
  );
  expect(cut).toEqual([]);
});

test('"More by <artist>" in a track\'s ⋯ lands focus on the artist page\'s title, as any page that opens', async ({ page }) => {
  await start(page);
  const row = page.getByTestId('screen-home').getByTestId('track-row').first();
  await row.getByTestId('track-more').focus();
  await page.keyboard.press('Enter');
  // The menu has taken focus (its first item) before we move on to More by.
  await expect(page.getByTestId('menu-start-radio')).toBeFocused();
  const more = page.getByTestId('menu-more-by').first();
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('screen-artist').locator('h1.topbar-title')).toBeFocused();
  // Back: the ⋯ the menu was opened from.
  await page.keyboard.press('Escape');
  await expect(row.getByTestId('track-more')).toBeFocused();
});
