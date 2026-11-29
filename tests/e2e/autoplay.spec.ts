import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { androidBack, closeUpNext, expectStable, fakeYt, musicCalls, openNowPlaying, openSearch, openSettings, openUpNext, seedStorage, setOffline, SETTINGS_KEY, start, toListEnd } from '../helpers';
import { genreFamilies } from '../../src/data/similar';
import { artistKey, splitArtists } from '../../src/data/artists';
import { words } from '../../src/data/text';

/** Endless radios from feeds (S2, A2), lists that continue into Autoplay (A1, A3), Global radios, and the queue rules. */

interface QTrack {
  id: string;
  title: string;
  artist: string;
  genre: string;
  by: string;
  source: string;
  nsfw: boolean;
}
interface QState {
  context: { label: string; mode: 'radio' | 'list' } | null;
  current: QTrack | null;
  seed: QTrack | null;
  previous: QTrack[];
  list: QTrack[];
  autoplay: QTrack[];
  queue: string[];
}

const queueState = (page: Page) => page.evaluate(() => (window as unknown as { __cyberjukeQueue: () => QState }).__cyberjukeQueue());

/** Wait until autoplay has added tracks, and return the queue. */
async function withAutoplay(page: Page, min = 20): Promise<QState> {
  await expect.poll(async () => (await queueState(page)).autoplay.length, { message: 'autoplay tracks ahead' }).toBeGreaterThanOrEqual(min);
  return queueState(page);
}

/** Wait until a radio has loaded its next songs, list songs of its own (S2, A2), and return the queue. */
async function withMore(page: Page, min = 20): Promise<QState> {
  await expect.poll(async () => (await queueState(page)).list.length, { message: 'the radio\'s songs ahead' }).toBeGreaterThanOrEqual(min);
  return queueState(page);
}

/** From Home: plays a genre's songs (a list) and waits for its suggestions, which load from its first song (A1). */
async function playGenre(page: Page, min = 20): Promise<QState> {
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').nth(5).click();
  await expect(visible(page, 'track-row').nth(3)).toBeVisible();
  await visible(page, 'genre-play-all').click();
  return withAutoplay(page, min);
}

const visible = (page: Page, testid: string) => page.locator(`[data-testid="${testid}"]:visible`);

/** The kind of each row of Up next, top to bottom: played, current, list, autoplay, or the Autoplay row. */
const rowKinds = (page: Page) =>
  page.locator('[data-testid="up-next"] ol > li').evaluateAll((els) => els.map((el) => (el.getAttribute('data-testid') === 'upnext-autoplay' ? 'Autoplay' : el.getAttribute('data-section'))));

/** Runs of the same kind, once each: ['played', 'current', 'list', 'Autoplay', 'autoplay']. */
const runsOf = (kinds: (string | null)[]) => kinds.filter((k, i) => k !== kinds[i - 1]);

/** Like the engine: an artist in common, or a genre word or family in common. */
function alike(a: QTrack, b: QTrack): boolean {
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

test("a Home row starts a radio: Up next is similar Jukebox tracks, the radio's own songs with no Autoplay row (S2)", async ({ page }) => {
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
  expect(q.context?.mode).toBe('radio');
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

  await openUpNext(page);
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"]').first().locator('.row-title')).toHaveText(q.list[0].title);
  await expect(page.getByTestId('upnext-autoplay')).toHaveCount(0);
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]')).toHaveCount(0);
});

test('Up next: autoplay rows reorder like the others, and Remove offers Undo', async ({ page }) => {
  await start(page);
  const q = await playGenre(page);
  await openNowPlaying(page);
  await toListEnd(page);
  await openUpNext(page);
  // The artwork of a suggestion slightly dimmed; the text keeps its theme's contrast.
  const sug = page.locator('[data-testid="upnext-row"][data-section="autoplay"]').first();
  const opacity = (sel: string) => sug.locator(sel).evaluate((el) => Number(getComputedStyle(el).opacity));
  expect(await opacity('.row-art')).toBeLessThan(1);
  expect(await opacity('.row-main')).toBe(1);
  const row = page.locator('[data-testid="upnext-row"][data-section="autoplay"]').nth(1);
  const autoRows = page.locator('[data-testid="upnext-row"][data-section="autoplay"]');
  // ▲/▼: the first can't go up, the last can't go down.
  await expect(autoRows.first().getByTestId('upnext-up')).toBeDisabled();
  await expect(autoRows.last().getByTestId('upnext-down')).toBeDisabled();
  const first = (await autoRows.nth(0).getAttribute('data-track-id'))!;
  const second = (await autoRows.nth(1).getAttribute('data-track-id'))!;
  await autoRows.first().getByTestId('upnext-down').click();
  await expect(autoRows.nth(0)).toHaveAttribute('data-track-id', second);
  await expect(autoRows.nth(1)).toHaveAttribute('data-track-id', first);
  // Still autoplay picks after the move.
  expect((await queueState(page)).autoplay.slice(0, 2).map((t) => t.id)).toEqual([second, first]);
  await page.waitForTimeout(350); // past the double-tap guard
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
  await expect(page.getByTestId('toast').filter({ hasText: 'Removed from queue' })).toHaveCount(1);
  await expect(page.locator(`[data-testid="upnext-row"][data-track-id="${gone}"]`)).toHaveCount(0);
  const t = page.getByTestId('toast').filter({ hasText: 'Removed from queue' });
  await expect(t).toBeVisible();
  await t.getByTestId('toast-action').click();
  // Back where it was: second in autoplay.
  await expect(rows.nth(1)).toHaveAttribute('data-track-id', gone);
});

