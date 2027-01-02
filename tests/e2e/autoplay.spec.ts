import type { Locator, Page } from '@playwright/test';
import { expect, test, POSTS_URL, postsQuery } from '../fixtures';
import {
  lineCount,
  box,
  dragHandle,
  expectStable,
  fakeYt,
  HELD_MS,
  musicCalls,
  nextRows,
  nudge,
  openLibrary,
  openNowPlaying,
  openSearch,
  openSettings,
  playAndOpen,
  queueState,
  type QueueState,
  type QueueTrack,
  seedStorage,
  setOffline,
  SETTINGS_KEY,
  start,
  toListEnd,
  touchDrag,
  isCatalogQuery,
  pastOpenGuard,
  openGenres,
} from '../helpers';
import { genreFamilies } from '../../src/data/similar';
import { artistKey, splitArtists } from '../../src/data/artists';
import { words } from '../../src/data/text';

/** Endless radios from feeds (S2, A2), lists that continue into Autoplay (A1, A3), Global radios, and the queue rules. */

/** Wait until autoplay has added tracks, and return the queue. */
async function withAutoplay(page: Page, min = 20): Promise<QueueState> {
  await expect.poll(async () => (await queueState(page)).autoplay.length, { message: 'autoplay tracks ahead' }).toBeGreaterThanOrEqual(min);
  return queueState(page);
}

/** Wait until a radio has loaded its next songs, list songs of its own (S2, A2), and return the queue. */
async function withMore(page: Page, min = 20): Promise<QueueState> {
  await expect.poll(async () => (await queueState(page)).list.length, { message: "the radio's songs ahead" }).toBeGreaterThanOrEqual(min);
  return queueState(page);
}

/** From Home: plays a genre's songs (a list) and waits for its suggestions, which load from its first song (A1). */
async function playGenre(page: Page, min = 20): Promise<QueueState> {
  await openGenres(page);
  await page.getByTestId('genre-tile').nth(5).click();
  await expect(visible(page, 'track-row').nth(3)).toBeVisible();
  await visible(page, 'genre-play-all').click();
  return withAutoplay(page, min);
}

const visible = (page: Page, testid: string) => page.locator(`[data-testid="${testid}"]:visible`);

/** Like the engine: an artist in common, or a genre word or family in common. */
function alike(a: QueueTrack, b: QueueTrack): boolean {
  const ka = splitArtists(a.artist).map(artistKey);
  if (splitArtists(b.artist).some((x) => ka.includes(artistKey(x)))) return true;
  const wa = new Set(words(a.genre));
  if (words(b.genre).some((w) => w.length > 1 && wa.has(w))) return true;
  const fa = genreFamilies(a.genre);
  return [...genreFamilies(b.genre)].some((f) => fa.has(f));
}

/** ⋯ → Add to queue on visible row i. */
async function queueRow(page: Page, i: number) {
  await visible(page, 'track-more').nth(i).click();
  await expect(page.getByTestId('track-menu')).toBeVisible();
  await page.getByTestId('menu-add-queue').click();
  await expect(page.getByTestId('track-menu')).toBeHidden();
  await expect(page.locator('.sheet-wrap.open')).toHaveCount(0);
}

/** Plays the Global album "Night Owl" (8 songs) and opens Now Playing; returns its titles. */
async function playAlbum(page: Page): Promise<string[]> {
  await page.goto('/');
  await openSearch(page);
  await page.getByTestId('search-input').fill('Night Owl');
  await page.getByTestId('mode-global').click();
  await page.getByTestId('filter-albums').click();
  await page.getByTestId('music-open').first().click();
  const album = page.getByTestId('screen-album');
  await expect(album.getByTestId('track-row')).toHaveCount(8);
  const titles = (await album.getByTestId('track-title').allTextContents()).map((s) => s.trim());
  await album.getByTestId('album-play').click();
  await openNowPlaying(page);
  return titles;
}

test('Start radio in a song\'s ⋯ plays that song as its radio: similar songs follow under "Similar tracks"', async ({ page }) => {
  await start(page);
  // A genre's page plays as a list: Start radio is what makes a radio of one of its songs.
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-grid').locator('[data-testid="genre-tile"][data-genre="pop"]').click();
  const screen = page.getByTestId('screen-genre');
  await expect(screen.getByTestId('track-row').nth(2)).toBeVisible();
  const title = (await screen.getByTestId('track-title').nth(2).textContent())!.trim();
  await screen.getByTestId('track-more').nth(2).click();
  const item = page.getByTestId('track-menu').locator('.sheet-item').first();
  await expect(item).toHaveAttribute('data-testid', 'menu-start-radio');
  await expect(item).toHaveText('Start radio');
  await item.click();
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  const q = await withMore(page);
  expect(q.context).toEqual({ label: `${title} radio`, mode: 'song' });
  expect(q.seed?.title).toBe(title);
  await openNowPlaying(page);
  await expect(page.getByTestId('upnext-list-label').locator('.upnext-title')).toHaveText('Similar tracks');
});

test("With Autoplay off, a song's ⋯ has no Start radio (it would play one song and stop)", async ({ page }) => {
  await start(page);
  await openSettings(page);
  await page.getByTestId('autoplay-toggle').click();
  await expect(page.getByTestId('autoplay-toggle')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('tab-home').click();
  await visible(page, 'track-more').nth(2).click();
  const menu = page.getByTestId('track-menu');
  await expect(menu.getByTestId('menu-add-queue')).toBeVisible();
  await expect(menu.getByTestId('menu-start-radio')).toHaveCount(0);
});

test('a Home row starts a radio: Up next is similar Jukebox tracks, the radio\'s own songs under "Similar tracks", with no Autoplay row (S2)', async ({
  page,
}) => {
  await start(page);
  // The most used genre, so the catalog has plenty alike (a rare genre widens sooner).
  const chip = page.getByTestId('genre-chip').first();
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(visible(page, 'track-row').first()).toBeVisible();
  const title = (await visible(page, 'track-title').nth(2).textContent())!.trim();
  await visible(page, 'track-play').nth(2).click();
  await expect(page.getByTestId('mini-title')).toHaveText(title);

  const q = await withMore(page);
  expect(q.context?.mode).toBe('song');
  expect(q.autoplay).toEqual([]);
  expect(q.seed?.title).toBe(title);
  const seed = q.seed!;
  expect(q.list.length).toBeLessThanOrEqual(25);
  expect(q.list.every((t) => t.source === 'jukebox' && t.id !== seed.id)).toBe(true);
  expect(new Set(q.list.map((t) => t.id)).size).toBe(q.list.length);
  // Mostly the same genre (family) or artist; the variety rules hold.
  const close = q.list.filter((t) => alike(seed, t)).length;
  expect(close, `${close} of ${q.list.length} alike`).toBeGreaterThanOrEqual(Math.ceil(q.list.length * 0.6));
  const artists = [seed, ...q.list].map((t) => artistKey(t.artist));
  for (let i = 1; i < artists.length; i++) expect(artists[i], `pick ${i}`).not.toBe(artists[i - 1]);

  await openNowPlaying(page);
  // A song's radio: its songs are similar ones, not more of the feed it was tapped in.
  await expect(page.getByTestId('upnext-list-label').locator('.upnext-title')).toHaveText('Similar tracks');
  await expect(page.getByTestId('upnext-autoplay-label')).toHaveCount(0);
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"]').first().locator('.row-title')).toHaveText(q.list[0].title);
});

test('Up next: autoplay rows reorder like the others (not with shuffle), and Remove offers Undo', async ({ page }) => {
  await start(page);
  const q = await playGenre(page);
  await openNowPlaying(page);
  await toListEnd(page);
  // The artwork of a suggestion slightly dimmed; the text keeps its theme's contrast.
  const sug = page.locator('[data-testid="upnext-row"][data-section="autoplay"]').first();
  const opacity = (sel: string) => sug.locator(sel).evaluate((el) => Number(getComputedStyle(el).opacity));
  expect(await opacity('.row-art')).toBeLessThan(1);
  expect(await opacity('.row-main')).toBe(1);
  const row = page.locator('[data-testid="upnext-row"][data-section="autoplay"]').nth(1);
  const autoRows = page.locator('[data-testid="upnext-row"][data-section="autoplay"]');
  // Within the section: ↑ on the first moves nothing.
  const first = (await autoRows.nth(0).getAttribute('data-track-id'))!;
  const second = (await autoRows.nth(1).getAttribute('data-track-id'))!;
  await nudge(autoRows.first(), 'ArrowUp');
  await expect(autoRows.nth(0)).toHaveAttribute('data-track-id', first);
  await nudge(autoRows.first(), 'ArrowDown');
  await expect(autoRows.nth(0)).toHaveAttribute('data-track-id', second);
  await expect(autoRows.nth(1)).toHaveAttribute('data-track-id', first);
  // Still autoplay picks after the move.
  expect((await queueState(page)).autoplay.slice(0, 2).map((t) => t.id)).toEqual([second, first]);
  await pastOpenGuard(page);
  const rb = await row.getByTestId('upnext-remove').boundingBox();
  expect(rb!.width).toBeCloseTo(44, 1);
  expect(rb!.height).toBeCloseTo(48, 1);

  const rows = page.locator('[data-testid="upnext-row"][data-section="autoplay"]');
  const before = await rows.count();
  // By id: two picks can share a title (read off the row: the move above reordered them).
  const gone = (await row.getAttribute('data-track-id'))!;
  void q;
  // Two taps in a row: the second lands on the next row, which moved under the finger,
  // and is ignored (300 ms). It goes in as soon as the list has re-rendered (microtasks,
  // no timer), so a slow runner can't stretch the gap past the guard.
  const gap = await row.getByTestId('upnext-remove').evaluate(async (el) => {
    const removes = () => document.querySelectorAll<HTMLElement>('[data-section="autoplay"] [data-testid="upnext-remove"]');
    const n = removes().length;
    const t0 = performance.now();
    (el as HTMLElement).click();
    for (let i = 0; i < 1000 && removes().length === n; i++) await Promise.resolve();
    removes()[1].click();
    return performance.now() - t0;
  });
  expect(gap).toBeLessThan(300);
  await expect(rows).toHaveCount(before - 1);
  await expectStable(() => rows.count(), 400);
  await expect(page.getByTestId('toast').filter({ hasText: 'Removed from Up next' })).toHaveCount(1);
  await expect(page.locator(`[data-testid="upnext-row"][data-track-id="${gone}"]`)).toHaveCount(0);
  const t = page.getByTestId('toast').filter({ hasText: 'Removed from Up next' });
  await expect(t).toBeVisible();
  await t.getByTestId('toast-action').click();
  // Back where it was: second in autoplay.
  await expect(rows.nth(1)).toHaveAttribute('data-track-id', gone);
});

test('an album shows its suggestions under Autoplay from its first song, and plays into them at its end (A1)', async ({ page }) => {
  await page.goto('/');
  await openSearch(page);
  await page.getByTestId('search-input').fill('Night Owl');
  await page.getByTestId('mode-global').click();
  await page.getByTestId('filter-albums').click();
  await page.getByTestId('music-open').first().click();
  const album = page.getByTestId('screen-album');
  await expect(album.getByTestId('track-row')).toHaveCount(8);
  const titles = (await album.getByTestId('track-title').allTextContents()).map((s) => s.trim());
  await album.getByTestId('album-play').click();
  await expect(page.getByTestId('mini-title')).toHaveText(titles[0]);

  // The album, then at once its suggestions: Global leads to Global, the first song's radio.
  const q = await withAutoplay(page, 5);
  expect(q.context?.mode).toBe('list');
  expect(q.list.map((t) => t.title)).toEqual(titles.slice(1));
  expect(q.autoplay.every((t) => t.source === 'ytmusic' && /^Radio \d+$/.test(t.title))).toBe(true);
  expect(await musicCalls(page, 'radio')).toHaveLength(1);

  await openNowPlaying(page);
  // Just "Autoplay" (U3), as Now Playing says while one plays.
  await expect(page.getByTestId('upnext-autoplay-label').locator('.upnext-title')).toHaveText('Autoplay');
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]').first().locator('.row-title')).toHaveText(q.autoplay[0].title);
  await expect(page.getByTestId('upnext-list-label').locator('.upnext-title')).toContainText('Next from ');
  // List rows can be reordered: Remove, then the handle at the row's edge, 44x48 and side by side, so the title gets the room.
  const listRow = page.locator('[data-testid="upnext-row"][data-section="list"]').nth(1);
  const [grip, remove] = await Promise.all(['upnext-drag', 'upnext-remove'].map((id) => listRow.getByTestId(id).boundingBox()));
  for (const b of [grip, remove]) {
    expect(b!.width).toBeCloseTo(44, 1);
    expect(b!.height).toBeCloseTo(48, 1);
  }
  expect(Math.round(grip!.x - (remove!.x + remove!.width))).toBe(0);
  // Jump to the album's last track; Next then plays the first autoplay track.
  const lastRow = page.locator('[data-testid="upnext-row"][data-section="list"]').last();
  await expect(lastRow.locator('.row-title')).toHaveText(titles[7]);
  await toListEnd(page);
  await expect(page.getByTestId('np-title')).toHaveText(titles[7]);
  await expect(nextRows(page, 'list')).toHaveCount(0);
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(q.autoplay[0].title);
});

// U3: Now Playing says "Playing from <list>", with no "3 of 8": inserts make a count meaningless.
test('Now Playing says Playing from the album, with no count', async ({ page }) => {
  await playAlbum(page);
  const from = page.getByTestId('np-from');
  await expect(from).toHaveText(/^Playing from \S/);
  await expect(from).not.toHaveText(/\d+ of \d+/);
  await page.getByTestId('np-next').click();
  await expect(from).toHaveText(/^Playing from \S/);
  await expect(from).not.toHaveText(/\d+ of \d+/);
});

test('Add to queue with nothing playing starts a list with no label (Q3): its suggestion says "Autoplay" (U3)', async ({ page }) => {
  await start(page);
  await visible(page, 'track-more').first().click();
  await page.getByTestId('menu-add-queue').click();
  const q = await withAutoplay(page, 5);
  await openNowPlaying(page);
  const from = page.getByTestId('np-from');
  await expect(from).toHaveText('');
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(q.autoplay[0].title);
  await expect(from).toHaveText('Autoplay');
});

