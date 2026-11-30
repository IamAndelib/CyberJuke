import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { expectStable, fakeYt, musicCalls, openNowPlaying, openSearch, openSettings, seedStorage, setOffline, SETTINGS_KEY, start, toListEnd } from '../helpers';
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
  queued: QTrack[];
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

  await openNowPlaying(page);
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
  // ▲/▼ within the section: the first can't go up, the last can't go down.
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
  expect((await musicCalls(page)).filter((c) => c[0] === 'radio')).toHaveLength(1);

  await openNowPlaying(page);
  // Just "Autoplay" (U3), as Now Playing says while one plays.
  await expect(page.getByTestId('upnext-autoplay-label')).toHaveText('Autoplay');
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]').first().locator('.row-title')).toHaveText(q.autoplay[0].title);
  await expect(page.getByTestId('upnext-list-label')).toContainText('Next from:');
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
  await toListEnd(page);
  await expect(page.getByTestId('np-title')).toHaveText(titles[7]);
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"]')).toHaveCount(0);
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

test('a tapped suggestion, then Previous: the album songs stay under the album, Now Playing keeps saying "Playing from", and Undo puts each song back', async ({ page }) => {
  const titles = await playAlbum(page);
  // At the third song five are left: suggestions line up after the album.
  await page.getByTestId('np-next').click();
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
  const q = await withAutoplay(page, 5);
  await expect(page.getByTestId('np-from')).toHaveText(/^Playing from /);
  // A tap on the first suggestion plays it; Previous (twice: the first restarts it) goes back.
  await page.locator('[data-testid="upnext-row"][data-section="autoplay"] .row-main').first().click();
  await expect(page.getByTestId('np-title')).toHaveText(q.autoplay[0].title);
  await page.getByTestId('np-prev').click();
  await page.getByTestId('np-prev').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[2]);
  // The suggestion is next, under its own heading; the album's songs after it stay the album's.
  const rows = page.getByTestId('upnext-row');
  await expect(rows.first()).toHaveAttribute('data-track-id', q.autoplay[0].id);
  await expect(rows.first()).toHaveAttribute('data-section', 'autoplay');
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"] .row-title')).toHaveText(titles.slice(3));
  await expect(page.getByTestId('upnext-list-label')).toHaveCount(1);
  await expect(page.getByTestId('upnext-autoplay-label')).toHaveCount(2);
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
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByTestId('toast-action').click();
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
  await expect(page.getByTestId('upnext-title')).toHaveText('Queue · Repeat song');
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
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"]')).toHaveCount(0);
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
  await expect(page.locator('[data-testid="upnext-row"]')).toHaveCount(0);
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
  await expect(page.getByTestId('upnext-row')).toHaveCount(0);
  await expect(page.getByTestId('up-next')).toContainText('Autoplay is off. ⋯ → Add to queue plays a track next.');
  expect((await musicCalls(page)).filter((c) => c[0] === 'radio')).toHaveLength(0);
  await expect(page.getByTestId('np-next')).toBeDisabled();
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

test('with shuffle on, the queue reads "Queue · Shuffled" and still says how many are next', async ({ page }) => {
  await start(page);
  await visible(page, 'track-play').first().click();
  await withMore(page);
  await openNowPlaying(page);
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  const head = page.getByTestId('up-next').locator('.section-head');
  await expect(head).toContainText(/\d+ up next/);
  await expect(page.getByTestId('upnext-title')).toHaveText('Queue · Shuffled');
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('upnext-title')).toHaveText('Queue');
});

test('Shuffle and Repeat both show beside "Queue", whole, and never run into the count, on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await start(page);
  // A list: Repeat all keeps its songs (a radio's suggestions would go, R2).
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').nth(5).click();
  await visible(page, 'genre-play-all').click();
  await openNowPlaying(page);
  await page.getByTestId('np-shuffle').click();
  await page.getByTestId('np-repeat').click();
  const title = page.getByTestId('upnext-title');
  await expect(title).toHaveText('Queue · Shuffled · Repeat queue');
  const count = page.getByTestId('up-next').locator('.section-head > .small');
  await expect(count).toHaveText(/up next/);
  const t = (await title.boundingBox())!;
  const c = (await count.boundingBox())!;
  expect(c.x - (t.x + t.width)).toBeGreaterThanOrEqual(12);
  // Nothing is cut off: the modes wrap under "Queue" instead.
  expect(await title.evaluate((el) => [...el.querySelectorAll('*')].every((e) => e.scrollWidth <= e.clientWidth + 1))).toBe(true);
  await expect(page.getByTestId('upnext-repeat')).toHaveCount(0);
});