test('an album shows its suggestions below the Autoplay row from its first song, and plays into them at its end (A1)', async ({ page }) => {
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
  expect((await musicCalls(page)).filter((c) => c[0] === 'radio')).toHaveLength(1);

  await openUpNext(page);
  await expect(page.getByTestId('upnext-autoplay')).toBeVisible();
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]').first().locator('.row-title')).toHaveText(q.autoplay[0].title);
  // List rows can be reordered: Up, Down and Remove, 44x48 and side by side, so the title gets the room.
  const listRow = page.locator('[data-testid="upnext-row"][data-section="list"]').nth(1);
  const [up, down, remove] = await Promise.all(['upnext-up', 'upnext-down', 'upnext-remove'].map((id) => listRow.getByTestId(id).boundingBox()));
  for (const b of [up, down, remove]) {
    expect(b!.width).toBeCloseTo(44, 1);
    expect(b!.height).toBeCloseTo(48, 1);
  }
  expect(Math.round(down!.x - (up!.x + up!.width))).toBe(0);
  expect(Math.round(remove!.x - (down!.x + down!.width))).toBe(0);
  // Jump to the album's last track; Next then plays the first autoplay track.
  const lastRow = page.locator('[data-testid="upnext-row"][data-section="list"]').last();
  await expect(lastRow.locator('.row-title')).toHaveText(titles[7]);
  await closeUpNext(page);
  await toListEnd(page);
  await expect(page.getByTestId('np-title')).toHaveText(titles[7]);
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

test('Play next with nothing playing starts a list with no label (Q3): its suggestion says "Autoplay" (U3)', async ({ page }) => {
  await start(page);
  await visible(page, 'track-more').first().click();
  await page.getByTestId('menu-play-next').click();
  const q = await withAutoplay(page, 5);
  await openNowPlaying(page);
  const from = page.getByTestId('np-from');
  await expect(from).toHaveText('');
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(q.autoplay[0].title);
  await expect(from).toHaveText('Autoplay');
});

test('a tapped suggestion, then Previous: the album songs stay list songs, Now Playing keeps saying "Playing from", and Undo puts each song back', async ({ page }) => {
  const titles = await playAlbum(page);
  // At the third song five are left: suggestions line up after the album.
  await page.getByTestId('np-next').click();
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
  const q = await withAutoplay(page, 5);
  await expect(page.getByTestId('np-from')).toHaveText(/^Playing from /);
  // A tap on the first suggestion plays it; Previous (twice: the first restarts it) goes back.
  await openUpNext(page);
  await page.locator('[data-testid="upnext-row"][data-section="autoplay"] .row-main').first().click();
  await expect(page.getByTestId('np-title')).toHaveText(q.autoplay[0].title);
  await closeUpNext(page);
  await page.getByTestId('np-prev').click();
  await page.getByTestId('np-prev').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
  // The suggestion is next; the album's songs after it stay the album's.
  await openUpNext(page);
  const rows = page.getByTestId('upnext-row');
  await expect(rows.first()).toHaveAttribute('data-track-id', q.autoplay[0].id);
  await expect(rows.first()).toHaveAttribute('data-section', 'autoplay');
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"] .row-title')).toHaveText(titles.slice(3));
  await expect(page.getByTestId('np-from')).toHaveText(/^Playing from /);
  // ✕ then Undo, on the suggestion and on the album's last song: each comes back as it was, where it was.
  const order = await rows.evaluateAll((els) => els.map((el) => `${el.getAttribute('data-track-id')}:${el.getAttribute('data-section')}`));
  for (const row of [rows.first(), page.locator('[data-testid="upnext-row"][data-section="list"]').last()]) {
    await page.waitForTimeout(350); // past the double-tap guard
    await row.getByTestId('upnext-remove').click();
    await expect(rows).toHaveCount(order.length - 1);
    await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByTestId('toast-action').click();
    await expect.poll(() => rows.evaluateAll((els) => els.map((el) => `${el.getAttribute('data-track-id')}:${el.getAttribute('data-section')}`))).toEqual(order);
  }
});

test('after Previous from a tapped suggestion, the Autoplay row comes after the last album song: no list song sits under it (D8)', async ({ page }) => {
  const titles = await playAlbum(page);
  await page.getByTestId('np-next').click();
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
  const q = await withAutoplay(page, 5);
  await openUpNext(page);
  await page.locator('[data-testid="upnext-row"][data-section="autoplay"] .row-main').first().click();
  await expect(page.getByTestId('np-title')).toHaveText(q.autoplay[0].title);
  await closeUpNext(page);
  for (let k = 0; k < 2; k++) await page.getByTestId('np-prev').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
  await openUpNext(page);
  // The suggestion shows first, with no heading; the album's songs, then the Autoplay row and the other suggestions.
  expect(runsOf(await rowKinds(page))).toEqual(['played', 'current', 'autoplay', 'list', 'Autoplay', 'autoplay']);
  await expect(page.getByTestId('upnext-autoplay').locator('xpath=following-sibling::li[@data-section="list"]')).toHaveCount(0);
  await expect(page.getByTestId('upnext-autoplay').locator('xpath=preceding-sibling::li[1]')).toHaveAttribute('data-section', 'list');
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
  expect(q.context?.mode).toBe('radio');
  expect(q.autoplay).toEqual([]);
  expect(q.seed?.source).toBe('ytmusic');
  expect(q.list.every((t) => t.source === 'ytmusic')).toBe(true);
  const seedYt = q.seed!.id.replace(/^ytm:/, '');
  const radios = async () => (await musicCalls(page)).filter((c) => c[0] === 'radio').map((c) => c.slice(1));
  expect(await radios()).toEqual([[seedYt, null]]);

  // A tap on one of them plays it, the ones it jumped over played; near their end the radio's next page follows.
  await openUpNext(page);
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  await rows.nth(3).locator('.row-main').click();
  await expect(page.getByTestId('np-title')).toHaveText(q.list[3].title);
  await expect(page.getByTestId('upnext-autoplay')).toHaveCount(0);
  await closeUpNext(page);
  while ((await radios()).length < 2) {
    const t = (await page.getByTestId('np-title').textContent())!;
    await page.getByTestId('np-next').click();
    await expect(page.getByTestId('np-title')).not.toHaveText(t);
  }
  expect((await radios())[1][0]).toBe(seedYt);
});

test("a new list replaces the whole queue, songs you added too; then the radio's songs follow (S1, S2)", async ({ page }) => {
  await start(page);
  const titles = (await visible(page, 'track-title').allTextContents()).map((t) => t.trim());
  await visible(page, 'track-play').first().click();
  await expect(page.getByTestId('mini-title')).toHaveText(titles[0]);
  await queueRow(page, 3);
  await queueRow(page, 4);
  // A new radio from another row.
  await visible(page, 'track-play').nth(6).click();
  await expect(page.getByTestId('mini-title')).toHaveText(titles[6]);

  // S1: starting anything replaces the whole queue, including songs you added: the new radio's
  // songs are similar picks, not the two added in that order.
  const q = await withMore(page);
  expect(q.seed?.title).toBe(titles[6]);
  expect(q.list.slice(0, 2).map((t) => t.title)).not.toEqual([titles[3], titles[4]]);
  expect(q.list.every((t) => t.source === 'jukebox')).toBe(true);

  await openUpNext(page);
  await expect(page.getByTestId('upnext-row').nth(0)).toHaveAttribute('data-section', 'list');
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
  await openUpNext(page);
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]')).toHaveCount(0);
  expect((await expectStable(() => queueState(page), 1500)).autoplay).toEqual([]);

  // Next moves on, and so it does under Repeat one (R3).
  const listRows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const ahead = (await listRows.locator('.row-title').allTextContents()).map((t) => t.trim());
  await closeUpNext(page);
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(ahead[0]);
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'one');
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(ahead[1]);

  // Undo of a removed song puts it back, repeat or not.
  await openUpNext(page);
  const gone = (await listRows.first().getAttribute('data-track-id'))!;
  await listRows.first().getByTestId('upnext-remove').click();
  await expect(page.locator(`[data-testid="upnext-row"][data-track-id="${gone}"]`)).toHaveCount(0);
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByTestId('toast-action').click();
  await expect(listRows.first()).toHaveAttribute('data-track-id', gone);
});