test('a tapped suggestion plays where it is, then Previous goes back to the last album song, Now Playing keeps saying "Playing from", and Undo puts each song back', async ({
  page,
}) => {
  const titles = await playAlbum(page);
  // At the third song five are left: suggestions line up after the album.
  await page.getByTestId('np-next').click();
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
  const q = await withAutoplay(page, 5);
  await expect(page.getByTestId('np-from')).toHaveText(/^Playing from /);
  // A tap on the first suggestion plays it where it is (J1); Previous (twice: the first restarts it) goes back to the album's last song.
  await page.locator('[data-testid="upnext-row"][data-section="autoplay"] .row-main').first().click();
  await expect(page.getByTestId('np-title')).toHaveText(q.autoplay[0].title);
  await page.getByTestId('np-prev').click();
  await page.getByTestId('np-prev').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles.at(-1)!);
  // The suggestions are next, in their order, under their heading.
  const rows = nextRows(page);
  await expect(rows.first()).toHaveAttribute('data-track-id', q.autoplay[0].id);
  await expect(rows.first()).toHaveAttribute('data-section', 'autoplay');
  await expect(nextRows(page, 'list')).toHaveCount(0);
  await expect(page.getByTestId('np-from')).toHaveText(/^Playing from /);
  // ✕ then Undo, on two suggestions: each comes back as it was, where it was.
  const order = await rows.evaluateAll((els) => els.map((el) => `${el.getAttribute('data-track-id')}:${el.getAttribute('data-section')}`));
  for (const row of [rows.first(), rows.nth(1)]) {
    await pastOpenGuard(page);
    await row.getByTestId('upnext-remove').click();
    await expect(rows).toHaveCount(order.length - 1);
    await page.getByTestId('toast').filter({ hasText: 'Removed from Up next' }).getByTestId('toast-action').click();
    await expect
      .poll(() => rows.evaluateAll((els) => els.map((el) => `${el.getAttribute('data-track-id')}:${el.getAttribute('data-section')}`)))
      .toEqual(order);
  }
});

test("a Global result starts a Global radio: its pages are the radio's own songs, the next one near their end (S2, A2)", async ({ page }) => {
  await page.goto('/');
  await openSearch(page);
  await page.getByTestId('search-input').fill('Night Owl');
  await page.getByTestId('mode-global').click();
  const results = page.getByTestId('global-results');
  await expect(results.getByTestId('track-row').first()).toBeVisible();
  const title = (await results.getByTestId('track-title').first().textContent())!.trim();
  await results.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-title')).toHaveText(title);

  const q = await withMore(page);
  expect(q.context?.mode).toBe('song');
  expect(q.autoplay).toEqual([]);
  expect(q.seed?.source).toBe('ytmusic');
  expect(q.list.every((t) => t.source === 'ytmusic')).toBe(true);
  const seedYt = q.seed!.id.replace(/^ytm:/, '');
  const radios = async () => (await musicCalls(page, 'radio')).map((c) => c.slice(1));
  expect(await radios()).toEqual([[seedYt, null]]);

  // A tap on one of them plays it, the ones it jumped over played; near their end the radio's next page follows.
  await openNowPlaying(page);
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  await rows.nth(3).locator('.row-main').click();
  await expect(page.getByTestId('np-title')).toHaveText(q.list[3].title);
  await expect(page.getByTestId('upnext-autoplay-label')).toHaveCount(0);
  while ((await radios()).length < 2) {
    const t = (await page.getByTestId('np-title').textContent())!;
    await page.getByTestId('np-next').click();
    await expect(page.getByTestId('np-title')).not.toHaveText(t);
  }
  expect((await radios())[1][0]).toBe(seedYt);
});

test("a new list replaces the whole queue but the songs you queued, which stay next; then the radio's songs follow (S1, S2, D20)", async ({ page }) => {
  await start(page);
  const titles = (await visible(page, 'track-title').allTextContents()).map((t) => t.trim());
  await visible(page, 'track-play').first().click();
  await expect(page.getByTestId('mini-title')).toHaveText(titles[0]);
  await queueRow(page, 3);
  await queueRow(page, 4);
  // A new radio from another row.
  await visible(page, 'track-play').nth(6).click();
  await expect(page.getByTestId('mini-title')).toHaveText(titles[6]);

  // S1: starting anything replaces the whole queue, but the songs queued by you stay next, in
  // their order (D20); the new radio's songs, similar picks, follow them.
  const q = await withMore(page);
  expect(q.seed?.title).toBe(titles[6]);
  expect(q.queued.map((t) => t.title)).toEqual([titles[3], titles[4]]);
  expect(q.list.every((t) => t.source === 'jukebox')).toBe(true);

  await openNowPlaying(page);
  const rows = page.getByTestId('upnext-row');
  await expect(rows.nth(0)).toHaveAttribute('data-section', 'queued');
  await expect(rows.nth(1)).toHaveAttribute('data-section', 'queued');
  await expect(rows.nth(2)).toHaveAttribute('data-section', 'list');
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]')).toHaveCount(0);
});

test("Repeat all removes a list's suggestions and loads nothing (R2); Next moves on under Repeat all and one, and Undo works (R3, J2)", async ({ page }) => {
  await start(page);
  await playGenre(page);
  await openNowPlaying(page);
  const repeat = page.getByTestId('np-repeat');
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'all');
  // R2: every autoplay song but the playing one goes, and none comes while repeat is on.
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]')).toHaveCount(0);
  expect((await expectStable(() => queueState(page), 1500)).autoplay).toEqual([]);

  // Next moves on, and so it does under Repeat one (R3).
  const listRows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const ahead = (await listRows.locator('.row-title').allTextContents()).map((t) => t.trim());
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(ahead[0]);
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'one');
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(ahead[1]);

  // Undo of a removed song puts it back, repeat or not.
  const gone = (await listRows.first().getAttribute('data-track-id'))!;
  await listRows.first().getByTestId('upnext-remove').click();
  await expect(page.locator(`[data-testid="upnext-row"][data-track-id="${gone}"]`)).toHaveCount(0);
  await page.getByTestId('toast').filter({ hasText: 'Removed from Up next' }).getByTestId('toast-action').click();
  await expect(listRows.first()).toHaveAttribute('data-track-id', gone);
});

test('Repeat all on a list with a song you added: the added song stays, the suggestions go (R2)', async ({ page }) => {
  await start(page);
  const q = await playGenre(page);
  await queueRow(page, 0);
  await openNowPlaying(page);
  const listRows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  // QB1: the added song is queued by you, the list after it.
  await expect(queued).toHaveCount(1);
  await expect(listRows).toHaveCount(q.list.length);
  const repeat = page.getByTestId('np-repeat');
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'all');
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]')).toHaveCount(0);
  expect((await expectStable(() => queueState(page), 1500)).autoplay).toEqual([]);
  await expect(queued).toHaveCount(1);
  await expect(listRows).toHaveCount(q.list.length);
});

test("R1: on a Home song's radio, Repeat goes off → one → off; under Repeat one nothing loads (R3), also for the next radio (R4)", async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await openNowPlaying(page);
  const repeat = page.getByTestId('np-repeat');
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'one');
  await page.getByTestId('np-close').click();
  // R4: Repeat one carries over to the next radio, where nothing loads (R3).
  const title = (await visible(page, 'track-title').nth(3).textContent())!.trim();
  await visible(page, 'track-play').nth(3).click();
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  const one = await expectStable(() => queueState(page), 1500);
  expect(one.seed?.title).toBe(title);
  expect([...one.list, ...one.autoplay]).toEqual([]);
  await openNowPlaying(page);
  await expect(repeat).toHaveAttribute('data-mode', 'one');
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'off');
});

test('R1: starting a radio with Repeat all on turns it off, and the radio keeps going (A2)', async ({ page }) => {
  await start(page);
  await playGenre(page);
  await openNowPlaying(page);
  const repeat = page.getByTestId('np-repeat');
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'all');
  await page.getByTestId('np-close').click();
  await page.getByTestId('tab-home').click();
  await visible(page, 'track-play').nth(2).click();
  await expect.poll(async () => (await queueState(page)).context?.mode).toBe('song');
  await withMore(page);
  await openNowPlaying(page);
  await expect(repeat).toHaveAttribute('data-mode', 'off');
});

test('an album with Repeat all wraps to its first song, no suggestions after it (R2); repeat stays as set when another album starts (R4)', async ({ page }) => {
  await start(page);
  await playGenre(page);
  await openNowPlaying(page);
  const repeat = page.getByTestId('np-repeat');
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'all');
  await page.getByTestId('np-close').click();
  await openGenres(page);
  await page.getByTestId('genre-tile').nth(6).click();
  await visible(page, 'genre-play-all').click();
  await openNowPlaying(page);
  await expect(repeat).toHaveAttribute('data-mode', 'all');
  const first = (await page.getByTestId('np-title').textContent())!.trim();
  await toListEnd(page);
  await expect(nextRows(page, 'list')).toHaveCount(0);
  expect((await expectStable(() => queueState(page), 1500)).autoplay).toEqual([]);
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(first);
});

test("Repeat one at a list's end: Next is off, as on the notification; Repeat all goes round", async ({ page }) => {
  await start(page);
  await openSettings(page);
  await page.getByTestId('autoplay-toggle').click();
  await expect(page.getByTestId('autoplay-toggle')).toHaveAttribute('aria-checked', 'false');
  await openGenres(page);
  await page.getByTestId('genre-tile').nth(5).click();
  await visible(page, 'genre-play-all').click();
  await openNowPlaying(page);
  const first = (await page.getByTestId('np-title').textContent())!.trim();
  await toListEnd(page);
  await expect(nextRows(page)).toHaveCount(0);
  const repeat = page.getByTestId('np-repeat');
  const next = page.getByTestId('np-next');
  await expect(next).toBeDisabled();
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'all');
  await expect(next).toBeEnabled();
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'one');
  await expect(next).toBeDisabled();
  await repeat.click();
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'all');
  await next.click();
  await expect(page.getByTestId('np-title')).toHaveText(first);
});

test("NSFW turned off: the NSFW songs a Home song's radio lined up go, the rest stay (S2)", async ({ page }) => {
  await seedStorage(page, { [SETTINGS_KEY]: { theme: 'dark', showNsfw: true, quality: 'high' } });
  await start(page);
  // About 1 in 25 Jukebox songs is NSFW: tap Home's songs until a radio lines one up.
  let q: QueueState;
  for (let i = 0; ; i++) {
    expect(i, 'a radio with an NSFW song').toBeLessThan(15);
    const title = (await visible(page, 'track-title').nth(i).textContent())!.trim();
    await visible(page, 'track-play').nth(i).click();
    await expect.poll(async () => (await queueState(page)).seed?.title).toBe(title);
    q = await withMore(page);
    if (q.list.some((t) => t.nsfw)) break;
  }
  const current = q.current!.id;
  await openSettings(page);
  await page.getByTestId('nsfw-toggle').click();
  await expect(page.getByTestId('nsfw-toggle')).toHaveAttribute('aria-checked', 'false');
  await expect.poll(async () => (await queueState(page)).list.filter((t) => t.nsfw)).toEqual([]);
  const after = await queueState(page);
  expect(after.current?.id).toBe(current);
  expect(after.queue).toEqual(expect.arrayContaining(q.list.filter((t) => !t.nsfw).map((t) => t.id)));
});

test("songs removed from a radio's Up next don't come back in its later songs", async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page);
  await openNowPlaying(page);
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const gone: string[] = [];
  // Remove them as they come: the refills that follow bring none of them back.
  for (let i = 0; i < 30; i++) {
    gone.push((await rows.first().getAttribute('data-track-id'))!);
    // A click on the button itself: the "Removed" toast's Undo may lie over the row by now.
    await rows.first().getByTestId('upnext-remove').dispatchEvent('click');
    await expect(page.locator(`[data-testid="upnext-row"][data-track-id="${gone[i]}"]`)).toHaveCount(0);
    await expect(rows.first()).toBeVisible();
    // Past Up next's guard against a double tap removing two rows (REMOVE_GUARD_MS).
    await page.waitForTimeout(320);
  }
  const after = await queueState(page);
  expect(after.list.filter((t) => gone.includes(t.id))).toEqual([]);
});