test('Add to queue says "Added to queue"; a song ahead in the list moves into Queued by you, leaving its place (QB2), and the list goes on after them (QB6)', async ({ page }) => {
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
  // Moved, not copied: the list goes on without them, and each is in the queue as often as before.
  expect(q.list.map((t) => t.id)).toEqual(before.list.filter((t) => t !== a && t !== b).map((t) => t.id));
  const count = (ids: string[], id: string) => ids.filter((x) => x === id).length;
  expect([count(q.queue, a.id), count(q.queue, b.id)]).toEqual([count(before.queue, a.id), count(before.queue, b.id)]);
  await openNowPlaying(page);
  // The headings in order: Queued by you, Next from the genre, Autoplay.
  const labels = page.locator('[data-testid="up-next"] li.upnext-label');
  await expect(labels).toHaveText(['Now playing', 'Queued by you', /^Next from: /, 'Autoplay']);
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

test('the queue shows the whole list: what played folds under [+] Played, the playing track is marked in place, a tap on a played one plays it', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-genres').click();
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
  // Folded: the playing track comes right after it, with nothing played on show.
  const fold = page.getByRole('button', { name: 'Played, 2 tracks' });
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(fold).toHaveText('Played · 2');
  await expect(page.getByTestId('upnext-played')).toHaveCount(0);
  await expect(page.locator('[data-testid="up-next"] ol > li').nth(1)).toHaveAttribute('data-testid', 'upnext-current-label');
  await expect(page.getByTestId('up-next').locator('.section-head')).toContainText(/^Queue\d+ up next$/);
  // Only the words are the button: a tap on the row's empty side does nothing.
  const b = (await fold.boundingBox())!;
  const row = (await page.locator('.upnext-fold').boundingBox())!;
  expect(b.width).toBeLessThan(row.width / 2);
  await page.mouse.click(row.x + row.width - 20, row.y + row.height / 2);
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  // Open: the two played, in the order they played, at full contrast, then the playing one.
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  const played = page.getByTestId('upnext-played');
  await expect(played.locator('.row-title')).toHaveText(titles.slice(0, 2));
  await expect(played.first().locator('.row-main')).toHaveCSS('opacity', '1');
  const cur = page.getByTestId('upnext-current');
  await expect(cur.locator('.row-title')).toHaveText(titles[2]);
  await expect(cur.locator('[aria-current="true"]')).toHaveCount(1);
  await expect(cur.locator('.row-art-badge')).toBeVisible();
  // TalkBack hears which row plays, as the other rows say ", played" or ", autoplay" (a role-less row has no name: its text is read).
  const artist = (await cur.locator('.row-artist').textContent())!.trim();
  expect(await cur.ariaSnapshot()).toBe(`- listitem: ${titles[2]} ${artist} , playing`);
  expect(await page.locator('[data-testid="upnext-row"][data-section="list"]').count()).toBeGreaterThan(0);
  // It stays open for this list, also after closing Now Playing.
  await page.getByTestId('np-close').click();
  await openNowPlaying(page);
  await expect(page.getByTestId('upnext-played')).toHaveCount(2);
  // A played one plays again from there: what was after it is ahead again.
  await page.getByTestId('upnext-played').first().locator('.row-main').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[0]);
  await expect(page.getByTestId('upnext-played')).toHaveCount(0);
  await expect(page.getByTestId('upnext-played-fold')).toHaveCount(0);
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"] .row-title').first()).toHaveText(titles[1]);
  // At the last song with Repeat all, the top it repeats from is there: the list's first song.
  await toListEnd(page);
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"]')).toHaveCount(0);
  const repeat = page.getByTestId('np-repeat');
  while ((await repeat.getAttribute('data-mode')) !== 'all') await repeat.click();
  await expect(page.getByTestId('upnext-played').first().locator('.row-title')).toHaveText(titles[0]);
  await expect(page.getByTestId('upnext-title')).toHaveText('Queue · Repeat queue');
  // A new list starts folded.
  await page.getByTestId('np-close').click();
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').nth(6).click();
  await visible(page, 'genre-play-all').click();
  await openNowPlaying(page);
  await next.click();
  await expect(page.getByTestId('upnext-played-fold')).toHaveAttribute('aria-expanded', 'false');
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
  await expect(page.getByTestId('upnext-row').first()).toHaveAttribute('data-section', 'queued');
  await expect(queued.locator('.row-title')).toHaveText([titles[5], titles[6]]);
  // The second queued song: it plays, and the first one stays next.
  await queued.last().locator('.row-main').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[6]);
  await expect(queued.locator('.row-title')).toHaveText([titles[5]]);
  await expect(page.getByTestId('upnext-row').first()).toHaveAttribute('data-section', 'queued');
});