test('Repeat all on a list with a song you added: the added song stays, the suggestions go (R2)', async ({ page }) => {
  await start(page);
  const q = await playGenre(page);
  await queueRow(page, 0);
  await openUpNext(page);
  const listRows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  // Q2: the added song goes after the list, before the suggestions.
  await expect(listRows).toHaveCount(q.list.length + 1);
  await closeUpNext(page);
  const repeat = page.getByTestId('np-repeat');
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'all');
  await openUpNext(page);
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]')).toHaveCount(0);
  expect((await expectStable(() => queueState(page), 1500)).autoplay).toEqual([]);
  await expect(listRows).toHaveCount(q.list.length + 1);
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
  // D11: an endless queue with nothing ahead says how to line a song up.
  await openUpNext(page);
  await expect(page.getByTestId('upnext-empty')).toHaveText('Nothing queued. ⋯ → Play next plays a song next.');
  await closeUpNext(page);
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
  await expect.poll(async () => (await queueState(page)).context?.mode).toBe('radio');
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
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').nth(6).click();
  await visible(page, 'genre-play-all').click();
  await openNowPlaying(page);
  await expect(repeat).toHaveAttribute('data-mode', 'all');
  const first = (await page.getByTestId('np-title').textContent())!.trim();
  await toListEnd(page);
  expect((await expectStable(() => queueState(page), 1500)).autoplay).toEqual([]);
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(first);
});