test("With Autoplay off, a song tapped on Home or in Search plays alone and stops at its end; Home's Shuffle keeps going (D28)", async ({ page }) => {
  await start(page);
  await openSettings(page);
  await page.getByTestId('autoplay-toggle').click();
  await expect(page.getByTestId('autoplay-toggle')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('tab-home').click();
  const title = (await visible(page, 'track-title').nth(2).textContent())!.trim();
  await visible(page, 'track-play').nth(2).click();
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  const q = await expectStable(() => queueState(page), 1500);
  expect(q.context?.mode).toBe('song');
  expect(q.seed?.title).toBe(title);
  expect([...q.list, ...q.autoplay]).toEqual([]);
  await openNowPlaying(page);
  await expect(page.getByTestId('upnext-row')).toHaveCount(0);
  await expect(page.getByTestId('np-next')).toBeDisabled();
  await page.getByTestId('np-close').click();

  // A Global result: no radio asked for.
  await openSearch(page);
  await page.getByTestId('search-input').fill('Night Owl');
  await page.getByTestId('mode-global').click();
  const results = page.getByTestId('global-results');
  const found = (await results.getByTestId('track-title').first().textContent())!.trim();
  await results.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-title')).toHaveText(found);
  expect([...(await expectStable(() => queueState(page), 1500)).list]).toEqual([]);
  expect(await musicCalls(page, 'radio')).toHaveLength(0);
  await page.getByTestId('search-close').click();

  // Home's Shuffle is what it says: it keeps going whatever the setting (S2).
  await page.getByTestId('tab-home').click();
  await page.getByTestId('shuffle-all').click();
  await expect.poll(async () => (await queueState(page)).context?.mode).toBe('radio');
  await openNowPlaying(page);
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  await expect(rows).toHaveCount(24);
  await rows.nth(20).locator('.row-main').click();
  await expect.poll(async () => (await queueState(page)).list.length, { message: 'more random songs' }).toBeGreaterThan(3);
});

test("Autoplay off while a song's radio plays: its similar songs go, the queued ones stay; on again, they load again (D28)", async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').nth(2).click();
  await expect(page.getByTestId('mini-title')).toBeVisible();
  await queueRow(page, 4);
  const q = await withMore(page);
  expect(q.queued).toHaveLength(1);
  await openSettings(page);
  const toggle = page.getByTestId('autoplay-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect.poll(async () => (await queueState(page)).list).toEqual([]);
  expect((await queueState(page)).queued.map((t) => t.id)).toEqual(q.queued.map((t) => t.id));
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  const again = await withMore(page);
  expect(again.seed?.id).toBe(q.seed?.id);
  expect(again.autoplay).toEqual([]);
});

test("Up next's Autoplay heading turns it off, as its end line turns it on; a song's radio has no such button", async ({ page }) => {
  await page.goto('/');
  await playAlbum(page);
  await withAutoplay(page, 5);
  const label = page.getByTestId('upnext-autoplay-label');
  await expect(label.locator('.upnext-title')).toHaveText('Autoplay');
  const off = label.getByTestId('upnext-autoplay-off');
  await expect(off).toHaveText('[Turn off]');
  await expect(off).toHaveAccessibleName('Turn off Autoplay');
  await off.click();
  await expect.poll(async () => (await queueState(page)).autoplay).toEqual([]);
  await expect(label).toHaveCount(0);
  await page.getByTestId('np-close').click();
  await page.getByTestId('tab-home').click();
  await page.getByTestId('tab-home').click();
  await openSettings(page);
  await expect(page.getByTestId('autoplay-toggle')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('autoplay-toggle').click();
  await page.getByTestId('settings-back').click();
  // A song's radio is Autoplay's too: there its switch is in Settings, as Similar tracks' heading has [Save].
  await visible(page, 'track-play').nth(2).click();
  await withMore(page);
  await openNowPlaying(page);
  const similar = page.getByTestId('upnext-list-label');
  await expect(similar.locator('.upnext-title')).toHaveText('Similar tracks');
  await expect(similar.getByRole('button')).toHaveText([/^Similar tracks$/, '[Save]']);
});

test('Autoplay turned off in Up next, with songs of the list still to come: [Turn on] takes its place, and brings it back', async ({ page }) => {
  await playAlbum(page);
  await withAutoplay(page, 5);
  const upNext = page.getByTestId('up-next');
  const turnOn = upNext.getByTestId('upnext-autoplay-on');
  await expect(turnOn).toHaveCount(0);
  await upNext.getByTestId('upnext-autoplay-off').click();
  await expect(upNext.getByTestId('upnext-autoplay-label')).toHaveCount(0);
  // The album plays its first song: seven more are still to come.
  await expect(nextRows(page)).toHaveCount(7);
  await expect(upNext.locator('.upnext-empty')).toHaveText('Autoplay is off. [Turn on]');
  // Folded too, it stays under the list.
  await upNext.getByTestId('upnext-fold').click();
  await expect(turnOn).toBeVisible();
  await turnOn.click();
  await withAutoplay(page, 5);
  await expect(upNext.getByTestId('upnext-autoplay-off')).toBeVisible();
  await expect(turnOn).toHaveCount(0);
});

test("a double tap on Autoplay's [Turn off] leaves the list whole, though a song's ✕ comes under the finger", async ({ page }) => {
  await playAlbum(page);
  await withAutoplay(page, 5);
  const off = page.getByTestId('upnext-autoplay-off');
  await off.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const b = (await off.boundingBox())!;
  const at = [b.x + b.width / 2, b.y + b.height / 2] as const;
  await page.touchscreen.tap(...at);
  // As soon as the songs below are gone and the sheet has moved up.
  await page.waitForFunction(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-testid="upnext-remove"]'), at, { polling: 'raf' });
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(400); // longer than a press takes to act
  await expect(nextRows(page)).toHaveCount(7);
  await expect(page.getByTestId('toast')).toHaveCount(0);
});

test('a folded list keeps its heading while a queued song plays, though nothing else shows', async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').nth(2).click();
  await withMore(page);
  await queueRow(page, 4);
  await openNowPlaying(page);
  const list = page.getByTestId('upnext-list-label');
  const fold = list.getByTestId('upnext-fold');
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await page.getByTestId('np-next').click();
  await expect.poll(async () => (await queueState(page)).queued.length).toBe(0);
  await expect(fold).toHaveText(/^Similar tracks · \d+$/);
  await expect(list.getByTestId('upnext-save')).toBeVisible();
  await fold.click();
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"]').first()).toBeVisible();
});

test('With Autoplay off, an album ends on its last song (A3)', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  await page.getByTestId('autoplay-toggle').click();
  await expect(page.getByTestId('autoplay-toggle')).toHaveAttribute('aria-checked', 'false');
  const titles = await playAlbum(page);
  await toListEnd(page);
  await expect(page.getByTestId('np-title')).toHaveText(titles[7]);
  expect((await expectStable(() => queueState(page), 1500)).autoplay).toEqual([]);
  await expect(nextRows(page)).toHaveCount(0);
  // Just that and [Turn on]: no hint about Add to queue after it.
  await expect(page.getByTestId('up-next').locator('.upnext-empty')).toHaveText('Autoplay is off. [Turn on]');
  expect(await musicCalls(page, 'radio')).toHaveLength(0);
  await expect(page.getByTestId('np-next')).toBeDisabled();
});

test('"Autoplay is off. [Turn on]" shows only where Autoplay would bring more: not offline, not under Repeat one', async ({ page, backend }) => {
  await seedStorage(page, { [SETTINGS_KEY]: { autoplay: false } });
  await start(page);
  await playAndOpen(page, 0);
  const turnOn = page.getByTestId('upnext-autoplay-on');
  await expect(turnOn).toBeVisible();
  await setOffline(page, backend, true);
  await expect(turnOn).toHaveCount(0);
  await setOffline(page, backend, false);
  await expect(turnOn).toBeVisible();
  await page.getByTestId('np-repeat').click();
  await expect(page.getByTestId('np-repeat')).toHaveAttribute('aria-label', /Repeat one/);
  await expect(turnOn).toHaveCount(0);
});

test('Up next\'s "Autoplay is off." has [Turn on]: it turns Settings → Autoplay on, and similar tracks follow (H)', async ({ page }) => {
  await seedStorage(page, { [SETTINGS_KEY]: { autoplay: false } });
  // A Global song plays alone with Autoplay off (D28). Its radio's page then takes a moment to come (the fake's 150 ms).
  await page.goto('/');
  await openSearch(page);
  await page.getByTestId('search-input').fill('Night Owl');
  await page.getByTestId('mode-global').click();
  const results = page.getByTestId('global-results');
  await expect(results.getByTestId('track-row').first()).toBeVisible();
  await results.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  await expect(page.getByTestId('upnext-row')).toHaveCount(0);
  const turnOn = page.getByTestId('upnext-autoplay-on');
  await expect(turnOn).toHaveText('[Turn on]');
  await expect(turnOn).toHaveAccessibleName('Turn on Autoplay');
  // Every text the empty line shows, from what it says now, and whether its spinner is hidden from screen readers (it may go at once).
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __emptyLine: string[] }).__emptyLine = seen;
    const up = document.querySelector('[data-testid="up-next"]')!;
    const note = () => {
      const line = up.querySelector('.upnext-empty');
      const text =
        line &&
        `${line.textContent?.trim()}${line.querySelector('.spinner') ? ` [spinner aria-hidden=${line.querySelector('.spinner')!.getAttribute('aria-hidden')}]` : ''}`;
      if (text && seen.at(-1) !== text) seen.push(text);
    };
    note();
    new MutationObserver(note).observe(up, { childList: true, subtree: true, characterData: true });
  });
  await turnOn.focus();
  await page.keyboard.press('Enter');
  // Its similar songs load, as they do with Autoplay on.
  await expect(page.getByTestId('upnext-list-label').locator('.upnext-title')).toHaveText('Similar tracks');
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"]').first()).toBeVisible();
  await expect(turnOn).toHaveCount(0);
  await expect(page.locator('.upnext-empty')).toHaveCount(0);
  // Meanwhile, while the page loads, "Loading…" with the spinner, hidden from screen readers; never a hint that nothing is next.
  expect(await page.evaluate(() => (window as unknown as { __emptyLine: string[] }).__emptyLine)).toEqual([
    'Autoplay is off. [Turn on]',
    'Loading… [spinner aria-hidden=true]',
  ]);
  // Focus doesn't drop to the page as the line goes: it lands on the song's title.
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('np-title');
  await page.getByTestId('np-close').click();
  await page.getByTestId('search-close').click();
  await openSettings(page);
  await expect(page.getByTestId('autoplay-toggle')).toHaveAttribute('aria-checked', 'true');
});

test("offline, Up next's rows that can't play are dimmed, as in every list", async ({ page, backend }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page);
  await openNowPlaying(page);
  const rows = page.locator('[data-testid="upnext-row"]');
  await expect(rows.first()).not.toHaveClass(/\boff\b/);
  await setOffline(page, backend, true);
  await expect(rows.first()).toHaveClass(/\boff\b/);
  await setOffline(page, backend, false);
  await expect(rows.first()).not.toHaveClass(/\boff\b/);
});

test("a list's suggestions: shuffle keeps them after the list, in their order, and off too (SH1, SH2)", async ({ page }) => {
  await start(page);
  await playGenre(page);
  await openNowPlaying(page);
  const titles = page.locator('[data-testid="upnext-row"][data-section="autoplay"] .row-title');
  const before = (await titles.allTextContents()).map((t) => t.trim());
  expect(before.length).toBeGreaterThan(5);
  // SH1: only list songs are shuffled; autoplay songs follow in their order.
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  expect(await expectStable(async () => (await titles.allTextContents()).map((t) => t.trim()), 400)).toEqual(before);
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await titles.allTextContents()).map((t) => t.trim())).toEqual(before);
});