test('↑ ↓ move a queued song within Queued by you only; ✕ and Undo keep it in the run; shuffled, only ✕ (QB5, D18)', async ({ page }) => {
  await start(page);
  await playGenre(page);
  for (const i of [3, 4, 5]) await queueRow(page, i);
  await openNowPlaying(page);
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  const titles = queued.locator('.row-title');
  const t = (await titles.allTextContents()).map((s) => s.trim());
  expect(t).toHaveLength(3);
  // The run's ends: its first can't go up, its last can't go down, and the list's first can't go up into it.
  await expect(queued.first().getByTestId('upnext-up')).toBeDisabled();
  await expect(queued.first().getByTestId('upnext-down')).toBeEnabled();
  await expect(queued.last().getByTestId('upnext-down')).toBeDisabled();
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"]').first().getByTestId('upnext-up')).toBeDisabled();
  // Focus follows the moved row to its new place, on the same button.
  await queued.first().getByTestId('upnext-down').click();
  await expect(titles).toHaveText([t[1], t[0], t[2]]);
  await expect(queued.nth(1).getByTestId('upnext-down')).toBeFocused();
  await queued.last().getByTestId('upnext-up').click();
  await expect(titles).toHaveText([t[1], t[2], t[0]]);
  await expect(queued.nth(1).getByTestId('upnext-up')).toBeFocused();
  // ✕ on the middle one, then Undo: back in the run, at its place.
  await page.waitForTimeout(350); // past the double-tap guard
  await queued.nth(1).getByTestId('upnext-remove').click();
  await expect(titles).toHaveText([t[1], t[0]]);
  // Focus goes to the queued song that followed it, on its ✕.
  await expect(queued.nth(1).getByTestId('upnext-remove')).toBeFocused();
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByTestId('toast-action').click();
  await expect(titles).toHaveText([t[1], t[2], t[0]]);
  // Shuffled: still next, in their order, with ✕ and no arrows.
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  await expect(titles).toHaveText([t[1], t[2], t[0]]);
  await expect(queued.getByTestId('upnext-up')).toHaveCount(0);
  await expect(queued.first().getByTestId('upnext-remove')).toBeVisible();
});

test("the last played song's ↓ puts it after the songs you queued, and focus stays on it (QB3)", async ({ page }) => {
  await start(page);
  await playGenre(page);
  await openNowPlaying(page);
  await page.getByTestId('np-next').click();
  await page.getByTestId('np-close').click();
  await queueRow(page, 4);
  await openNowPlaying(page);
  await page.getByTestId('upnext-played-fold').click();
  const played = page.getByTestId('upnext-played');
  const t = (await played.last().locator('.row-title').textContent())!.trim();
  // From the keyboard (or TalkBack): focus follows the row to its new place.
  await played.last().getByTestId('upnext-down').focus();
  await page.keyboard.press('Enter');
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  await expect(list.first().locator('.row-title')).toHaveText(t);
  await expect(page.getByTestId('upnext-row').first()).toHaveAttribute('data-section', 'queued');
  await expect(list.first().getByTestId('upnext-down')).toBeFocused();
});

test("the last played song's ↓, a song you queued, queues it again after the others, and focus stays on it (QB4)", async ({ page }) => {
  await start(page);
  await playGenre(page);
  await queueRow(page, 4);
  await openNowPlaying(page);
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  const t = (await queued.first().locator('.row-title').textContent())!.trim();
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(t);
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).not.toHaveText(t);
  await page.getByTestId('np-close').click();
  await queueRow(page, 5);
  await openNowPlaying(page);
  await page.getByTestId('upnext-played-fold').click();
  const played = page.getByTestId('upnext-played');
  await expect(played.last().locator('.row-title')).toHaveText(t);
  // From the keyboard (or TalkBack): focus follows the row into Queued by you, on ↑ (its ↓ is off there, last).
  await played.last().getByTestId('upnext-down').focus();
  await page.keyboard.press('Enter');
  await expect(queued).toHaveCount(2);
  await expect(queued.last().locator('.row-title')).toHaveText(t);
  await expect(queued.last().getByTestId('upnext-up')).toBeFocused();
});