test("Repeat one at a list's end: Next is off, as on the notification; Repeat all goes round", async ({ page }) => {
  await start(page);
  await openSettings(page);
  await page.getByTestId('autoplay-toggle').click();
  await expect(page.getByTestId('autoplay-toggle')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').nth(5).click();
  await visible(page, 'genre-play-all').click();
  await openNowPlaying(page);
  const first = (await page.getByTestId('np-title').textContent())!.trim();
  await toListEnd(page);
  expect((await queueState(page)).autoplay).toEqual([]);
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
  let q: QState;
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
  await openUpNext(page);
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

test('With Autoplay off, a Home song still plays as its radio (S2, A3)', async ({ page }) => {
  await start(page);
  await openSettings(page);
  await page.getByTestId('autoplay-toggle').click();
  await expect(page.getByTestId('autoplay-toggle')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('tab-home').click();
  const title = (await visible(page, 'track-title').nth(2).textContent())!.trim();
  await visible(page, 'track-play').nth(2).click();
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  const q = await withMore(page);
  expect(q.context?.mode).toBe('radio');
  expect(q.seed?.title).toBe(title);
  expect(q.autoplay).toEqual([]);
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
  expect((await musicCalls(page)).filter((c) => c[0] === 'radio')).toHaveLength(0);
  await expect(page.getByTestId('np-next')).toBeDisabled();
  await openUpNext(page);
  await expect(page.getByTestId('upnext-row')).toHaveCount(0);
  // D11: the switch says OFF; no line under it.
  await expect(page.getByTestId('upnext-autoplay-toggle')).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('up-next').getByText('Autoplay is off.')).toHaveCount(0);
  await expect(page.getByTestId('upnext-empty')).toHaveCount(0);
});

test("offline, Up next's rows that can't play are dimmed, as in every list", async ({ page, backend }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page);
  await openUpNext(page);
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
  await openUpNext(page);
  const titles = page.locator('[data-testid="upnext-row"][data-section="autoplay"] .row-title');
  const before = (await titles.allTextContents()).map((t) => t.trim());
  expect(before.length).toBeGreaterThan(5);
  // SH1: only list songs are shuffled; autoplay songs follow in their order.
  for (const on of ['true', 'false']) {
    await closeUpNext(page);
    await page.getByTestId('np-shuffle').click();
    await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', on);
    await openUpNext(page);
    expect(await expectStable(async () => (await titles.allTextContents()).map((t) => t.trim()), 400)).toEqual(before);
  }
});

test('Add to queue says "Added to queue" and goes before the suggestions, in the order added (Q2)', async ({ page }) => {
  await start(page);
  const before = await playGenre(page);
  const titles = (await visible(page, 'track-title').allTextContents()).map((t) => t.trim());
  const added = () => page.getByTestId('toast').last();
  await queueRow(page, 2);
  await expect(added()).toHaveText('Added to queue');
  // A second one goes after the first, still before the suggestions.
  await queueRow(page, 3);
  await expect(added()).toHaveText('Added to queue');
  const q = await queueState(page);
  const n = before.list.length;
  expect(q.list.slice(n).map((t) => t.title)).toEqual([titles[2], titles[3]]);
  await openUpNext(page);
  const rows = page.getByTestId('upnext-row');
  await expect(rows.nth(n).locator('.row-title')).toHaveText(titles[2]);
  await expect(rows.nth(n + 1).locator('.row-title')).toHaveText(titles[3]);
  await expect(rows.nth(n + 2)).toHaveAttribute('data-section', 'autoplay');
});

test("a track started before the Jukebox catalog has loaded still gets its radio's songs once it does (A2)", async ({ page }) => {
  // The catalog (300-row pages) waits until let through; the Home feed loads as usual.
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route(/firestore\.googleapis\.com\/.*:runQuery/, async (route) => {
    const q = route.request().method() === 'POST' ? JSON.parse(route.request().postData() ?? '{}').structuredQuery : null;
    if (q?.limit === 300) await held;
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

test("Up next is one list: played songs, the playing song, what's next, then Autoplay", async ({ page }) => {
  const titles = await playAlbum(page);
  for (let k = 1; k <= 2; k++) {
    await page.getByTestId('np-next').click();
    await expect(page.getByTestId('np-title')).toHaveText(titles[k]);
  }
  await withAutoplay(page, 5);
  await openUpNext(page);
  await expect(page.getByTestId('upnext-played').locator('.row-title')).toHaveText(titles.slice(0, 2));
  await expect(page.getByTestId('upnext-current').locator('.row-title')).toHaveText(titles[2]);
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"] .row-title')).toHaveText(titles.slice(3));
  expect(runsOf(await rowKinds(page))).toEqual(['played', 'current', 'list', 'Autoplay', 'autoplay']);
  // The played rows dimmed, the playing one highlighted, with no label over it; none of the old headings.
  const color = (l: Locator) => l.evaluate((el) => getComputedStyle(el).color);
  const listTitle = page.locator('[data-testid="upnext-row"][data-section="list"] .row-title').first();
  expect(await color(page.getByTestId('upnext-played').first().locator('.row-title'))).not.toBe(await color(listTitle));
  expect(await color(page.getByTestId('upnext-current').locator('.row-title'))).not.toBe(await color(listTitle));
  // D16: the playing row is outlined, with nothing behind its text.
  const style = (l: Locator) => l.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, shadow: getComputedStyle(el).boxShadow }));
  const playing = await style(page.getByTestId('upnext-current'));
  const other = await style(page.locator('[data-testid="upnext-row"][data-section="list"]').first());
  expect(playing.bg).toBe(other.bg);
  expect(playing.shadow).toMatch(/inset/);
  expect(other.shadow).toBe('none');
  // The playing one is marked as in every list: current, with the visualiser on its art.
  await expect(page.getByTestId('upnext-current').locator('[aria-current="true"]')).toHaveCount(1);
  await expect(page.getByTestId('upnext-current').locator('.row-art-badge')).toBeVisible();
  // TalkBack hears which row plays, as the other rows say ", played" or ", autoplay" (a role-less row has no name: its text is read).
  const artist = (await page.getByTestId('upnext-current').locator('.row-artist').textContent())!.trim();
  expect(await page.getByTestId('upnext-current').ariaSnapshot()).toBe(`- listitem: ${titles[2]} ${artist} , playing`);
  await expect(page.getByTestId('upnext-autoplay')).toHaveText(/^Autoplay/);
  await expect(page.getByTestId('upnext-title')).toHaveText(/^Playing from \S/);
  const sheet = page.getByTestId('upnext-sheet');
  for (const gone of ['Next from', 'Queued by you', 'Now playing', 'similar to', 'Shuffled', 'up next']) await expect(sheet.getByText(gone)).toHaveCount(0);
  await expect(page.getByTestId('upnext-played-fold')).toHaveCount(0);
  // A played one plays again from there: what was after it is ahead again.
  await page.getByTestId('upnext-played').first().locator('.row-main').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[0]);
  await expect(page.getByTestId('upnext-played')).toHaveCount(0);
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"] .row-title')).toHaveText(titles.slice(1));
  // At the last song with Repeat all, the top it repeats from is there: the list's first song, played.
  await closeUpNext(page);
  await toListEnd(page);
  const repeat = page.getByTestId('np-repeat');
  while ((await repeat.getAttribute('data-mode')) !== 'all') await repeat.click();
  await openUpNext(page);
  await expect(page.getByTestId('upnext-played').first().locator('.row-title')).toHaveText(titles[0]);
  await expect(page.getByTestId('upnext-current').locator('.row-title')).toHaveText(titles.at(-1)!);
});

test('opening Up next scrolls the playing song into view; Back closes it and Now Playing is as it was', async ({ page }) => {
  await start(page);
  await playGenre(page);
  await openNowPlaying(page);
  const title = (await page.getByTestId('np-title').textContent())!.trim();
  // Now Playing has the player only: Up next is behind its button, below the controls.
  await expect(page.getByTestId('up-next')).toHaveCount(0);
  const controls = await page.locator('.np-controls').boundingBox();
  const button = page.getByTestId('np-upnext');
  expect((await button.boundingBox())!.y).toBeGreaterThan(controls!.y + controls!.height - 1);
  await openUpNext(page);
  // Opened at once: no slide.
  await expect(page.getByTestId('upnext-sheet')).toHaveCSS('transform', 'none');
  const current = page.getByTestId('upnext-current');
  await expect(current).toBeInViewport();
  // A tap far down plays that song: the ones before it are history, above it.
  await page.locator('[data-testid="upnext-row"][data-section="list"]').nth(14).locator('.row-main').click();
  await expect(page.getByTestId('upnext-played')).toHaveCount(15);
  const playing = (await current.locator('.row-title').textContent())!.trim();
  await expect(page.getByTestId('np-title')).toHaveText(playing);
  // Android Back closes it, and focus goes back to the button that opened it.
  await androidBack(page);
  await expect(page.getByTestId('upnext-sheet')).toBeHidden();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  await expect(button).toBeFocused();
  const npTop = await page.locator('.np-scroll').evaluate((el) => el.scrollTop);
  // Opened again: the playing song at the top of the list, whole, the played songs above it, out of view.
  await openUpNext(page);
  await expect(current).toBeInViewport();
  const rowAt = () => current.evaluate((r) => r.getBoundingClientRect().top - r.closest('[data-testid="up-next"]')!.getBoundingClientRect().top);
  await expectStable(rowAt, 300);
  expect(Math.abs(await rowAt())).toBeLessThan(2);
  await expect(page.getByTestId('upnext-played').first()).not.toBeInViewport();
  expect(await page.getByTestId('up-next').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect(page.getByTestId('upnext-current').locator('.row-main')).toBeFocused();
  // Its ✕ closes it too; Now Playing hasn't moved.
  await closeUpNext(page);
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  expect(await page.locator('.np-scroll').evaluate((el) => el.scrollTop)).toBe(npTop);
  await expect(page.getByTestId('np-title')).not.toHaveText(title);
  // Back closes Now Playing next.
  await androidBack(page);
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
});

test("the Autoplay row's switch is the Autoplay setting: off removes the suggestions, on brings them back", async ({ page }) => {
  await playAlbum(page);
  await withAutoplay(page, 5);
  await openUpNext(page);
  const toggle = page.getByTestId('upnext-autoplay-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(toggle).toHaveAccessibleName('Autoplay');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]')).toHaveCount(0);
  expect((await queueState(page)).autoplay).toEqual([]);
  // The row stays, its switch off, at the end of the list.
  expect((await rowKinds(page)).at(-1)).toBe('Autoplay');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByTestId('tab-home').click();
  await openSettings(page);
  await expect(page.getByTestId('autoplay-toggle')).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('autoplay-toggle').click();
  await withAutoplay(page, 5);
  await openUpNext(page);
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]').first()).toBeVisible();
});

test('a list longer than the 50 rows Up next holds ends them with "…and N more", and no Autoplay row until its end is in view (D9)', async ({ page }) => {
  await start(page);
  // A genre of 42 songs, its suggestions, then 12 more songs added from Home: 53 of the list ahead.
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').nth(1).click();
  await expect(visible(page, 'track-row').first()).toBeVisible();
  await visible(page, 'genre-play-all').click();
  expect((await withAutoplay(page, 5)).list).toHaveLength(41);
  await page.getByTestId('tab-home').click();
  for (let i = 0; i < 12; i++) await queueRow(page, i);
  const q = await queueState(page);
  expect(q.list).toHaveLength(50);
  const more = q.queue.length - q.previous.length - 1 - 50;
  expect(more).toBeGreaterThan(2);
  await openUpNext(page);
  await expect(page.getByTestId('upnext-row')).toHaveCount(50);
  await expect(page.getByTestId('upnext-autoplay')).toHaveCount(0);
  await expect(page.getByTestId('upnext-more')).toHaveText(`…and ${more} more`);
  // Four songs on, the list's end is in view (49 of it, then a suggestion): the Autoplay row is back, and the count goes.
  await closeUpNext(page);
  for (let k = 0; k < 4; k++) await page.getByTestId('np-next').click();
  await expect.poll(async () => (await queueState(page)).autoplay.length).toBeGreaterThan(0);
  await openUpNext(page);
  await expect(page.getByTestId('upnext-autoplay')).toHaveCount(1);
  await expect(page.getByTestId('upnext-more')).toHaveCount(0);
});

test('from the keyboard (or TalkBack), the Autoplay switch keeps focus as it turns off and on', async ({ page }) => {
  await playAlbum(page);
  await withAutoplay(page, 5);
  await openUpNext(page);
  const toggle = page.getByTestId('upnext-autoplay-toggle');
  await toggle.focus();
  for (const on of ['false', 'true']) {
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-checked', on);
    await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]').first()).toBeAttached({ attached: on === 'true' });
    await expect(toggle).toBeFocused();
  }
});