for (const theme of ['dark', 'c64'] as const)
  test(`Up next's headings take one line each, their one button at the end, and leave Shuffle and Repeat to the player's buttons (${theme}, 320 px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await seedStorage(page, { [SETTINGS_KEY]: { theme } });
    await start(page);
    await playGenre(page);
    await queueRow(page, 2);
    await openNowPlaying(page);
    await page.getByTestId('np-shuffle').click();
    await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
    const up = page.getByTestId('up-next');
    // A screen reader hears the section's name; there is no heading over the headings, nor a count.
    await expect(up).toHaveAttribute('aria-label', 'Up next');
    await expect(page.getByTestId('now-playing')).not.toContainText(/\d+\+? tracks?\b/);
    await expect(up.locator('.upnext-title')).toHaveText(['Queued by you', /^Next from [^·]+$/, 'Autoplay']);
    await expect(up.locator('.upnext-turn')).toHaveText(['[Clear]', '[Save]', '[Turn off]']);
    await expect(up.getByTestId('upnext-save')).toHaveAccessibleName('Save as playlist');
    // Nothing above the first heading.
    await expect(up.locator('.list').locator('xpath=preceding-sibling::*')).toHaveCount(0);
    const list = page.getByTestId('upnext-list-label');
    const fold = list.getByTestId('upnext-fold');
    const oneLine = async () => {
      for (const l of await up.locator('.upnext-label').all()) {
        const [name, button] = [l.locator('.upnext-name'), l.locator('.upnext-turn')];
        expect(await lineCount(name)).toBe(1);
        const [n, b, all] = [await box(name), await box(button), await box(l)];
        expect(n.x + n.width).toBeLessThanOrEqual(b.x);
        expect(Math.abs(n.y + n.height / 2 - b.y - b.height / 2)).toBeLessThanOrEqual(3);
        expect(b.height).toBeGreaterThanOrEqual(44);
        expect(b.x + b.width).toBeLessThanOrEqual(all.x + all.width);
      }
    };
    await oneLine();
    // A name too long for the line ends in "…"; folded, the number left still shows whole beside it.
    await page
      .getByTestId('upnext-list-label')
      .locator('.upnext-name')
      .evaluate((el) => (el.firstChild!.textContent = 'Next from Better Call Saul Soundtrack'));
    await oneLine();
    await fold.click();
    await expect(fold).toHaveText(/^Next from .+ · \d+$/);
    await list.locator('.upnext-name').evaluate((el) => (el.firstChild!.textContent = 'Next from Better Call Saul Soundtrack'));
    await oneLine();
    const cut = await list.evaluate((el) => {
      const [name, count] = [el.querySelector('.upnext-name')!, el.querySelector('.upnext-count')!];
      return { name: name.scrollWidth > name.clientWidth, dots: getComputedStyle(name).textOverflow, count: count.scrollWidth <= count.clientWidth + 1 };
    });
    expect(cut).toEqual({ name: true, dots: 'ellipsis', count: true });
    expect((await box(list.locator('.upnext-count'))).x).toBeGreaterThanOrEqual(
      (await box(list.locator('.upnext-name'))).x + (await box(list.locator('.upnext-name'))).width - 1,
    );
  });

test('Add to queue says "Added to queue"; a song ahead in the list is under Queued by you too, and the list stays whole (QB2), going on after them (QB6)', async ({
  page,
}) => {
  await start(page);
  const before = await playGenre(page);
  // The genre's rows 2 and 3 are the list's second and third songs ahead.
  const [a, b] = [before.list[1], before.list[2]];
  await expect(visible(page, 'track-title').nth(2)).toHaveText(a.title);
  const added = () => page.getByTestId('toast').last();
  await queueRow(page, 2);
  await expect(added()).toHaveText('Added to queue');
  // A second one goes after the first.
  await queueRow(page, 3);
  await expect(added()).toHaveText('Added to queue');
  const q = await queueState(page);
  expect(q.queued.map((t) => t.id)).toEqual([a.id, b.id]);
  // Copied, not moved: the list is as it was.
  expect(q.list.map((t) => t.id)).toEqual(before.list.map((t) => t.id));
  await openNowPlaying(page);
  // The headings in order, as Spotify's: Queued by you on top, the genre's list whole (its first song playing), Autoplay.
  const labels = page.locator('[data-testid="up-next"] li.upnext-label .upnext-title');
  await expect(labels).toHaveText(['Queued by you', /^Next from /, 'Autoplay']);
  const rows = page.getByTestId('upnext-row');
  await expect(rows.nth(0)).toHaveAttribute('data-track-id', a.id);
  await expect(rows.nth(1)).toHaveAttribute('data-track-id', b.id);
  await expect(rows.nth(2)).toHaveAttribute('data-track-id', before.list[0].id);
  await expect(rows.nth(2)).toHaveAttribute('data-section', 'list');
});

test("a track started before the Jukebox catalog has loaded still gets its radio's songs once it does (A2)", async ({ page }) => {
  // The catalog (300-row pages) waits until let through; the Home feed loads as usual.
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route(POSTS_URL, async (route) => {
    const q = postsQuery(route);
    if (isCatalogQuery(q)) await held;
    return route.fallback();
  });
  await page.goto('/');
  await page.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await page.waitForTimeout(500);
  expect((await queueState(page)).list).toHaveLength(0);
  release();
  const q = await withMore(page);
  expect(q.list.length).toBeGreaterThanOrEqual(20);
});

test('after Next twice, Up next still shows the tracks that played above the one playing, marked in its row: no Played fold, no "Now playing" label (D26)', async ({
  page,
}) => {
  await start(page);
  await openGenres(page);
  await page.getByTestId('genre-tile').nth(5).click();
  await visible(page, 'genre-play-all').click();
  await openNowPlaying(page);
  const titles = [(await page.getByTestId('np-title').textContent())!.trim()];
  const next = page.getByTestId('np-next');
  for (let k = 0; k < 2; k++) {
    await next.click();
    await expect(page.getByTestId('np-title')).not.toHaveText(titles[k]);
    titles.push((await page.getByTestId('np-title').textContent())!.trim());
  }
  // The whole queue, as the major players show it: what played, then the one playing, marked in its row.
  const upNext = page.getByTestId('up-next');
  await expect(upNext.locator('ol > li').first()).toHaveAttribute('data-testid', 'upnext-list-label');
  const rows = (await upNext.locator('li .row-title').allTextContents()).map((t) => t.trim());
  expect(rows.slice(0, 3)).toEqual(titles);
  await expect(upNext.getByTestId('upnext-playing').locator('.row-title')).toHaveText(titles[2]);
  await expect(upNext.locator('[aria-current="true"] .row-title')).toHaveText(titles[2]);
  // TalkBack hears where playback is, and each heading (WebView TalkBack may not announce aria-current).
  await expect(upNext.getByTestId('upnext-playing').locator('.row-main')).toHaveAccessibleName(/, playing$/);
  await expect(upNext.getByRole('listitem').filter({ hasText: /^Next from / })).toHaveCount(1);
  // No heading of its own, and no count.
  await expect(upNext.locator('.section-head')).toHaveCount(0);
  // Previous plays the song before again: the mark moves up to it (a Previous past a song's first seconds restarts it first).
  await expect(async () => {
    await page.getByTestId('np-prev').click();
    await expect(page.getByTestId('np-title')).toHaveText(titles[1], { timeout: 1000 });
  }).toPass();
  await expect(upNext.getByTestId('upnext-playing').locator('.row-title')).toHaveText(titles[1]);
  await expect(nextRows(page).locator('.row-title').first()).toHaveText(titles[2]);
});

test('under Repeat all, Up next ends with the song it goes round to: "↻ Then from the top", the only line at the last song', async ({ page }) => {
  const titles = await playAlbum(page);
  const wrap = page.getByTestId('upnext-wrap');
  await expect(page.getByTestId('upnext-row').first()).toBeVisible();
  await expect(wrap).toHaveCount(0);
  const repeat = page.getByTestId('np-repeat');
  while ((await repeat.getAttribute('data-mode')) !== 'all') await repeat.click();
  // The whole album is in view: after its last song the first plays again.
  await expect(wrap).toHaveText(`↻ Then from the top: ${titles[0]}`);
  await toListEnd(page);
  await expect(nextRows(page)).toHaveCount(0);
  await expect(wrap).toHaveText(`↻ Then from the top: ${titles[0]}`);
});

test('under Repeat all, "↻ Then from the top" names the song the wrap plays, never a queued song that played and left (QB4)', async ({ page }) => {
  await playAlbum(page);
  // An album song queued, then played: it plays once.
  await page.getByTestId('np-close').click();
  await queueRow(page, 4);
  await openNowPlaying(page);
  const title = page.getByTestId('np-title');
  const queued = (await page.locator('[data-testid="upnext-row"][data-section="queued"] .row-title').first().textContent())!.trim();
  await page.getByTestId('np-next').click();
  await expect(title).toHaveText(queued);
  // Shuffle on puts it at the top; the next song makes it leave the queue, then Repeat all.
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  // By the list, not the title: the album keeps the queued song too, and Shuffle may play that copy next (1 in 7).
  const left = (await queueState(page)).list.length;
  await page.getByTestId('np-next').click();
  await expect.poll(async () => (await queueState(page)).list.length).toBe(left - 1);
  const playing = (await title.textContent())!.trim();
  const repeat = page.getByTestId('np-repeat');
  while ((await repeat.getAttribute('data-mode')) !== 'all') await repeat.click();
  // It left the queue: the list starts over at this song, now the top.
  await expect(page.getByTestId('upnext-wrap')).toHaveText(`↻ Then from the top: ${playing}`);
});

test('a suggestion added with Add to queue leaves Autoplay for the bottom of Queued by you (QB1, QB2)', async ({ page }) => {
  await playAlbum(page);
  const q = await withAutoplay(page, 5);
  const menu = page.getByTestId('track-menu');
  const cdp = await page.context().newCDPSession(page);
  const hold = async (row: Locator) => {
    await row.scrollIntoViewIfNeeded();
    const b = (await row.locator('.row-main').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
    await expect(menu).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const row = (id: string) => page.locator(`[data-testid="up-next"] ol > li[data-track-id="${id}"]`);
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  // Each moves, not copied: right after the playing song, then after the one queued before it.
  for (const [k, s] of [q.autoplay[1], q.autoplay[2]].entries()) {
    await hold(row(s.id));
    await menu.getByTestId('menu-add-queue').click();
    await expect(menu).toBeHidden();
    await expect(row(s.id)).toHaveCount(1);
    await expect(row(s.id)).toHaveAttribute('data-section', 'queued');
    await expect(queued.nth(k)).toHaveAttribute('data-track-id', s.id);
  }
  await expect(page.getByTestId('upnext-row').first()).toHaveAttribute('data-track-id', q.autoplay[1].id);
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]').first()).toHaveAttribute('data-track-id', q.autoplay[0].id);
  await cdp.detach();
});

test('a tap on a later row plays it and the songs you queued stay next; a tap on the second queued one keeps the first next (QB3, J1)', async ({ page }) => {
  const titles = await playAlbum(page);
  await page.getByTestId('np-close').click();
  for (const i of [5, 6]) {
    await page.getByTestId('screen-album').getByTestId('track-more').nth(i).click();
    await page.getByTestId('menu-add-queue').click();
    await expect(page.locator('.sheet-wrap.open')).toHaveCount(0);
  }
  await openNowPlaying(page);
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  await expect(queued.locator('.row-title')).toHaveText([titles[5], titles[6]]);
  // The album's last song, further down the list: it plays, the queued songs are still next.
  await page.locator('[data-testid="upnext-row"][data-section="list"] .row-main').last().click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[7]);
  await expect(nextRows(page).first()).toHaveAttribute('data-section', 'queued');
  await expect(queued.locator('.row-title')).toHaveText([titles[5], titles[6]]);
  // The second queued song: it plays, and the first one stays next.
  await queued.last().locator('.row-main').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[6]);
  await expect(queued.locator('.row-title')).toHaveText([titles[5]]);
  await expect(nextRows(page).first()).toHaveAttribute('data-section', 'queued');
});

test('[Clear] beside Queued by you takes the queued songs only; Undo puts them all back, until another song starts (QB9)', async ({ page }) => {
  await start(page);
  await playGenre(page);
  for (const i of [3, 4, 5]) await queueRow(page, i);
  await openNowPlaying(page);
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  const rest = page.locator('[data-testid="upnext-row"]:not([data-section="queued"]) .row-title');
  const label = page.getByTestId('upnext-queued-label');
  const clear = label.getByRole('button', { name: 'Clear queue' });
  const toast = page.getByTestId('toast').filter({ hasText: 'Queue cleared' });
  const [waiting, others] = [await queued.locator('.row-title').allTextContents(), await rest.allTextContents()];
  const playing = (await page.getByTestId('np-title').textContent())!;
  expect(waiting).toHaveLength(3);
  // At the heading's right end, as Autoplay's [Turn off] is.
  await expect(clear).toHaveText('[Clear]');
  const [b, l] = [(await clear.boundingBox())!, (await label.boundingBox())!];
  expect(Math.abs(b.x + b.width - (l.x + l.width))).toBeLessThan(24);
  await clear.click();
  // At once, without a question: the heading goes with its songs, everything else stays.
  await expect(label).toHaveCount(0);
  await expect(queued).toHaveCount(0);
  await expect(rest).toHaveText(others);
  await expect(page.getByTestId('np-title')).toHaveText(playing);
  await expect(page.getByTestId('np-title')).toBeFocused();
  await toast.getByTestId('toast-action').click();
  await expect(queued.locator('.row-title')).toHaveText(waiting);
  await expect(rest).toHaveText(others);
  // The first queued song plays: it stays as the others are cleared, and alone there is nothing to clear.
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(waiting[0]);
  await clear.click();
  await expect(queued).toHaveCount(0);
  await expect(label).toBeVisible();
  await expect(clear).toHaveCount(0);
  await expect(page.getByTestId('np-title')).toHaveText(waiting[0]);
  await expect(toast.getByTestId('toast-action')).toBeVisible();
  // Another song starts: the Undo goes.
  await page.getByTestId('np-next').click();
  await expect(toast.getByTestId('toast-action')).toHaveCount(0);
});

test('Queued by you folds to its heading, which says how many wait; the playing one, the list below and [Clear] stay (QB10)', async ({ page }) => {
  await start(page);
  await playGenre(page);
  for (const i of [3, 4, 5]) await queueRow(page, i);
  await openNowPlaying(page);
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  const rest = page.locator('[data-testid="upnext-row"]:not([data-section="queued"]) .row-title');
  const fold = page.getByTestId('upnext-queued-label').getByTestId('upnext-fold');
  const waiting = await queued.locator('.row-title').allTextContents();
  const others = await rest.allTextContents();
  await expect(fold).toHaveText('Queued by you');
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(fold).toHaveText('Queued by you · 3');
  await expect(fold).toBeFocused();
  await expect(queued).toHaveCount(0);
  await expect(rest).toHaveText(others);
  // Folded, they still play next: the one playing shows in its row, and the count is of those waiting.
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(waiting[0]);
  await expect(page.getByTestId('upnext-playing')).toHaveAttribute('data-section', 'queued');
  await expect(fold).toHaveText('Queued by you · 2');
  await expect(queued).toHaveCount(0);
  // Cleared folded, then put back: folded as before.
  await page.getByTestId('upnext-clear').click();
  await expect(fold).toHaveCount(0);
  await page.getByTestId('toast').filter({ hasText: 'Queue cleared' }).getByTestId('toast-action').click();
  await expect(fold).toHaveText('Queued by you · 2');
  // Closed and opened again: as it was left. Then [+] shows them.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await openNowPlaying(page);
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await fold.click();
  await expect(queued.locator('.row-title')).toHaveText(waiting.slice(1));
  await expect(fold).toHaveText('Queued by you');
});

test('the list folds to its heading and the playing row, as Queued by you does, and opens again with another list; Autoplay does not fold', async ({
  page,
}) => {
  await start(page);
  await playGenre(page);
  await openNowPlaying(page);
  const fold = page.getByTestId('upnext-list-label').getByTestId('upnext-fold');
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const auto = page.locator('[data-testid="upnext-row"][data-section="autoplay"]');
  await expect(auto.first()).toBeVisible();
  const [count, name] = [await rows.count(), await fold.textContent()];
  await expect(page.getByTestId('upnext-autoplay-label').getByTestId('upnext-fold')).toHaveCount(0);
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(fold).toHaveText(`${name} · ${count}`);
  await expect(fold).toBeFocused();
  await expect(rows).toHaveCount(0);
  await expect(auto.first()).toBeVisible();
  // The playing one stays in sight; the count is of those still to come.
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('upnext-playing')).toHaveAttribute('data-section', 'list');
  await expect(fold).toHaveText(`${name} · ${count - 1}`);
  await expect(rows).toHaveCount(0);
  // Closed and opened again: as it was left.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await openNowPlaying(page);
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  // Another list starts: open.
  await page.keyboard.press('Escape');
  await page.getByTestId('tab-home').click();
  await page.getByTestId('track-row').first().locator('.row-main').click();
  await openNowPlaying(page);
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await expect(rows.first()).toBeVisible();
});

test('a list with nothing left to come says "From", not "Next from"; under Repeat all it comes round again', async ({ page }) => {
  await start(page);
  await playGenre(page);
  await openNowPlaying(page);
  const title = page.getByTestId('upnext-list-label').locator('.upnext-title');
  // Its last song plays, then Autoplay's first.
  await page.locator('[data-testid="upnext-row"][data-section="list"] .row-main').last().click();
  await expect(title).toHaveText(/^Next from /);
  const name = (await title.textContent())!.replace('Next from ', '');
  await page.getByTestId('np-next').click();
  await expect(title).toHaveText(`From ${name}`);
  await page.getByTestId('np-repeat').click();
  await expect(title).toHaveText(`Next from ${name}`);
});

test("a second quick tap on [Clear] doesn't open [Save], which moves into its place (QB9)", async ({ page }) => {
  await start(page);
  await page.locator('[data-testid="track-play"]:visible').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await queueRow(page, 3);
  await openNowPlaying(page);
  const save = page.getByTestId('upnext-list-label').getByTestId('upnext-save');
  await expect(save).toBeVisible();
  await page.getByTestId('upnext-clear').scrollIntoViewIfNeeded();
  // The second tap lands the moment [Save] is where [Clear] was (in the page: no round trips between them).
  await page.evaluate(async () => {
    const clear = document.querySelector<HTMLElement>('[data-testid="upnext-clear"]')!;
    const b = clear.getBoundingClientRect();
    clear.click();
    for (;;) {
      await new Promise(requestAnimationFrame);
      const there = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) as HTMLElement;
      if (there.dataset.testid === 'upnext-save') return there.click();
    }
  });
  await expect(page.getByTestId('upnext-queued-label')).toHaveCount(0);
  await expect(page.getByTestId('name-sheet')).toBeHidden();
  // Folded, the two headings follow each other: their buttons don't overlap.
  await page.getByTestId('toast').filter({ hasText: 'Queue cleared' }).getByTestId('toast-action').click();
  await page.getByTestId('upnext-queued-label').getByTestId('upnext-fold').click();
  const [above, below] = [(await page.getByTestId('upnext-clear').boundingBox())!, (await save.boundingBox())!];
  expect(above.y + above.height).toBeLessThanOrEqual(below.y + 1);
  // A moment later it works.
  await pastOpenGuard(page);
  await save.click();
  await expect(page.getByTestId('name-sheet')).toBeVisible();
});

test('with no list in Up next, [Save] is on its first heading', async ({ page }) => {
  await seedStorage(page, { [SETTINGS_KEY]: { autoplay: false } });
  await start(page);
  await playGenre(page, 0);
  await queueRow(page, 3);
  await openNowPlaying(page);
  // The queued song plays, and every song of the list is removed.
  await page.getByTestId('np-next').click();
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  await expect
    .poll(
      async () => {
        await list.evaluateAll((rows) => rows[0]?.querySelector<HTMLElement>('[data-role="remove"]')?.click());
        return list.count();
      },
      { intervals: [320] },
    )
    .toBe(0);
  await expect(page.getByTestId('upnext-list-label')).toHaveCount(0);
  await expect(page.locator('.upnext-label').first().getByTestId('upnext-save')).toBeVisible();
});

test('a queued song moves within Queued by you only, shuffled too; ✕ and Undo keep it in the run; shuffled, other rows have only ✕ (QB5, D18, D27)', async ({
  page,
}) => {
  await start(page);
  await playGenre(page);
  for (const i of [3, 4, 5]) await queueRow(page, i);
  await openNowPlaying(page);
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  const titles = queued.locator('.row-title');
  const t = (await titles.allTextContents()).map((s) => s.trim());
  expect(t).toHaveLength(3);
  // The run's ends: its first doesn't go up, its last doesn't go down, and the list's first doesn't go up into it.
  const list0 = (await page.locator('[data-testid="upnext-row"][data-section="list"]').first().getAttribute('data-track-id'))!;
  await nudge(queued.first(), 'ArrowUp');
  await nudge(queued.last(), 'ArrowDown');
  await nudge(page.locator('[data-testid="upnext-row"][data-section="list"]').first(), 'ArrowUp');
  await expect(titles).toHaveText(t);
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"]').first()).toHaveAttribute('data-track-id', list0);
  // Focus follows the moved row to its new place, on its handle.
  await nudge(queued.first(), 'ArrowDown');
  await expect(titles).toHaveText([t[1], t[0], t[2]]);
  await expect(queued.nth(1).getByTestId('upnext-drag')).toBeFocused();
  await nudge(queued.last(), 'ArrowUp');
  await expect(titles).toHaveText([t[1], t[2], t[0]]);
  await expect(queued.nth(1).getByTestId('upnext-drag')).toBeFocused();
  // ✕ on the middle one, then Undo: back in the run, at its place.
  await pastOpenGuard(page);
  await queued.nth(1).getByTestId('upnext-remove').click();
  await expect(titles).toHaveText([t[1], t[0]]);
  // Focus goes to the queued song that followed it, on its ✕.
  await expect(queued.nth(1).getByTestId('upnext-remove')).toBeFocused();
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByTestId('toast-action').click();
  await expect(titles).toHaveText([t[1], t[2], t[0]]);
  // Shuffled: still next, in their order (never shuffled, QB3), so they keep their handle; the mixed rows have only ✕.
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  await expect(titles).toHaveText([t[1], t[2], t[0]]);
  await expect(queued.getByTestId('upnext-drag')).toHaveCount(3);
  await expect(queued.first().getByTestId('upnext-remove')).toBeVisible();
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  await expect(list.first().getByTestId('upnext-remove')).toBeVisible();
  // ✕ says what it takes the song out of: your queue, or Up next.
  await expect(queued.first().getByTestId('upnext-remove')).toHaveAccessibleName(`Remove ${t[1]} from queue`);
  const listTitle = (await list.first().locator('.row-title').textContent())!.trim();
  await expect(list.first().getByTestId('upnext-remove')).toHaveAccessibleName(`Remove ${listTitle} from Up next`);
  await expect(list.getByTestId('upnext-drag')).toHaveCount(0);
  await nudge(queued.first(), 'ArrowDown');
  await expect(titles).toHaveText([t[2], t[1], t[0]]);
  await expect(queued.nth(1).getByTestId('upnext-drag')).toBeFocused();
  // Shuffle off: the queued songs keep the order they were moved to.
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'false');
  await expect(titles).toHaveText([t[2], t[1], t[0]]);
});

test("Up next's handle drags a queued song to another place in Queued by you, never out of it; a list row stops under it (A, QB5)", async ({ page }) => {
  await start(page);
  await playGenre(page);
  for (const i of [3, 4, 5]) await queueRow(page, i);
  await openNowPlaying(page);
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const titles = queued.locator('.row-title');
  const t = (await titles.allTextContents()).map((s) => s.trim());
  const first = (await queued.first().getAttribute('data-track-id'))!;
  const h = (await queued.first().boundingBox())!.height;
  // Past the third row's middle: it lands third, glows there, and a screen reader hears where.
  await dragHandle(queued.first(), 2.4 * h);
  await expect(titles).toHaveText([t[1], t[2], t[0]]);
  await expect(page.locator('[data-testid="up-next"] .row.moved')).toHaveAttribute('data-track-id', first);
  await expect(page.getByTestId('upnext-moved')).toHaveText('Moved to 3 of 3');
  // No row keeps the drag's offset once Up next shows the move.
  await expect(page.locator('[data-testid="upnext-row"][style*="translate"]')).toHaveCount(0);
  // Dragged far down, into the list: it stops at the end of Queued by you.
  const listFirst = (await list.first().getAttribute('data-track-id'))!;
  await dragHandle(queued.first(), 6 * h);
  await expect(titles).toHaveText([t[2], t[0], t[1]]);
  await expect(list.first()).toHaveAttribute('data-track-id', listFirst);
  // A list row dragged far up stops at the top of its own run, under Queued by you.
  const listSecond = (await list.nth(1).getAttribute('data-track-id'))!;
  await dragHandle(list.nth(1), -6 * h);
  await expect(list.first()).toHaveAttribute('data-track-id', listSecond);
  await expect(list.nth(1)).toHaveAttribute('data-track-id', listFirst);
  await expect(titles).toHaveText([t[2], t[0], t[1]]);
});

test("Up next's handle drags a list row within its run, and the queue follows; shuffled, the list's rows have no handle (A, D27)", async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 10);
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const ids = () => list.evaluateAll((els) => els.map((e) => e.getAttribute('data-track-id')));
  const b = await ids();
  const h = (await list.first().boundingBox())!.height;
  await dragHandle(list.nth(1), 2.4 * h);
  await expect.poll(ids).toEqual([b[0], b[2], b[3], b[1], ...b.slice(4)]);
  expect((await queueState(page)).list.slice(0, 4).map((x) => x.id)).toEqual([b[0], b[2], b[3], b[1]]);
  // Let go where it started: nothing moves.
  await dragHandle(list.nth(2), 0.2 * h);
  await expect.poll(ids).toEqual([b[0], b[2], b[3], b[1], ...b.slice(4)]);
  await expect(page.getByTestId('track-menu')).toBeHidden();
  // Shuffled, the list's order is random: no handle, only ✕ (D27).
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  await expect(list.first().getByTestId('upnext-remove')).toBeVisible();
  await expect(list.getByTestId('upnext-drag')).toHaveCount(0);
});

test("a quick drag on Up next's handle, moved before it is held 300 ms, moves nothing and opens no menu (A)", async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 10);
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const ids = () => list.evaluateAll((els) => els.map((e) => e.getAttribute('data-track-id')));
  const before = await ids();
  const h = (await list.first().boundingBox())!.height;
  // A flick down two and a half rows, with no hold first.
  await dragHandle(list.nth(1), 2.4 * h, false);
  await expectStable(ids, 600);
  expect(await ids()).toEqual(before);
  expect((await queueState(page)).list.slice(0, 4).map((x) => x.id)).toEqual(before.slice(0, 4));
  await expect(page.locator('[data-testid="upnext-row"][style*="translate"]')).toHaveCount(0);
  await expect(page.locator('.row.dragging')).toHaveCount(0);
  await expect(page.getByTestId('track-menu')).toBeHidden();
});

test("a short tap on Up next's handle, even with a slight wiggle, opens the row's menu with Move up and Move down (A)", async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 10);
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const ids = () => list.evaluateAll((els) => els.map((e) => e.getAttribute('data-track-id')));
  const before = await ids();
  await list.nth(1).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const b = (await list.nth(1).getByTestId('upnext-drag').boundingBox())!;
  const at = (dy: number) => [{ x: b.x + b.width / 2, y: b.y + b.height / 2 + dy, id: 1 }];
  // A finger's tap: down, a 6px slip, and up at once.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(6) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  const menu = page.getByTestId('track-menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId('menu-move-up')).toBeVisible();
  await expect(menu.getByTestId('menu-move-down')).toBeVisible();
  expect(await ids()).toEqual(before);
});

test("a slow tap on Up next's handle (held still 450 ms, then lifted where it went down) opens the row's menu too (A)", async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 10);
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const ids = () => list.evaluateAll((els) => els.map((e) => e.getAttribute('data-track-id')));
  const before = await ids();
  await list.nth(1).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const b = (await list.nth(1).getByTestId('upnext-drag').boundingBox())!;
  const at = [{ x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 }];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at });
  await page.waitForTimeout(450);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  const menu = page.getByTestId('track-menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId('menu-move-up')).toBeVisible();
  await expect(page.locator('.row.dragging')).toHaveCount(0);
  expect(await ids()).toEqual(before);
});

test("with a mouse, Up next's handle drags at once, with no hold, and a click opens the row's menu (A)", async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 10);
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const ids = () => list.evaluateAll((els) => els.map((e) => e.getAttribute('data-track-id')));
  const b0 = await ids();
  const h = (await list.first().boundingBox())!.height;
  await list.nth(1).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const b = (await list.nth(1).getByTestId('upnext-drag').boundingBox())!;
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  // Pressed and moved straight away, as a mouse drags anything.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 2.4 * h, { steps: 12 });
  await page.mouse.up();
  await expect.poll(ids).toEqual([b0[0], b0[2], b0[3], b0[1], ...b0.slice(4)]);
  const menu = page.getByTestId('track-menu');
  await expect(menu).toBeHidden();
  await list.nth(1).getByTestId('upnext-drag').click();
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId('menu-move-up')).toBeVisible();
});

test("held 300 ms, Up next's handle picks its row up at once, and dragged then, the row moves (A)", async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 10);
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const ids = () => list.evaluateAll((els) => els.map((e) => e.getAttribute('data-track-id')));
  const b0 = await ids();
  const h = (await list.first().boundingBox())!.height;
  await list.nth(1).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const b = (await list.nth(1).getByTestId('upnext-drag').boundingBox())!;
  const at = (dy: number) => [{ x: b.x + b.width / 2, y: b.y + b.height / 2 + dy, id: 1 }];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  // Held still: the row is picked up (raised, outlined) before the finger moves.
  await page.waitForTimeout(HELD_MS);
  await expect(page.locator('.row.dragging')).toHaveAttribute('data-track-id', b0[1]!);
  for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at((2.4 * h * i) / 12) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect.poll(ids).toEqual([b0[0], b0[2], b0[3], b0[1], ...b0.slice(4)]);
  await expect(page.getByTestId('track-menu')).toBeHidden();
});

test("a quick swipe that starts on Up next's handle scrolls the list, as anywhere else, and moves nothing (A)", async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 20);
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const ids = () => list.evaluateAll((els) => els.map((e) => e.getAttribute('data-track-id')));
  const before = await ids();
  await list.nth(3).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const scrollTop = () => page.locator('.np-scroll').evaluate((el) => el.scrollTop);
  const top0 = await scrollTop();
  const b = (await list.nth(3).getByTestId('upnext-drag').boundingBox())!;
  // A finger swipes up 200px from the handle at once, as to scroll on down.
  await touchDrag(page, b.x + b.width / 2, b.y + b.height / 2, b.y + b.height / 2 - 200, 150);
  await expect.poll(scrollTop).toBeGreaterThan(top0 + 100);
  await expectStable(ids, 600);
  expect(await ids()).toEqual(before);
  await expect(page.locator('.row.dragging')).toHaveCount(0);
  await expect(page.getByTestId('track-menu')).toBeHidden();
});

test("held (a finger's slight tremble included), Up next's handle drags its row and the list doesn't scroll under it (A)", async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 20);
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const ids = () => list.evaluateAll((els) => els.map((e) => e.getAttribute('data-track-id')));
  const b0 = await ids();
  const h = (await list.first().boundingBox())!.height;
  await list.nth(1).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const scrollTop = () => page.locator('.np-scroll').evaluate((el) => el.scrollTop);
  const top0 = await scrollTop();
  const b = (await list.nth(1).getByTestId('upnext-drag').boundingBox())!;
  const at = (dy: number) => [{ x: b.x + b.width / 2, y: b.y + b.height / 2 + dy, id: 1 }];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  // A real finger is never quite still: a 3px tremble at once, well within the hold's 8px.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(3) });
  await expect(page.locator('.row.dragging')).toHaveCount(1);
  for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(3 + (2.4 * h * i) / 12) });
  // Mid-drag, the list stays where it was under the finger.
  expect(await scrollTop()).toBe(top0);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect.poll(ids).toEqual([b0[0], b0[2], b0[3], b0[1], ...b0.slice(4)]);
  expect(await scrollTop()).toBe(top0);
  await expect(page.getByTestId('track-menu')).toBeHidden();
});

test("Up next without dragging: ↑ ↓ on a focused handle move its row, and a tap on the handle opens the row's menu with Move up and Move down (TalkBack)", async ({
  page,
}) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 10);
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const id = (await list.nth(1).getAttribute('data-track-id'))!;
  const title = (await list.nth(1).locator('.row-title').textContent())!.trim();
  await expect(list.nth(1).getByTestId('upnext-drag')).toHaveAccessibleName(`Move ${title}`);
  // It opens the menu sheet (a dialog), and says so.
  await expect(list.nth(1).getByTestId('upnext-drag')).toHaveAttribute('aria-haspopup', 'dialog');
  // ↓: one place down, focus staying on its handle; the page doesn't scroll.
  await list.nth(1).getByTestId('upnext-drag').focus();
  const top = await page.locator('.np-scroll').evaluate((el) => el.scrollTop);
  await page.keyboard.press('ArrowDown');
  await expect(list.nth(2)).toHaveAttribute('data-track-id', id);
  await expect(list.nth(2).getByTestId('upnext-drag')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(list.nth(1)).toHaveAttribute('data-track-id', id);
  await expect(list.nth(1).getByTestId('upnext-drag')).toBeFocused();
  expect(Math.abs((await page.locator('.np-scroll').evaluate((el) => el.scrollTop)) - top)).toBeLessThan(80);
  // ↑ on the list's first row (the playing one, here) moves nothing.
  const playing = page.getByTestId('upnext-playing');
  const head = (await playing.getAttribute('data-track-id'))!;
  await nudge(playing, 'ArrowUp');
  await page.waitForTimeout(300);
  await expect(playing).toHaveAttribute('data-index', '0');
  await expect(playing).toHaveAttribute('data-track-id', head);
  // A tap on the handle: the row's menu, with Move up and Move down.
  const menu = page.getByTestId('track-menu');
  await list.nth(1).getByTestId('upnext-drag').click();
  await expect(menu).toBeVisible();
  await expect(menu.getByTestId('menu-move-up')).toHaveText('Move up');
  await expect(menu.getByTestId('menu-move-down')).toHaveText('Move down');
  await menu.getByTestId('menu-move-down').click();
  await expect(menu).toBeHidden();
  await expect(list.nth(2)).toHaveAttribute('data-track-id', id);
  // Counted with the playing row, first in the list.
  await expect(page.getByTestId('upnext-moved')).toHaveText(/^Moved to 4 of \d+$/);
  // Focus goes back to the handle that opened the menu, at its row's new place.
  await expect(list.nth(2).getByTestId('upnext-drag')).toBeFocused();
  // The list's first row's menu has no Move up.
  await playing.getByTestId('upnext-drag').click();
  await expect(menu.getByTestId('menu-move-down')).toBeVisible();
  await expect(menu.getByTestId('menu-move-up')).toHaveCount(0);
});

/** A finger on `row`'s handle, held to pick the row up, moved to `y1` in steps and held there; returns the CDP session to lift it with. */
async function holdHandle(page: Page, row: Locator, y1: number) {
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const b = (await row.getByTestId('upnext-drag').boundingBox())!;
  const x = b.x + b.width / 2;
  const y0 = b.y + b.height / 2;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0, id: 1 }] });
  await expect(page.locator('.row.dragging')).toHaveCount(1);
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / 10, id: 1 }] });
  return cdp;
}

/** After a drag: nothing is left of it (no row offset or raised), and the list stays where it is put. */
async function dragGone(page: Page) {
  await expect(page.locator('[data-testid="upnext-row"][style*="translate"]')).toHaveCount(0);
  await expect(page.locator('.row.dragging')).toHaveCount(0);
  const top = await page.locator('.np-scroll').evaluate(async (el) => {
    el.scrollTop = 0;
    await new Promise((r) => setTimeout(r, 500));
    return el.scrollTop;
  });
  expect(top).toBe(0);
}

test("a drag cut short (the dragged song starts playing while held at the bottom edge) ends: nothing moves, the list doesn't scroll on (A)", async ({
  page,
}) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 10);
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const dragged = (await list.first().getAttribute('data-track-id'))!;
  const second = (await list.nth(1).getAttribute('data-track-id'))!;
  const cdp = await holdHandle(page, list.first(), page.viewportSize()!.height - 15);
  await page.waitForTimeout(200);
  // The song ends: the dragged row's song plays now, and its row leaves Up next under the finger.
  await fakeYt(page, 'end');
  await expect.poll(async () => (await queueState(page)).current?.id).toBe(dragged);
  await page.waitForTimeout(300);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await dragGone(page);
  // Nothing moved: the dragged song plays in its place, and the one after it is next.
  await expect(page.getByTestId('upnext-playing')).toHaveAttribute('data-track-id', dragged);
  await expect(nextRows(page, 'list').first()).toHaveAttribute('data-track-id', second);
});

test('a row alone under its heading has no handle: there is nowhere to move it (A)', async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 5);
  await queueRow(page, 3);
  await openNowPlaying(page);
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  await expect(queued).toHaveCount(1);
  await expect(queued.getByTestId('upnext-drag')).toHaveCount(0);
  await expect(queued.getByTestId('upnext-remove')).toBeVisible();
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"]').first().getByTestId('upnext-drag')).toBeVisible();
});

test('held at the edge, the list scrolls only while the dragged row can still go that way (A)', async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 20);
  for (const i of [3, 4]) await queueRow(page, i);
  await openNowPlaying(page);
  // Two songs under Queued by you: the first goes down one place at most.
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  const t = (await queued.locator('.row-title').allTextContents()).map((x) => x.trim());
  await queued.first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const top0 = await page.locator('.np-scroll').evaluate((el) => el.scrollTop);
  const cdp = await holdHandle(page, queued.first(), page.viewportSize()!.height - 15);
  await page.waitForTimeout(1200);
  expect(await page.locator('.np-scroll').evaluate((el) => el.scrollTop)).toBe(top0);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(queued.locator('.row-title')).toHaveText([t[1], t[0]]);
});

test('Up next changing under a drag (the first row starts playing) ends it: the dragged song stays in Up next, unmoved (A)', async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 10);
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const dragged = (await list.nth(2).getAttribute('data-track-id'))!;
  const first = (await list.nth(0).getAttribute('data-track-id'))!;
  await list.nth(2).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const h = (await list.nth(2).boundingBox())!.height;
  // Up two and a half rows, to the top of Up next, and held there.
  const b = (await list.nth(2).getByTestId('upnext-drag').boundingBox())!;
  const cdp = await holdHandle(page, list.nth(2), b.y + b.height / 2 - 2.5 * h);
  await fakeYt(page, 'end');
  await expect.poll(async () => (await queueState(page)).current?.id).toBe(first);
  await page.waitForTimeout(300);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expectStable(async () => (await queueState(page)).list.map((t) => t.id), 600);
  const q = await queueState(page);
  expect(q.list.map((t) => t.id).slice(0, 2)).toEqual([expect.any(String), dragged]);
  expect(q.queue.indexOf(dragged)).toBeGreaterThan(q.queue.indexOf(first));
  await expect(page.locator('[data-testid="upnext-row"][style*="translate"]')).toHaveCount(0);
});

test('a second finger on another handle during a drag does nothing: only the first finger drags (A)', async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page, 10);
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const ids = () => list.evaluateAll((els) => els.map((e) => e.getAttribute('data-track-id')));
  const before = await ids();
  await list.nth(1).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const a = (await list.nth(1).getByTestId('upnext-drag').boundingBox())!;
  const b = (await list.nth(3).getByTestId('upnext-drag').boundingBox())!;
  const at = (l: typeof a, dy: number, id: number) => ({ x: l.x + l.width / 2, y: l.y + l.height / 2 + dy, id });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(a, 0, 1)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(a, 0, 1), at(b, 0, 2)] });
  // Both held long enough to pick a row up. The first finger stays put; the second drags its row two places down.
  await page.waitForTimeout(HELD_MS);
  for (let i = 1; i <= 10; i++)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(a, 0, 1), at(b, (2.4 * b.height * i) / 10, 2)] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expectStable(ids, 600);
  expect(await ids()).toEqual(before);
  await expect(page.locator('[data-testid="upnext-row"][style*="translate"]')).toHaveCount(0);
});

test('Previous twice, then shuffle on: the playing song goes to the top, every other album song is mixed in after it (SH1)', async ({ page }) => {
  const titles = await playAlbum(page);
  const title = page.getByTestId('np-title');
  for (let k = 1; k <= 4; k++) {
    await page.getByTestId('np-next').click();
    await expect(title).toHaveText(titles[k]);
  }
  // Back to the third song (a Previous past a song's first seconds restarts it first).
  for (const k of [3, 2]) {
    await expect(async () => {
      await page.getByTestId('np-prev').click();
      await expect(title).toHaveText(titles[k], { timeout: 1000 });
    }).toPass();
  }
  const list = nextRows(page, 'list').locator('.row-title');
  await expect(list).toHaveText(titles.slice(3));
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  await expect(title).toHaveText(titles[2]);
  // SH1: the playing song goes to the top; every other album song, the played ones too, is mixed in after it.
  await expect(list).toHaveCount(titles.length - 1);
  expect((await list.allTextContents()).map((s) => s.trim()).sort()).toEqual([...titles.slice(0, 2), ...titles.slice(3)].sort());
});

test('shuffle on and off from a list started at its 4th song: the list order again, from the playing song (S1, SH1, SH2)', async ({ page }) => {
  await start(page);
  await openGenres(page);
  await page.getByTestId('genre-tile').nth(5).click();
  // The 4th song of the genre: the whole list, with it playing (S1).
  await visible(page, 'track-play').nth(3).click();
  await openNowPlaying(page);
  // The list in order, without the suggestions that may arrive meanwhile.
  const ids = (q: QueueState) => q.queue.filter((id) => !q.autoplay.some((t) => t.id === id));
  const order = ids(await queueState(page));
  const first = (await page.getByTestId('np-title').textContent())!.trim();
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).not.toHaveText(first);
  // Shuffle on: the playing song at the top, nothing before it (SH1); then one more.
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  const at = async () => {
    const q = await queueState(page);
    return q.queue.indexOf(q.current!.id);
  };
  await expect.poll(at).toBe(0);
  const second = (await page.getByTestId('np-title').textContent())!.trim();
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).not.toHaveText(second);
  // Shuffle off: the list order again, from the playing song's place in it (SH2).
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => ids(await queueState(page))).toEqual(order);
});

test('a tap further down the queue plays that song now, and every row stays where it is (J1)', async ({ page }) => {
  await start(page);
  await openGenres(page);
  await page.getByTestId('genre-tile').nth(5).click();
  await visible(page, 'genre-play-all').click();
  await openNowPlaying(page);
  const first = (await page.getByTestId('np-title').textContent())!.trim();
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"] .row-title');
  const ahead = (await rows.allTextContents()).map((t) => t.trim());
  await page.locator('[data-testid="upnext-row"][data-section="list"] .row-main').nth(2).click();
  await expect(page.getByTestId('np-title')).toHaveText(ahead[2]);
  // Every row stays where it is: the ones it jumped over above it, the ones after it next, in their order.
  await expect(page.getByTestId('upnext-playing').locator('.row-title')).toHaveText(ahead[2]);
  await expect(rows).toHaveText([first, ...ahead.slice(0, 2), ...ahead.slice(3)]);
  await expect(nextRows(page, 'list').locator('.row-title')).toHaveText(ahead.slice(3));
});

test('a long press on a queue row opens its menu, as in every list, and plays nothing', async ({ page }) => {
  await start(page);
  await openGenres(page);
  await page.getByTestId('genre-tile').nth(5).click();
  await visible(page, 'genre-play-all').click();
  await openNowPlaying(page);
  const playing = (await page.getByTestId('np-title').textContent())!.trim();
  const row = page.locator('[data-testid="upnext-row"][data-section="list"]').nth(1);
  await row.scrollIntoViewIfNeeded();
  const title = (await row.locator('.row-title').textContent())!.trim();
  const b = (await row.locator('.row-main').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
  const menu = page.getByTestId('track-menu');
  await expect(menu).toBeVisible();
  await expect(menu.locator('.sheet-head .row-title')).toHaveText(title);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(menu).toBeVisible();
  await expect(page.getByTestId('np-title')).toHaveText(playing);
});

test('held on any Up next row, a song offers a Remove too (from Up next, or from queue under Queued by you); elsewhere one not queued only Add to queue, never Play next (QB8); Undo puts it back', async ({
  page,
}) => {
  await start(page);
  await playGenre(page);
  await queueRow(page, 2);
  const addedTitle = (await visible(page, 'track-title').nth(2).textContent())!.trim();
  const menu = page.getByTestId('track-menu');
  // On its page another song's menu only adds (a row there is no place in the queue).
  await visible(page, 'track-more').nth(3).click();
  await expect(menu).not.toContainText('Play next');
  await expect(menu.getByTestId('menu-add-queue')).toBeVisible();
  await expect(menu.getByTestId('menu-remove-queue')).toHaveCount(0);
  await page.locator('.sheet-cancel button').click();
  await expect(menu).toBeHidden();
  await openNowPlaying(page);
  const cdp = await page.context().newCDPSession(page);
  const hold = async (row: Locator) => {
    await row.scrollIntoViewIfNeeded();
    const b = (await row.locator('.row-main').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
    await expect(menu).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  // A suggestion in Up next (U3): Remove from Up next, with Add to queue still there (it moves it, QB2).
  await hold(page.locator('[data-testid="upnext-row"][data-section="autoplay"]').nth(1));
  await expect(menu.getByTestId('menu-remove-queue')).toHaveText('Remove from Up next');
  await expect(menu).not.toContainText('Play next');
  await expect(menu.getByTestId('menu-add-queue')).toBeVisible();
  // Held, no Move up or Move down: the handle drags it, and a tap on the handle offers them (TalkBack).
  await expect(menu.getByTestId('menu-move-up')).toHaveCount(0);
  await expect(menu.getByTestId('menu-move-down')).toHaveCount(0);
  await page.locator('.sheet-cancel button').click();
  await expect(menu).toBeHidden();
  // The added song's row, queued by you (QB1): Remove from queue, and Undo puts it back in the run (QB5).
  const rows = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  await expect(rows).toHaveCount(1);
  const row = rows.first();
  await expect(row.locator('.row-title')).toHaveText(addedTitle);
  await hold(row);
  await expect(menu.getByTestId('menu-remove-queue')).toHaveText('Remove from queue');
  await menu.getByTestId('menu-remove-queue').click();
  await expect(rows).toHaveCount(0);
  // Focus stays in Now Playing (TalkBack keeps its place), not back at the top of the page.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const a = document.activeElement;
        return a != null && a.closest('.np') != null && a.closest('.sheet') == null;
      }),
    )
    .toBe(true);
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByTestId('toast-action').click();
  await expect(rows).toHaveCount(1);
  await expect(row.locator('.row-title')).toHaveText(addedTitle);
  await cdp.detach();
});

test('held under Queued by you, a song offers Remove from queue and no Add to queue: it is queued already', async ({ page }) => {
  await start(page);
  await playGenre(page);
  await queueRow(page, 2);
  await openNowPlaying(page);
  const row = page.locator('[data-testid="upnext-row"][data-section="queued"]').first();
  await row.scrollIntoViewIfNeeded();
  const b = (await row.locator('.row-main').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
  const menu = page.getByTestId('track-menu');
  await expect(menu).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(menu.getByTestId('menu-remove-queue')).toBeVisible();
  await expect(menu.getByTestId('menu-add-queue')).toHaveCount(0);
});

test("Home's ⋯ on a song waiting under Queued by you offers Remove from queue in place of Add to queue, with Undo", async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await queueRow(page, 3);
  const id = (await queueState(page)).queued[0].id;
  const menu = page.getByTestId('track-menu');
  await visible(page, 'track-more').nth(3).click();
  await expect(menu.getByTestId('menu-add-queue')).toHaveCount(0);
  await expect(menu.getByTestId('menu-remove-queue')).toHaveText('Remove from queue');
  await menu.getByTestId('menu-remove-queue').click();
  await expect(menu).toBeHidden();
  await expect.poll(async () => (await queueState(page)).queued.map((t) => t.id)).toEqual([]);
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByTestId('toast-action').click();
  await expect.poll(async () => (await queueState(page)).queued.map((t) => t.id)).toEqual([id]);
  // A song that isn't queued still offers Add to queue, and no Remove.
  await visible(page, 'track-more').nth(4).click();
  await expect(menu.getByTestId('menu-add-queue')).toBeVisible();
  await expect(menu.getByTestId('menu-remove-queue')).toHaveCount(0);
});

test('a song waiting under Queued by you shows Up next\u2019s "+" on its row in every list, Home and its genre page, until it plays', async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await queueRow(page, 3);
  const q = (await queueState(page)).queued[0];
  const plus = (row: Locator) => row.locator('.row-title').evaluate((el) => getComputedStyle(el, '::before').content);
  const home = page.locator(`[data-testid="screen-home"] [data-testid="track-row"][data-track-id="${q.id}"]`).first();
  await expect(home).toHaveClass(/\bqueued\b/);
  expect(await plus(home)).toBe('"+ "');
  await expect(home.getByTestId('track-play')).toHaveAccessibleName(`Play ${q.title} by ${q.artist}, queued`);
  // A song that isn't queued has no "+".
  const other = visible(page, 'track-row').nth(4);
  await expect(other).not.toHaveClass(/\bqueued\b/);
  expect(await plus(other)).toBe('none');
  // Its genre page: the same song, the same "+".
  await page.getByTestId('tab-genres').click();
  await page.locator(`[data-testid="genre-tile"][data-genre="${q.genre}"]`).first().click();
  const inGenre = page.locator(`[data-testid="screen-genre"] [data-testid="track-row"][data-track-id="${q.id}"]`);
  await expect(inGenre).toHaveClass(/\bqueued\b/);
  expect(await plus(inGenre)).toBe('"+ "');
  // It plays: no longer waiting, so the "+" goes, here and on Home.
  await openNowPlaying(page);
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(q.title);
  await page.getByTestId('np-close').click();
  await expect(inGenre).not.toHaveClass(/\bqueued\b/);
  expect(await plus(inGenre)).toBe('none');
  await expect(home).not.toHaveClass(/\bqueued\b/);
});

test('a list row whose song also waits under Queued by you offers only Remove from Up next, and it removes that row', async ({ page }) => {
  // A Home song plays; a genre song is queued, then the genre starts: it waits under Queued by you, and is in the list too (D20).
  await start(page);
  await visible(page, 'track-play').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await openGenres(page);
  await page.getByTestId('genre-tile').nth(5).click();
  await expect(visible(page, 'track-row').nth(5)).toBeVisible();
  await queueRow(page, 5);
  const id = (await queueState(page)).queued[0].id;
  await visible(page, 'genre-play-all').click();
  await openNowPlaying(page);
  const listRow = page.locator(`[data-testid="upnext-row"][data-section="list"][data-track-id="${id}"]`);
  const queuedRow = page.locator(`[data-testid="upnext-row"][data-section="queued"][data-track-id="${id}"]`);
  await expect(listRow).toHaveCount(1);
  await expect(queuedRow).toHaveCount(1);
  await listRow.scrollIntoViewIfNeeded();
  const b = (await listRow.locator('.row-main').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
  const menu = page.getByTestId('track-menu');
  await expect(menu).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(menu.getByTestId('menu-add-queue')).toHaveCount(0);
  await expect(menu.getByTestId('menu-remove-queue')).toHaveText('Remove from Up next');
  await menu.getByTestId('menu-remove-queue').click();
  await expect(listRow).toHaveCount(0);
  await expect(queuedRow).toHaveCount(1);
});

test('a ⋯ menu opened for a song waiting under Queued by you closes when that song starts playing, rather than turn into Add to queue', async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await queueRow(page, 3);
  const menu = page.getByTestId('track-menu');
  await visible(page, 'track-more').nth(3).click();
  await expect(menu.getByTestId('menu-remove-queue')).toBeVisible();
  // The playing song ends: the queued one plays, and leaves Queued by you.
  await fakeYt(page, 'end');
  await expect.poll(async () => (await queueState(page)).queued).toEqual([]);
  await expect(menu).toBeHidden();
});

test("the playing song's ⋯ offers neither Add to queue nor Remove from Up next: it is playing already (D29)", async ({ page }) => {
  const menu = page.getByTestId('track-menu');
  const noQueueItems = async () => {
    await page.getByTestId('np-more').click();
    await expect(menu.getByTestId('menu-like')).toBeVisible();
    await expect(menu.getByTestId('menu-add-playlist')).toBeVisible();
    await expect(menu.getByTestId('menu-add-queue')).toHaveCount(0);
    await expect(menu.getByTestId('menu-remove-queue')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  };
  // With songs ahead, and on a list's last song (Autoplay off: nothing after it).
  await seedStorage(page, { [SETTINGS_KEY]: { autoplay: false } });
  await playAlbum(page);
  await expect(page.getByTestId('upnext-row').first()).toBeVisible();
  await noQueueItems();
  await toListEnd(page);
  await expect(nextRows(page)).toHaveCount(0);
  await noQueueItems();
  // Its row in Up next, held, opens the same menu.
  const playing = page.getByTestId('upnext-playing');
  await playing.scrollIntoViewIfNeeded();
  const b = (await playing.locator('.row-main').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
  await expect(menu).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(menu.getByTestId('menu-like')).toBeVisible();
  await expect(menu.getByTestId('menu-add-queue')).toHaveCount(0);
  await expect(menu.getByTestId('menu-remove-queue')).toHaveCount(0);
});

test('after ⋯ → Add to queue or Remove from Up next on an Up next row, focus goes to the row after it, as ✕ does, not to a button', async ({ page }) => {
  await start(page);
  await playGenre(page);
  await openNowPlaying(page);
  const menu = page.getByTestId('track-menu');
  const focused = () =>
    page.evaluate(() => document.activeElement?.closest('li')?.getAttribute('data-track-id') ?? document.activeElement?.getAttribute('data-testid'));
  const cdp = await page.context().newCDPSession(page);
  for (const action of ['menu-add-queue', 'menu-remove-queue']) {
    const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
    const row = list.nth(3);
    const after = (await list.nth(4).getAttribute('data-track-id'))!;
    await row.scrollIntoViewIfNeeded();
    // The row has focus (TalkBack is on it) when it's held; Add to queue (the rows below Queued by you shift) and Remove both re-render it.
    await row.locator('.row-main').focus();
    const b = (await row.locator('.row-main').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
    await expect(menu).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await menu.getByTestId(action).click();
    await expect(menu).toBeHidden();
    // The row it was on has gone, or shifted down: focus goes to the row after it, where a double tap plays nothing by surprise.
    await expect.poll(focused, { message: action }).toBe(after);
  }
  await cdp.detach();
});

test('a queued song that is next in the list too: its ✕ from the keyboard, then Add to queue on its row, keep focus in Up next', async ({ page }) => {
  await start(page);
  const before = await playGenre(page);
  await queueRow(page, 1);
  await openNowPlaying(page);
  const id = before.list[0].id;
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  await expect(queued).toHaveAttribute('data-track-id', id);
  const focused = () =>
    page.evaluate(() => {
      const li = document.activeElement?.closest<HTMLElement>('li');
      return `${li?.dataset.section}:${li?.dataset.trackId}`;
    });
  // Its copy in the list slides into the very place of the one removed.
  await queued.getByTestId('upnext-remove').focus();
  await page.keyboard.press('Enter');
  await expect(queued).toHaveCount(0);
  await expect.poll(focused).toBe(`list:${id}`);
  // And the other way: the queued copy takes the place its list row had.
  await page.locator(`[data-testid="upnext-row"][data-track-id="${id}"]`).getByTestId('upnext-drag').click();
  await page.getByTestId('menu-add-queue').click();
  await expect(queued).toHaveCount(1);
  await expect.poll(focused).toBe(`list:${before.list[1].id}`);
});

test("with no row left but the playing one, ✕ or the menu's Remove from queue puts focus on the song's title, which does nothing on a double tap", async ({
  page,
}) => {
  // Autoplay off: a song tapped on Home plays alone (D28); one more queued, the only other row.
  await seedStorage(page, { [SETTINGS_KEY]: { autoplay: false } });
  await start(page);
  await visible(page, 'track-play').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  const title = (await visible(page, 'track-title').nth(1).textContent())!.trim();
  await queueRow(page, 1);
  await openNowPlaying(page);
  const rows = page.getByTestId('upnext-row');
  await expect(rows.locator('.row-title')).toHaveText([title]);
  const onTitle = () => page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
  await rows.first().getByTestId('upnext-remove').focus();
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(0);
  await expect.poll(onTitle).toBe('np-title');
  // Back with Undo, then held and removed from its menu.
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByTestId('toast-action').click();
  await expect(rows.locator('.row-title')).toHaveText([title]);
  await rows.first().locator('.row-main').focus();
  const b = (await rows.first().locator('.row-main').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
  const menu = page.getByTestId('track-menu');
  await expect(menu).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await menu.getByTestId('menu-remove-queue').click();
  await expect(rows).toHaveCount(0);
  await expect.poll(onTitle).toBe('np-title');
});

test('a held list row that starts playing while its menu is open: the menu closes, nothing is removed', async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  const q = await withMore(page);
  const nextTitle = q.list[0].title;
  await openNowPlaying(page);
  // The radio's next song.
  const row = page.locator('[data-testid="upnext-row"][data-section="list"]').first();
  await row.scrollIntoViewIfNeeded();
  const b = (await row.locator('.row-main').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
  const menu = page.getByTestId('track-menu');
  await expect(menu.getByTestId('menu-remove-queue')).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  // The playing song ends: the held one plays now, and the menu for its old row goes.
  await fakeYt(page, 'end');
  await expect(page.getByTestId('np-title')).toHaveText(nextTitle);
  await expect(menu).toBeHidden();
  await expect(page.getByTestId('toast').filter({ hasText: 'Removed from Up next' })).toHaveCount(0);
});

test.describe('the glow on a song just moved', () => {
  // How many rows glow at once, as often as the page can look (a frame), from now on.
  const watchGlow = (page: Page) =>
    page.evaluate(() => {
      const w = window as unknown as { __glowMax: number };
      w.__glowMax = 0;
      const look = () => {
        w.__glowMax = Math.max(w.__glowMax, document.querySelectorAll('[data-testid="up-next"] .row.moved').length);
        requestAnimationFrame(look);
      };
      look();
    });
  const glowMax = (page: Page) => page.evaluate(() => (window as unknown as { __glowMax: number }).__glowMax);
  const glowing = (page: Page) => page.locator('[data-testid="up-next"] .row.moved');
  const autoRows = (page: Page) => page.locator('[data-testid="upnext-row"][data-section="list"]');
  /** The page's clock now, and when the glow's fade on the moved row started, on the same clock. */
  const now = (page: Page) => page.evaluate(() => document.timeline.currentTime as number);
  const fadeStart = (page: Page) =>
    page.evaluate(() => document.getAnimations().find((a) => (a as CSSAnimation).animationName === 'row-glow')?.startTime ?? null);

  test('only the song just moved glows, at its new place, and a screen reader hears where; then it fades away', async ({ page }) => {
    await start(page);
    await page.getByTestId('track-play').first().click();
    await withMore(page, 10);
    await openNowPlaying(page);
    await expect(autoRows(page).nth(9)).toBeVisible();
    const id = (await autoRows(page).nth(0).getAttribute('data-track-id'))!;
    await nudge(autoRows(page).nth(0), 'ArrowDown');
    await expect(glowing(page)).toHaveCount(1);
    await expect(glowing(page)).toHaveAttribute('data-track-id', id);
    await expect(autoRows(page).nth(1)).toHaveAttribute('data-track-id', id);
    await expect(page.getByTestId('upnext-moved')).toHaveText(/^Moved to 3 of \d+$/);
    // The glow goes after about 1.5 s.
    await expect(glowing(page)).toHaveCount(0, { timeout: 3000 });
  });

  test('moves in quick succession: only the latest glows, the one before stops at once, and each glow starts from the top', async ({ page }) => {
    await start(page);
    await page.getByTestId('track-play').first().click();
    await withMore(page, 12);
    await openNowPlaying(page);
    await expect(autoRows(page).nth(11)).toBeVisible();
    await watchGlow(page);
    // Twelve quick moves, different rows and the same row twice, up and down, no waiting between.
    const plan: [number, 'ArrowUp' | 'ArrowDown'][] = [
      [0, 'ArrowDown'],
      [3, 'ArrowUp'],
      [5, 'ArrowDown'],
      [6, 'ArrowDown'],
      [7, 'ArrowUp'],
      [2, 'ArrowDown'],
      [3, 'ArrowDown'],
      [9, 'ArrowUp'],
      [8, 'ArrowUp'],
      [4, 'ArrowDown'],
      [1, 'ArrowUp'],
      [10, 'ArrowDown'],
    ];
    let last = '';
    for (const [row, key] of plan) {
      last = (await autoRows(page).nth(row).getAttribute('data-track-id'))!;
      await nudge(autoRows(page).nth(row), key);
    }
    await expect(glowing(page)).toHaveCount(1);
    await expect(glowing(page)).toHaveAttribute('data-track-id', last);
    // Never two at once, in any frame of the burst.
    expect(await glowMax(page)).toBe(1);
    // A glow taken over mid-fade starts over: move again 0.7 s into a fade.
    await page.waitForTimeout(700);
    const again = (await autoRows(page).nth(4).getAttribute('data-track-id'))!;
    const before = await now(page);
    await nudge(autoRows(page).nth(4), 'ArrowDown');
    await expect(glowing(page)).toHaveAttribute('data-track-id', again);
    // The fade started after the move, not 0.7 s before it: it started anew, however slow the machine.
    // (Its start time is null until its first frame.)
    await expect.poll(() => fadeStart(page)).toBeGreaterThanOrEqual(before);
    await expect(glowing(page)).toHaveCount(0, { timeout: 3000 });
    expect(await glowMax(page)).toBe(1);
  });
});

test('Undo after ✕ in the queue: the song back in its place glows as a moved one does, and the next move takes the glow over', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await withMore(page, 10);
  await openNowPlaying(page);
  const auto = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const glowing = page.locator('[data-testid="up-next"] .row.moved');
  await expect(auto.nth(9)).toBeVisible();
  const id = (await auto.nth(2).getAttribute('data-track-id'))!;
  await auto.nth(2).getByTestId('upnext-remove').click();
  await page.getByTestId('toast').filter({ hasText: 'Removed from Up next' }).getByTestId('toast-action').click();
  await expect(auto.nth(2)).toHaveAttribute('data-track-id', id);
  await expect(glowing).toHaveCount(1);
  await expect(glowing).toHaveAttribute('data-track-id', id);
  await expect(page.getByTestId('upnext-moved')).toHaveText(/^Back at 4 of \d+$/);
  // A move straight after: only the moved song glows now.
  await page.waitForTimeout(350); // past the removal's guard
  const other = (await auto.nth(5).getAttribute('data-track-id'))!;
  await nudge(auto.nth(5), 'ArrowDown');
  await expect(glowing).toHaveCount(1);
  await expect(glowing).toHaveAttribute('data-track-id', other);
  await expect(glowing).toHaveCount(0, { timeout: 3000 });
});

test('Undo of ✕ on a list row whose song is queued too: the list row glows and its place is told, not the queued copy', async ({ page }) => {
  await start(page);
  const before = await playGenre(page);
  await queueRow(page, 2);
  await openNowPlaying(page);
  const row = page.locator(`[data-testid="upnext-row"][data-section="list"][data-track-id="${before.list[1].id}"]`);
  await row.getByTestId('upnext-remove').click();
  await expect(row).toHaveCount(0);
  await page.getByTestId('toast').filter({ hasText: 'Removed from Up next' }).getByTestId('toast-action').click();
  const glowing = page.locator('[data-testid="upnext-row"].moved');
  await expect(glowing).toHaveCount(1);
  await expect(glowing).toHaveAttribute('data-section', 'list');
  // Third in the list, after the playing one and the next.
  await expect(page.getByTestId('upnext-moved')).toHaveText(/^Back at 3 of \d+$/);
});

// ---- Up next shows the whole queue, the playing track marked in its row --------------------------

/** `n` liked songs; plays Liked from row `at` and opens Now Playing. Returns Liked's titles, in its order. */
async function playLiked(page: Page, n: number, at: number, settings?: Record<string, unknown>): Promise<string[]> {
  const songs = Array.from({ length: n }, (_, i) => ({
    id: `un${i}`,
    ytId: `upnext${String(i).padStart(5, '0')}`,
    title: `Up Next Song ${i + 1}`,
    artist: `Artist ${i % 4}`,
    genre: 'test',
    by: 'someone',
  }));
  await seedStorage(page, { 'CapacitorStorage.liked': songs, ...(settings && { [SETTINGS_KEY]: settings }) });
  await start(page);
  await openLibrary(page, 'liked');
  const list = page.getByTestId('liked-list');
  await expect(list.getByTestId('track-row')).toHaveCount(n);
  const titles = (await list.getByTestId('track-title').allTextContents()).map((t) => t.trim());
  await list.getByTestId('track-play').nth(at).click();
  await expect(page.getByTestId('mini-title')).toHaveText(titles[at]);
  await openNowPlaying(page);
  return titles;
}

/** Every row of Up next, the playing one too. */
const allRows = (page: Page) => page.getByTestId('up-next').locator('li[data-track-id]');
const idsOf = (rows: Locator) => rows.evaluateAll((els) => els.map((el) => el.getAttribute('data-track-id')));

test('a track tapped further down keeps every row: the mark moves there', async ({ page }) => {
  const titles = await playLiked(page, 10, 6);
  const rows = allRows(page);
  const shown = async () => (await rows.locator('.row-title').allTextContents()).slice(0, 10).map((t) => t.trim());
  expect(await shown()).toEqual(titles);
  const marked = page.getByTestId('up-next').locator('[aria-current="true"]');
  await expect(marked).toHaveCount(1);
  await expect(rows.nth(6).locator('.row-main')).toHaveAttribute('aria-current', 'true');
  await expect(rows.nth(6)).toHaveClass(/\bis-current\b/);
  // The playing row has its ✕ and handle, as any row.
  await expect(rows.nth(6).locator('[data-role="remove"], [data-role="grip"]')).toHaveCount(2);
  // A tap on a row above plays it there: nothing goes, and the mark moves to it.
  await rows.nth(2).locator('.row-main').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
  await expect(rows.nth(2).locator('.row-main')).toHaveAttribute('aria-current', 'true');
  await expect(marked).toHaveCount(1);
  expect(await shown()).toEqual(titles);
});

test('Queued by you showing on top keeps the list rows above and at the playing one: none is drawn again', async ({ page }) => {
  await playLiked(page, 8, 4, { autoplay: false });
  const rows = allRows(page);
  type Kept = HTMLElement & { kept?: boolean };
  await rows.evaluateAll((els) => els.slice(0, 5).forEach((el) => ((el as Kept).kept = true)));
  // The last row, queued from its handle's menu: a copy goes under Queued by you, on top.
  await rows.nth(7).getByTestId('upnext-drag').click();
  await page.getByTestId('menu-add-queue').click();
  await expect(page.getByTestId('upnext-queued-label')).toBeVisible();
  await expect(rows.first()).toHaveAttribute('data-track-id', 'un7');
  expect(await rows.evaluateAll((els) => els.filter((el) => (el as Kept).kept).map((el) => el.getAttribute('data-track-id')))).toEqual([
    'un0',
    'un1',
    'un2',
    'un3',
    'un4',
  ]);
});

test('a queued track plays under Queued by you, leaves once the next track plays, and Previous then goes to the row above it', async ({ page }) => {
  // Autoplay off: the queue is Liked and the song queued (A3).
  const titles = await playLiked(page, 5, 0, { autoplay: false });
  await page.getByTestId('np-close').click();
  await page.getByTestId('tab-home').click();
  await expect(visible(page, 'track-row').first()).toBeVisible();
  const id = (await visible(page, 'track-row').first().getAttribute('data-track-id'))!;
  const queued = (await visible(page, 'track-title').first().textContent())!.trim();
  await queueRow(page, 0);
  await openNowPlaying(page);
  const row = page.getByTestId('up-next').locator(`li[data-track-id="${id}"]`);
  await expect(row).toHaveAttribute('data-section', 'queued');
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(queued);
  // Playing, it stays under Queued by you, marked, first; the list stays whole under its own heading.
  await expect(row).toHaveAttribute('data-playing', 'true');
  await expect(row).toHaveAttribute('data-section', 'queued');
  await expect(page.getByTestId('up-next').locator('li.upnext-label .upnext-title')).toHaveText(['Queued by you', /^Next from /]);
  await expect(page.getByTestId('up-next').locator('li[data-track-id] .row-title')).toHaveText([queued, ...titles]);
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[1]);
  // Played once, as in Spotify: it is in Recently played, not Up next.
  await expect(row).toHaveCount(0);
  expect((await allRows(page).locator('.row-title').allTextContents()).map((t) => t.trim())).toEqual(titles);
  // Previous goes to the row above (the first press may restart the song).
  await expect(async () => {
    await page.getByTestId('np-prev').click();
    await expect(page.getByTestId('np-title')).toHaveText(titles[0], { timeout: 1500 });
  }).toPass();
  await expect(row).toHaveCount(0);
});

test("as Spotify's, Queued by you is on top, then the list whole under one heading, the playing row marked in it", async ({ page }) => {
  // Autoplay off: the queue is Liked and the song queued (A3).
  const titles = await playLiked(page, 6, 2, { autoplay: false });
  await page.getByTestId('np-close').click();
  await page.getByTestId('tab-home').click();
  await expect(visible(page, 'track-row').first()).toBeVisible();
  const queued = (await visible(page, 'track-title').first().textContent())!.trim();
  await queueRow(page, 0);
  await openNowPlaying(page);
  const up = page.getByTestId('up-next');
  await expect(up.locator('li.upnext-label .upnext-title')).toHaveText(['Queued by you', /^Next from /]);
  await expect(up.locator('li[data-track-id] .row-title')).toHaveText([queued, ...titles]);
  await expect(up.getByTestId('upnext-playing').locator('.row-title')).toHaveText(titles[2]);
  // What plays next, in order: the queued song, then the list after the playing one.
  await expect(nextRows(page).locator('.row-title')).toHaveText([queued, ...titles.slice(3)]);
  // A tap on the list's last song: the queued one is still next (QB3).
  await up.locator('[data-testid="upnext-row"][data-section="list"] .row-main').last().click();
  await expect(up.getByTestId('upnext-playing').locator('.row-title')).toHaveText(titles[5]);
  await expect(nextRows(page, 'queued').locator('.row-title')).toHaveText([queued]);
});

test('a played row: ✕ keeps the same track playing, and Undo puts the row back above it', async ({ page }) => {
  const titles = await playLiked(page, 5, 2, { autoplay: false });
  const rows = allRows(page);
  const before = await idsOf(rows);
  await rows.first().getByTestId('upnext-remove').click();
  await expect(rows).toHaveCount(4);
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
  await expect(page.getByTestId('upnext-playing').locator('.row-title')).toHaveText(titles[2]);
  await page.getByTestId('toast').filter({ hasText: 'Removed from Up next' }).getByTestId('toast-action').click();
  await expect.poll(() => idsOf(rows)).toEqual(before);
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
  await expect(page.getByTestId('upnext-playing')).toHaveAttribute('data-index', '2');
});

test('a move passes the playing row, and the playing row moves too, playing on', async ({ page }) => {
  const titles = await playLiked(page, 6, 2, { autoplay: false });
  const rows = allRows(page);
  const before = await idsOf(rows);
  const below = page.locator('[data-testid="upnext-playing"] + [data-testid="upnext-row"]');
  await nudge(below, 'ArrowUp');
  await expect.poll(() => idsOf(rows)).toEqual([before[0], before[1], before[3], before[2], ...before.slice(4)]);
  // The playing row, down one: the song plays on, marked where it is now.
  await nudge(page.getByTestId('upnext-playing'), 'ArrowDown');
  await expect.poll(() => idsOf(rows)).toEqual([before[0], before[1], before[3], before[4], before[2], before[5]]);
  await expect(page.getByTestId('upnext-playing')).toHaveAttribute('data-index', '4');
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
  // Dragged, the first row goes past the playing one.
  const h = (await rows.first().boundingBox())!.height;
  await dragHandle(rows.first(), 4 * h);
  await expect.poll(() => idsOf(rows)).toEqual([before[1], before[3], before[4], before[2], before[0], before[5]]);
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
});

test('✕ on the playing row plays the next song, and Undo plays it again', async ({ page }) => {
  const titles = await playLiked(page, 5, 2, { autoplay: false });
  const rows = allRows(page);
  const before = await idsOf(rows);
  await page.getByTestId('upnext-playing').getByTestId('upnext-remove').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[3]);
  await expect(rows).toHaveCount(4);
  await expect(page.getByTestId('upnext-playing').locator('.row-title')).toHaveText(titles[3]);
  await page.getByTestId('toast').filter({ hasText: 'Removed from Up next' }).getByTestId('toast-action').click();
  await expect.poll(() => idsOf(rows)).toEqual(before);
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
});

test("with no row left below the playing one, ✕ on the last one puts focus on the song's title, not on a row above it", async ({ page }) => {
  const titles = await playLiked(page, 4, 2, { autoplay: false });
  const last = allRows(page).last();
  await expect(last.locator('.row-title')).toHaveText(titles[3]);
  await last.getByTestId('upnext-remove').focus();
  await page.keyboard.press('Enter');
  await expect(allRows(page)).toHaveCount(3);
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-testid'))).toBe('np-title');
});

test('a tap on the playing row, as on Home: paused it plays on, playing it goes on', async ({ page }) => {
  const titles = await playLiked(page, 3, 1, { autoplay: false });
  const row = page.getByTestId('upnext-playing').locator('.row-main');
  const toggle = page.getByTestId('np-toggle');
  await expect(toggle).toHaveAttribute('aria-label', 'Pause');
  await row.click();
  await page.waitForTimeout(400);
  await expect(toggle).toHaveAttribute('aria-label', 'Pause');
  await expect(page.getByTestId('np-title')).toHaveText(titles[1]);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-label', 'Play');
  await row.click();
  await expect(toggle).toHaveAttribute('aria-label', 'Pause');
  await expect(page.getByTestId('np-title')).toHaveText(titles[1]);
});

test('a tapped Autoplay row plays where it is', async ({ page }) => {
  await playAlbum(page);
  const q = await withAutoplay(page, 5);
  const rows = allRows(page);
  const before = await idsOf(rows);
  await page.locator('[data-testid="upnext-row"][data-section="autoplay"] .row-main').nth(2).click();
  await expect(page.getByTestId('np-title')).toHaveText(q.autoplay[2].title);
  // Marked where it was: the album and the two suggestions before it stay above it, in their order.
  const playing = page.getByTestId('upnext-playing');
  await expect(playing).toHaveAttribute('data-track-id', q.autoplay[2].id);
  await expect(playing).toHaveAttribute('data-index', '10');
  expect((await idsOf(rows)).slice(0, 11)).toEqual(before.slice(0, 11));
});

test('✕ on the playing last song stops on the first, as a list that played out; Undo puts it back', async ({ page }) => {
  const titles = await playLiked(page, 4, 3, { autoplay: false });
  const toggle = page.getByTestId('np-toggle');
  await expect(toggle).toHaveAttribute('aria-label', 'Pause');
  const x = page.getByTestId('upnext-playing').getByTestId('upnext-remove');
  await expect(x).toHaveAccessibleName(`Skip and remove ${titles[3]}`);
  await x.click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[0]);
  await expect(toggle).toHaveAttribute('aria-label', 'Play');
  await expect(allRows(page)).toHaveCount(3);
  await page.getByTestId('toast').filter({ hasText: 'Removed from Up next' }).getByTestId('toast-action').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[3]);
  await expect(allRows(page)).toHaveCount(4);
  // It plays again, as it did.
  await expect(toggle).toHaveAttribute('aria-label', 'Pause');
});

test('✕ on the playing last song under Repeat all plays the first, as the wrap does', async ({ page }) => {
  const titles = await playLiked(page, 4, 3, { autoplay: false });
  await page.getByTestId('np-repeat').click();
  await expect(page.getByTestId('upnext-wrap')).toContainText(titles[0]);
  await page.getByTestId('upnext-playing').getByTestId('upnext-remove').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[0]);
  await expect(page.getByTestId('np-toggle')).toHaveAttribute('aria-label', 'Pause');
});

test("↓ on the playing row's handle past a queued song: it plays on, the queued song stays next, and its handle keeps focus", async ({ page }) => {
  const songs = Array.from({ length: 6 }, (_, i) => ({
    id: `un${i}`,
    ytId: `upnext${String(i).padStart(5, '0')}`,
    title: `Up Next Song ${i + 1}`,
    artist: 'Artist',
    genre: 'test',
    by: 'someone',
  }));
  await seedStorage(page, { 'CapacitorStorage.liked': songs, [SETTINGS_KEY]: { autoplay: false } });
  await start(page);
  await openLibrary(page, 'liked');
  const list = page.getByTestId('liked-list');
  await list.getByTestId('track-play').nth(1).click();
  await expect(page.getByTestId('mini-title')).toHaveText(songs[1].title);
  await queueRow(page, 4);
  await openNowPlaying(page);
  await expect(page.locator('[data-testid="upnext-row"][data-section="queued"]')).toHaveCount(1);
  const playing = page.getByTestId('upnext-playing');
  await nudge(playing, 'ArrowDown');
  await expect.poll(async () => (await queueState(page)).current?.id).toBe('un1');
  await expect(playing).toHaveAttribute('data-index', '2');
  await expect(playing.getByTestId('upnext-drag')).toBeFocused();
  // The queued song plays next, right after it.
  expect((await queueState(page)).queue[3]).toBe('un4');
  await expect(page.getByTestId('np-title')).toHaveText(songs[1].title);
});

test('R2: a suggestion playing as Repeat all goes on stays while it plays, and goes once an album track plays', async ({ page }) => {
  await playAlbum(page);
  const q = await withAutoplay(page, 5);
  const auto = page.locator('[data-testid="up-next"] li[data-section="autoplay"]');
  await auto.locator('.row-main').nth(1).click();
  await expect(page.getByTestId('np-title')).toHaveText(q.autoplay[1].title);
  await page.getByTestId('np-repeat').click();
  await expect(page.getByTestId('np-repeat')).toHaveAttribute('data-mode', 'all');
  // The other suggestions go; the one playing stays.
  await expect(auto).toHaveCount(1);
  await expect(page.getByTestId('upnext-playing')).toHaveAttribute('data-track-id', q.autoplay[1].id);
  await page.locator('[data-testid="upnext-row"][data-section="list"] .row-main').first().click();
  await expect(auto).toHaveCount(0);
});

test('offline, an unsaved row above the playing one is dimmed, and a tap on it is refused', async ({ page, backend }) => {
  const titles = await playLiked(page, 10, 6);
  const rows = allRows(page);
  await expect(rows.first()).not.toHaveClass(/\boff\b/);
  await setOffline(page, backend, true);
  await expect(rows.first()).toHaveClass(/\boff\b/);
  await expect(rows.first().locator('.row-main')).toHaveAttribute('aria-disabled', 'true');
  // The one playing plays on: bright.
  await expect(rows.nth(6)).not.toHaveClass(/\boff\b/);
  // Refused, and a toast says why.
  await rows.first().locator('.row-main').click({ force: true });
  await expect(page.getByTestId('toast').first()).toBeVisible();
  await expect(page.getByTestId('np-title')).toHaveText(titles[6]);
});

test('the song that starts glows a moment in Up next, where it is; opening Up next lights nothing', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  const lit = page.getByTestId('now-playing').locator('.row.moved');
  await expect(page.getByTestId('upnext-playing')).toBeVisible();
  await expect(lit).toHaveCount(0);
  await page.getByTestId('np-next').click();
  await expect(lit).toHaveCount(1);
  await expect(page.getByTestId('upnext-playing')).toHaveClass(/\bmoved\b/);
  await expect(lit).toHaveCount(0, { timeout: 3000 });
});