test('Previous past the songs you queued keeps them at the top of Played; back on one, the other is under Queued by you, and neither is next again (QB4, D24)', async ({ page }) => {
  await start(page);
  await playGenre(page);
  // From the list's second song, with its first one played.
  await openNowPlaying(page);
  const title = page.getByTestId('np-title');
  const top = (await title.textContent())!.trim();
  await page.getByTestId('np-next').click();
  await expect(title).not.toHaveText(top);
  const first = (await title.textContent())!.trim();
  await page.getByTestId('np-close').click();
  await queueRow(page, 4);
  await queueRow(page, 5);
  await openNowPlaying(page);
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  const t = (await queued.locator('.row-title').allTextContents()).map((s) => s.trim());
  expect(t).toHaveLength(2);
  for (const want of t) {
    await page.getByTestId('np-next').click();
    await expect(title).toHaveText(want);
  }
  await page.getByTestId('np-next').click();
  await expect(title).not.toHaveText(t[1]);
  // Back onto each, then past them. The fake player starts each song 71 s in, so a first Previous restarts it and a
  // second goes back: two presses a step, never a third, so the walk can't overshoot.
  const prev = async (want: string) => {
    await page.getByTestId('np-prev').click();
    await page.getByTestId('np-prev').click();
    await expect(title).toHaveText(want);
  };
  await prev(t[1]);
  await prev(t[0]);
  // On the first one, the second is still next, under Queued by you, not under Next from.
  const labels = page.locator('[data-testid="up-next"] li.upnext-label');
  await expect(labels.nth(1)).toHaveText('Queued by you');
  await expect(labels.nth(2)).toHaveText(/^Next from: /);
  await expect(queued.locator('.row-title')).toHaveText([t[1]]);
  await prev(first);
  await page.getByTestId('upnext-played-fold').click();
  await expect(queued).toHaveCount(0);
  const ahead = (await page.getByTestId('upnext-row').locator('.row-title').allTextContents()).map((s) => s.trim());
  expect(ahead.filter((x) => t.includes(x))).toEqual([]);
  await expect(page.getByTestId('upnext-played').locator('.row-title')).toHaveText([...t, top]);
  // They are at the very top of Played: one Previous more plays the list's first song, with only them above it.
  await prev(top);
  await expect(page.getByTestId('upnext-played').locator('.row-title')).toHaveText(t);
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
  await expect(list).toHaveText(titles.slice(3));
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  await expect(title).toHaveText(titles[2]);
  // SH1: the playing song goes to the top; every other album song, the played ones too, is mixed in after it.
  await expect(page.getByTestId('upnext-played-fold')).toHaveCount(0);
  await expect(list).toHaveCount(titles.length - 1);
  expect((await list.allTextContents()).map((s) => s.trim()).sort()).toEqual([...titles.slice(0, 2), ...titles.slice(3)].sort());
});

test('Played is every song heard before the playing one: none for a list started at its 4th, none right after shuffle on, the list order again after shuffle off (S1, SH1, SH2, D25)', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').nth(5).click();
  // The 4th song of the genre: the three before it weren't heard, so nothing is under Played (D25).
  await visible(page, 'track-play').nth(3).click();
  await openNowPlaying(page);
  // The list in order, without the suggestions that may arrive meanwhile.
  const ids = (q: QState) => q.queue.filter((id) => !q.autoplay.some((t) => t.id === id));
  const order = ids(await queueState(page));
  const fold = page.getByTestId('upnext-played-fold');
  await expect(fold).toHaveCount(0);
  const first = (await page.getByTestId('np-title').textContent())!.trim();
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).not.toHaveText(first);
  await expect(fold).toHaveText('Played · 1');
  // Shuffle on: the playing song at the top, nothing behind it (SH1); one more, and that one is history.
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  await expect(fold).toHaveCount(0);
  const second = (await page.getByTestId('np-title').textContent())!.trim();
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).not.toHaveText(second);
  await expect(fold).toHaveText('Played · 1');
  // Shuffle off: the list order again, from the playing song's place in it (SH2).
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => ids(await queueState(page))).toEqual(order);
});