test('a suggestion added with Add to queue or Play next joins the list, with no "Next from" heading (Q1, Q2)', async ({ page }) => {
  await playAlbum(page);
  const q = await withAutoplay(page, 5);
  await openUpNext(page);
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
  // Add to queue: right above the Autoplay row, a list song now.
  await hold(row(q.autoplay[1].id));
  await menu.getByTestId('menu-add-queue').click();
  await expect(menu).toBeHidden();
  await expect(page.getByTestId('upnext-autoplay').locator('xpath=preceding-sibling::li[1]')).toHaveAttribute('data-track-id', q.autoplay[1].id);
  await expect(row(q.autoplay[1].id)).toHaveAttribute('data-section', 'list');
  // Play next: right after the playing song.
  await hold(row(q.autoplay[2].id));
  await menu.getByTestId('menu-play-next').click();
  await expect(menu).toBeHidden();
  await expect(page.getByTestId('upnext-current').locator('xpath=following-sibling::li[1]')).toHaveAttribute('data-track-id', q.autoplay[2].id);
  await expect(row(q.autoplay[2].id)).toHaveAttribute('data-section', 'list');
  await expect(page.getByText('Next from')).toHaveCount(0);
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
  const list = page.locator('[data-testid="upnext-row"][data-section="list"] .row-title');
  await openUpNext(page);
  await expect(list).toHaveText(titles.slice(3));
  await closeUpNext(page);
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  await expect(title).toHaveText(titles[2]);
  // SH1: the playing song goes to the top; every other album song, the played ones too, is mixed in after it.
  await openUpNext(page);
  await expect(page.getByTestId('upnext-played')).toHaveCount(0);
  await expect(list).toHaveCount(titles.length - 1);
  expect((await list.allTextContents()).map((s) => s.trim()).sort()).toEqual([...titles.slice(0, 2), ...titles.slice(3)].sort());
});

test('History is every song before the playing one: those before the one tapped, none right after shuffle on, the list order again after shuffle off (S1, SH1, SH2)', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').nth(5).click();
  // The 4th song of the genre: the three before it are history (S1).
  await visible(page, 'track-play').nth(3).click();
  await openNowPlaying(page);
  const ids = (q: QState) => [...q.previous, q.current, ...q.list].map((t) => t?.id);
  const order = ids(await queueState(page));
  const played = page.getByTestId('upnext-played');
  const history = async (n: number) => {
    await openUpNext(page);
    await expect(played).toHaveCount(n);
    await closeUpNext(page);
  };
  await history(3);
  const first = (await page.getByTestId('np-title').textContent())!.trim();
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).not.toHaveText(first);
  await history(4);
  // Shuffle on: the playing song at the top, nothing behind it (SH1); one more, and that one is history.
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  await history(0);
  const second = (await page.getByTestId('np-title').textContent())!.trim();
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).not.toHaveText(second);
  await history(1);
  // Shuffle off: the list order again, from the playing song's place in it (SH2).
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => ids(await queueState(page))).toEqual(order);
});

test('a tap further down the queue plays that song now; the ones it jumped over become history (J1)', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').nth(5).click();
  await visible(page, 'genre-play-all').click();
  await openUpNext(page);
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"] .row-title');
  const ahead = (await rows.allTextContents()).map((t) => t.trim());
  await page.locator('[data-testid="upnext-row"][data-section="list"] .row-main').nth(2).click();
  await expect(page.getByTestId('np-title')).toHaveText(ahead[2]);
  // Every row stays where it is: the first song and the two jumped over are history now.
  await expect(rows.first()).toHaveText(ahead[3]);
  await expect(page.getByTestId('upnext-played')).toHaveCount(3);
  await expect(page.getByTestId('upnext-played').locator('.row-title').nth(1)).toHaveText(ahead[0]);
  await expect(page.getByTestId('upnext-played').locator('.row-title').nth(2)).toHaveText(ahead[1]);
});