test('a tap further down the queue plays that song now; the ones it jumped over were never heard, so Played leaves them out (J1, D25)', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').nth(5).click();
  await visible(page, 'genre-play-all').click();
  await openNowPlaying(page);
  const first = (await page.getByTestId('np-title').textContent())!.trim();
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"] .row-title');
  const ahead = (await rows.allTextContents()).map((t) => t.trim());
  await page.locator('[data-testid="upnext-row"][data-section="list"] .row-main').nth(2).click();
  await expect(page.getByTestId('np-title')).toHaveText(ahead[2]);
  // Every row stays where it is: of the first song and the two jumped over, only the first was heard.
  await expect(rows.first()).toHaveText(ahead[3]);
  await expect(page.getByTestId('upnext-played-fold')).toHaveText('Played · 1');
  await page.getByTestId('upnext-played-fold').click();
  await expect(page.getByTestId('upnext-played').locator('.row-title')).toHaveText([first]);
});

test('a long press on a queue row opens its menu, as in every list, and plays nothing', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-genres').click();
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

test("played songs get ↑ ↓ ✕: moves stay among them, the last one's ↓ plays it next, ✕ offers Undo", async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-tile').nth(5).click();
  await visible(page, 'genre-play-all').click();
  await openNowPlaying(page);
  const t = [(await page.getByTestId('np-title').textContent())!.trim()];
  for (let k = 0; k < 3; k++) {
    await page.getByTestId('np-next').click();
    await expect(page.getByTestId('np-title')).not.toHaveText(t[k]);
    t.push((await page.getByTestId('np-title').textContent())!.trim());
  }
  await page.getByTestId('upnext-played-fold').click();
  const played = page.getByTestId('upnext-played');
  const titles = played.locator('.row-title');
  await expect(titles).toHaveText(t.slice(0, 3));
  // Moves stay among the played: the first can't go up.
  await expect(played.first().getByTestId('upnext-up')).toBeDisabled();
  await expect(page.getByRole('button', { name: `Play ${t[1]}, played` })).toBeVisible();
  await page.getByRole('button', { name: `Move ${t[0]} down` }).click();
  await expect(titles).toHaveText([t[1], t[0], t[2]]);
  // ✕ offers Undo, which puts it back where it was.
  await page.waitForTimeout(350); // past the double-tap guard
  await page.getByRole('button', { name: `Remove ${t[0]} from queue` }).click();
  await expect(titles).toHaveText([t[1], t[2]]);
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByRole('button', { name: 'Undo' }).click();
  await expect(titles).toHaveText([t[1], t[0], t[2]]);
  // The last one's ↓ takes it past the playing song: it plays next.
  await page.waitForTimeout(350); // past the guard the ✕ above started
  await page.getByRole('button', { name: `Move ${t[2]} down` }).click();
  await expect(titles).toHaveText([t[1], t[0]]);
  await expect(page.locator('[data-testid="upnext-row"][data-section="list"] .row-title').first()).toHaveText(t[2]);
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(t[2]);
  // Shuffle on leaves no history (SH1); the next song played is, with ✕ and no arrows.
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('upnext-played-fold')).toHaveCount(0);
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).not.toHaveText(t[2]);
  await page.getByTestId('upnext-played-fold').click();
  await expect(played.first().getByTestId('upnext-remove')).toBeVisible();
  await expect(played.getByTestId('upnext-up')).toHaveCount(0);
});