test('a long press on a queue row opens its menu, as in every list, and plays nothing', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').nth(5).click();
  await visible(page, 'genre-play-all').click();
  await openUpNext(page);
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

test('played songs get ✕ with Undo and no arrows; ↑ ↓ work while shuffled (J2, J3)', async ({ page }) => {
  await start(page);
  await playGenre(page);
  await openNowPlaying(page);
  const t = [(await page.getByTestId('np-title').textContent())!.trim()];
  for (let k = 0; k < 2; k++) {
    await page.getByTestId('np-next').click();
    await expect(page.getByTestId('np-title')).not.toHaveText(t[k]);
    t.push((await page.getByTestId('np-title').textContent())!.trim());
  }
  await openUpNext(page);
  const played = page.getByTestId('upnext-played');
  const titles = played.locator('.row-title');
  await expect(titles).toHaveText(t.slice(0, 2));
  await expect(page.getByRole('button', { name: `Play ${t[1]}, played` })).toBeVisible();
  await expect(played.getByTestId('upnext-up')).toHaveCount(0);
  await expect(played.getByTestId('upnext-down')).toHaveCount(0);
  // ✕ offers Undo, which puts it back where it was.
  await page.getByRole('button', { name: `Remove ${t[0]} from queue` }).click();
  await expect(titles).toHaveText([t[1]]);
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByRole('button', { name: 'Undo' }).click();
  await expect(titles).toHaveText(t.slice(0, 2));
  // Shuffled, every upcoming row still moves.
  await closeUpNext(page);
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  await openUpNext(page);
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  await expect(rows.first().getByTestId('upnext-up')).toBeDisabled();
  const [first, second] = [await rows.nth(0).getAttribute('data-track-id'), await rows.nth(1).getAttribute('data-track-id')];
  await rows.first().getByTestId('upnext-down').click();
  await expect(rows.nth(0)).toHaveAttribute('data-track-id', second!);
  await expect(rows.nth(1)).toHaveAttribute('data-track-id', first!);
  expect((await queueState(page)).list.slice(0, 2).map((x) => x.id)).toEqual([second, first]);
  await page.waitForTimeout(350); // past the double-tap guard
  await rows.nth(1).getByTestId('upnext-up').click();
  await expect(rows.nth(0)).toHaveAttribute('data-track-id', first!);
});

test('held on any Up next row, a song offers Remove from queue too; elsewhere only Play next and Add to queue; Undo puts it back', async ({ page }) => {
  await start(page);
  await playGenre(page);
  await queueRow(page, 2);
  const addedTitle = (await visible(page, 'track-title').nth(2).textContent())!.trim();
  const menu = page.getByTestId('track-menu');
  // On its page the same song's menu only adds (a row there is no place in the queue).
  await visible(page, 'track-more').nth(2).click();
  await expect(menu.getByTestId('menu-play-next')).toBeVisible();
  await expect(menu.getByTestId('menu-add-queue')).toBeVisible();
  await expect(menu.getByTestId('menu-remove-queue')).toHaveCount(0);
  await page.locator('.sheet-cancel button').click();
  await expect(menu).toBeHidden();
  await openUpNext(page);
  const cdp = await page.context().newCDPSession(page);
  const hold = async (row: Locator) => {
    await row.scrollIntoViewIfNeeded();
    const b = (await row.locator('.row-main').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
    await expect(menu).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  // A suggestion in the queue (U3): Remove from queue, with Play next and Add to queue still there (they move it, Q1, Q2).
  await hold(page.locator('[data-testid="upnext-row"][data-section="autoplay"]').first());
  await expect(menu.getByTestId('menu-remove-queue')).toBeVisible();
  await expect(menu.getByTestId('menu-play-next')).toBeVisible();
  await expect(menu.getByTestId('menu-add-queue')).toBeVisible();
  await page.locator('.sheet-cancel button').click();
  await expect(menu).toBeHidden();
  // The added song's row, a list row at the list's end (Q2): Remove from queue.
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const n = await rows.count();
  const row = rows.last();
  await expect(row.locator('.row-title')).toHaveText(addedTitle);
  await hold(row);
  await menu.getByTestId('menu-remove-queue').click();
  await expect(rows).toHaveCount(n - 1);
  // Focus stays in Up next (TalkBack keeps its place), not back at the top of the page.
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('.upnext-sheet') != null)).toBe(true);
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByTestId('toast-action').click();
  await expect(rows).toHaveCount(n);
  await expect(row.locator('.row-title')).toHaveText(addedTitle);
  // A played song's row: Remove from queue too, beside Play next and Add to queue.
  await closeUpNext(page);
  await page.getByTestId('np-next').click();
  await openUpNext(page);
  await hold(page.getByTestId('upnext-played').first());
  await cdp.detach();
  await expect(menu.getByTestId('menu-remove-queue')).toBeVisible();
  await expect(menu.getByTestId('menu-play-next')).toBeVisible();
  await expect(menu.getByTestId('menu-add-queue')).toBeVisible();
});

test('held, the playing row offers Remove from queue too: the next song plays, and Undo plays it again where it was (U3, J2)', async ({ page }) => {
  await start(page);
  const q = await playGenre(page);
  await openUpNext(page);
  const current = page.getByTestId('upnext-current');
  const title = current.locator('.row-title');
  await expect(title).toHaveText(q.current!.title);
  const menu = page.getByTestId('track-menu');
  const cdp = await page.context().newCDPSession(page);
  const hold = async () => {
    const b = (await current.locator('.row-main').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
    await expect(menu).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await hold();
  await menu.getByTestId('menu-remove-queue').click();
  // The next one plays (J2), and focus stays in Up next.
  await expect(title).toHaveText(q.list[0].title);
  await expect(current.locator('.bars')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest('.upnext-sheet') != null)).toBe(true);
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByTestId('toast-action').click();
  // Back where it was and playing again, the rest after it as before.
  await expect(title).toHaveText(q.current!.title);
  await expect(current.locator('.bars')).toBeVisible();
  expect((await queueState(page)).queue).toEqual(q.queue);
  // Held again, it ends while the menu is open: the menu goes, rather than remove a played song.
  await hold();
  await cdp.detach();
  await fakeYt(page, 'end');
  await expect(title).toHaveText(q.list[0].title);
  await expect(menu).toBeHidden();
  expect((await queueState(page)).queue).toEqual(q.queue);
});

test('held, the only song in the queue offers no Remove from queue: the queue is never emptied that way (D14)', async ({ page }) => {
  await seedStorage(page, { [SETTINGS_KEY]: { autoplay: false } });
  await start(page);
  // Play next with nothing playing starts a list of that song alone (Q3), with no suggestions after it.
  await visible(page, 'track-more').first().click();
  await page.getByTestId('menu-play-next').click();
  await openUpNext(page);
  await expect(page.locator('[data-testid="up-next"] ol > li')).toHaveCount(2); // the song and the Autoplay row
  const b = (await page.getByTestId('upnext-current').locator('.row-main').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
  const menu = page.getByTestId('track-menu');
  await expect(menu).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(menu.getByTestId('menu-play-next')).toBeVisible();
  await expect(menu.getByTestId('menu-remove-queue')).toHaveCount(0);
});

test('after ⋯ → Play next or Remove from queue on an Up next row, focus stays in Up next', async ({ page }) => {
  await start(page);
  await playGenre(page);
  await openUpNext(page);
  const menu = page.getByTestId('track-menu');
  const cdp = await page.context().newCDPSession(page);
  const inSheet = () => page.evaluate(() => document.activeElement?.closest('.upnext-sheet') != null);
  for (const action of ['menu-play-next', 'menu-remove-queue']) {
    const row = page.locator('[data-testid="upnext-row"][data-section="list"]').nth(3);
    await row.scrollIntoViewIfNeeded();
    // The row has focus (TalkBack is on it) when it's held; Play next and Remove both re-render it.
    await row.locator('.row-main').focus();
    const b = (await row.locator('.row-main').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
    await expect(menu).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await menu.getByTestId(action).click();
    await expect(menu).toBeHidden();
    await expect.poll(inSheet, { message: action }).toBe(true);
  }
  await cdp.detach();
});

test("Up next goes with Now Playing: ⋯ → an artist's page from a row, and Now Playing opens again without it", async ({ page }) => {
  await start(page);
  await playGenre(page);
  await openUpNext(page);
  const row = page.locator('[data-testid="upnext-row"][data-section="list"]').nth(1);
  const b = (await row.locator('.row-main').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
  const menu = page.getByTestId('track-menu');
  await expect(menu).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await menu.getByTestId('menu-more-by').first().click();
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await expect(page.getByTestId('upnext-sheet')).toBeHidden();
  await openNowPlaying(page);
  await expect(page.getByTestId('upnext-sheet')).toBeHidden();
  await expect(page.getByTestId('np-upnext')).toBeVisible();
});

test('a held list row that starts playing while its menu is open: the menu closes, nothing is removed', async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  const q = await withMore(page);
  const nextTitle = q.list[0].title;
  await openUpNext(page);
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
  await expect(page.getByTestId('toast').filter({ hasText: 'Removed from queue' })).toHaveCount(0);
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
    await openUpNext(page);
    await expect(autoRows(page).nth(9)).toBeVisible();
    const id = (await autoRows(page).nth(0).getAttribute('data-track-id'))!;
    await autoRows(page).nth(0).getByTestId('upnext-down').click();
    await expect(glowing(page)).toHaveCount(1);
    await expect(glowing(page)).toHaveAttribute('data-track-id', id);
    await expect(autoRows(page).nth(1)).toHaveAttribute('data-track-id', id);
    await expect(page.getByTestId('upnext-moved')).toHaveText(/^Moved to 2 of \d+$/);
    // The glow goes after about 1.5 s.
    await expect(glowing(page)).toHaveCount(0, { timeout: 3000 });
  });

  test('moves in quick succession: only the latest glows, the one before stops at once, and each glow starts from the top', async ({ page }) => {
    await start(page);
    await page.getByTestId('track-play').first().click();
    await withMore(page, 12);
    await openUpNext(page);
    await expect(autoRows(page).nth(11)).toBeVisible();
    await watchGlow(page);
    // Twelve quick moves, different rows and the same row twice, up and down, no waiting between.
    const plan: [number, 'upnext-up' | 'upnext-down'][] = [[0, 'upnext-down'], [3, 'upnext-up'], [5, 'upnext-down'], [6, 'upnext-down'], [7, 'upnext-up'], [2, 'upnext-down'], [3, 'upnext-down'], [9, 'upnext-up'], [8, 'upnext-up'], [4, 'upnext-down'], [1, 'upnext-up'], [10, 'upnext-down']];
    let last = '';
    for (const [row, button] of plan) {
      last = (await autoRows(page).nth(row).getAttribute('data-track-id'))!;
      await autoRows(page).nth(row).getByTestId(button).click();
    }
    await expect(glowing(page)).toHaveCount(1);
    await expect(glowing(page)).toHaveAttribute('data-track-id', last);
    // Never two at once, in any frame of the burst.
    expect(await glowMax(page)).toBe(1);
    // A glow taken over mid-fade starts over: move again 0.7 s into a fade.
    await page.waitForTimeout(700);
    const again = (await autoRows(page).nth(4).getAttribute('data-track-id'))!;
    const before = await now(page);
    await autoRows(page).nth(4).getByTestId('upnext-down').click();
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
  await openUpNext(page);
  const auto = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const glowing = page.locator('[data-testid="up-next"] .row.moved');
  await expect(auto.nth(9)).toBeVisible();
  const id = (await auto.nth(2).getAttribute('data-track-id'))!;
  await auto.nth(2).getByTestId('upnext-remove').click();
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByTestId('toast-action').click();
  await expect(auto.nth(2)).toHaveAttribute('data-track-id', id);
  await expect(glowing).toHaveCount(1);
  await expect(glowing).toHaveAttribute('data-track-id', id);
  await expect(page.getByTestId('upnext-moved')).toHaveText(/^Back at 3 of \d+$/);
  // A move straight after: only the moved song glows now.
  await page.waitForTimeout(350); // past the removal's guard
  const other = (await auto.nth(5).getAttribute('data-track-id'))!;
  await auto.nth(5).getByTestId('upnext-down').click();
  await expect(glowing).toHaveCount(1);
  await expect(glowing).toHaveAttribute('data-track-id', other);
  await expect(glowing).toHaveCount(0, { timeout: 3000 });
});