test('held on any Up next row, a song offers Remove from queue too; elsewhere only Add to queue, never Play next (QB8); Undo puts it back', async ({ page }) => {
  await start(page);
  await playGenre(page);
  await queueRow(page, 2);
  const addedTitle = (await visible(page, 'track-title').nth(2).textContent())!.trim();
  const menu = page.getByTestId('track-menu');
  // On its page the same song's menu only adds (a row there is no place in the queue).
  await visible(page, 'track-more').nth(2).click();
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
  // A suggestion in the queue (U3): Remove from queue, with Add to queue still there (it moves it, QB2).
  await hold(page.locator('[data-testid="upnext-row"][data-section="autoplay"]').first());
  await expect(menu.getByTestId('menu-remove-queue')).toBeVisible();
  await expect(menu).not.toContainText('Play next');
  await expect(menu.getByTestId('menu-add-queue')).toBeVisible();
  await page.locator('.sheet-cancel button').click();
  await expect(menu).toBeHidden();
  // The added song's row, queued by you (QB1): Remove from queue, and Undo puts it back in the run (QB5).
  const rows = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  await expect(rows).toHaveCount(1);
  const row = rows.first();
  await expect(row.locator('.row-title')).toHaveText(addedTitle);
  await hold(row);
  await menu.getByTestId('menu-remove-queue').click();
  await expect(rows).toHaveCount(0);
  // Focus stays in Now Playing (TalkBack keeps its place), not back at the top of the page.
  await expect.poll(() => page.evaluate(() => { const a = document.activeElement; return a != null && a.closest('.np') != null && a.closest('.sheet') == null; })).toBe(true);
  await page.getByTestId('toast').filter({ hasText: 'Removed from queue' }).getByTestId('toast-action').click();
  await expect(rows).toHaveCount(1);
  await expect(row.locator('.row-title')).toHaveText(addedTitle);
  // A played song's row: Remove from queue too, beside Add to queue.
  await page.getByTestId('np-next').click();
  await page.getByTestId('upnext-played-fold').click();
  await hold(page.getByTestId('upnext-played').first());
  await cdp.detach();
  await expect(menu.getByTestId('menu-remove-queue')).toBeVisible();
  await expect(menu).not.toContainText('Play next');
  await expect(menu.getByTestId('menu-add-queue')).toBeVisible();
});

/** Focus is on Now Playing (TalkBack keeps its place), not on a menu or back at the top of the page. */
const focusInNowPlaying = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement;
    return a != null && a.closest('.np') != null && a.closest('.sheet') == null;
  });

test('held, the playing row offers Remove from queue too: the next song plays, and Undo plays it again where it was (U3, J2)', async ({ page }) => {
  await start(page);
  const q = await playGenre(page);
  await openNowPlaying(page);
  const current = page.getByTestId('upnext-current');
  const title = current.locator('.row-title');
  await expect(title).toHaveText(q.current!.title);
  const menu = page.getByTestId('track-menu');
  const cdp = await page.context().newCDPSession(page);
  const hold = async () => {
    await current.scrollIntoViewIfNeeded();
    const b = (await current.locator('.row-main').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
    await expect(menu).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await hold();
  await menu.getByTestId('menu-remove-queue').click();
  // The next one plays (J2), and focus stays in Now Playing.
  await expect(title).toHaveText(q.list[0].title);
  await expect(current.locator('.bars')).toBeVisible();
  await expect.poll(() => focusInNowPlaying(page)).toBe(true);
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
  // Add to queue with nothing playing starts a list of that song alone (Q3), with no suggestions after it.
  await visible(page, 'track-more').first().click();
  await page.getByTestId('menu-add-queue').click();
  await openNowPlaying(page);
  await expect(page.locator('[data-testid="up-next"] ol > li')).toHaveCount(2); // "Now playing" and the song
  const main = page.getByTestId('upnext-current').locator('.row-main');
  await main.scrollIntoViewIfNeeded();
  const b = (await main.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
  const menu = page.getByTestId('track-menu');
  await expect(menu).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(menu.getByTestId('menu-add-queue')).toBeVisible();
  await expect(menu.getByTestId('menu-remove-queue')).toHaveCount(0);
});

test('after ⋯ → Add to queue or Remove from queue on an Up next row, focus goes to the playing row, not Close player', async ({ page }) => {
  await start(page);
  await playGenre(page);
  await openNowPlaying(page);
  const menu = page.getByTestId('track-menu');
  const onPlaying = () => page.evaluate(() => document.activeElement === document.querySelector('[data-testid="upnext-current"] .row-main'));
  const cdp = await page.context().newCDPSession(page);
  for (const action of ['menu-add-queue', 'menu-remove-queue']) {
    const row = page.locator('[data-testid="upnext-row"][data-section="list"]').nth(3);
    await row.scrollIntoViewIfNeeded();
    // The row has focus (TalkBack is on it) when it's held; Add to queue (it moves into Queued by you, QB2) and Remove both re-render it.
    await row.locator('.row-main').focus();
    const b = (await row.locator('.row-main').boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2, id: 1 }] });
    await expect(menu).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await menu.getByTestId(action).click();
    await expect(menu).toBeHidden();
    // The row it was on has gone: focus goes to the playing row, so a double tap can't close Now Playing.
    await expect.poll(onPlaying, { message: action }).toBe(true);
  }
  await cdp.detach();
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
    await openNowPlaying(page);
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
    await openNowPlaying(page);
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
  await openNowPlaying(page);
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
