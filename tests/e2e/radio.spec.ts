import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { OFFLINE } from '../../src/core/offlineText';
import {
  clockStart,
  expectStable,
  FAKE_TRACK_MS,
  lineCount,
  nextRows,
  openLibrary,
  openNowPlaying,
  openSearch,
  openSettings,
  playerCalls,
  playOn,
  queueState,
  saved,
  seedStorage,
  setOffline,
  SETTINGS_KEY,
  start,
  toastsGone,
} from '../helpers';

/** Signal Radio: the Radio tab, tuning in, a station that plays on, and its tracks kept. */

interface StationData {
  id: string;
  band: 'ym' | 'zm';
  freq: number;
  callsign: string;
  tagline: string;
  desc: string;
  tracks: { ytId: string; title: string; artist: string }[];
}
const STATIONS = (JSON.parse(readFileSync(new URL('../../src/data/radio/stations.json', import.meta.url), 'utf8')) as { stations: StationData[] }).stations;
const station = (id: string) => STATIONS.find((s) => s.id === id)!;
const titlesOf = (id: string) => station(id).tracks.map((t) => t.title);

async function openRadio(page: Page) {
  await page.getByTestId('tab-radio').click();
  await expect(page.getByTestId('screen-radio')).toBeVisible();
}

/** The station the queue plays, by its play context (null: none). */
async function playing(page: Page): Promise<StationData | null> {
  const label = (await queueState(page)).context?.label;
  return STATIONS.find((s) => label === `Signal Radio · ${s.callsign}`) ?? null;
}

const setQueues = async (page: Page) => (await playerCalls(page, 'setQueue')).length;

async function tune(page: Page, id: string) {
  await page.locator(`[data-testid="station"][data-station="${id}"]`).getByTestId('station-tune').click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
}

test('Now Playing\u2019s "On Signal Radio" opens the Radio tab at its station, focused, without changing what plays', async ({ page }) => {
  await start(page);
  await openRadio(page);
  // The last station: far down the list, and the tab scrolled back to the top.
  await tune(page, 'circuit-crush');
  const title = (await page.getByTestId('mini-title').textContent())!.trim();
  await page.getByTestId('screen-radio').evaluate((el) => el.scrollTo(0, 0));
  await page.getByTestId('tab-home').click();
  await openNowPlaying(page);
  const box = page.getByRole('button', { name: 'On Signal Radio · CIRCUIT CRUSH: open the station on Radio' });
  await expect(box).toHaveAttribute('data-testid', 'np-signal');
  await box.click();
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await expect(page.getByTestId('screen-radio')).toBeVisible();
  const tuneBtn = page.locator('[data-testid="station"][data-station="circuit-crush"]').getByTestId('station-tune');
  await expect(tuneBtn).toBeFocused();
  await expect(tuneBtn).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  expect((await queueState(page)).context?.label).toBe('Signal Radio · CIRCUIT CRUSH');
});

test('a station song whose station is gone (liked before it went) says "On Signal Radio" as a plain line, not a box with nowhere to go', async ({ page }) => {
  const gone = {
    id: 'sig:gone:abcdefghijk',
    ytId: 'abcdefghijk',
    title: 'Gone Station Song',
    artist: 'Lost Artist',
    genre: 'GONE FM',
    by: '',
    postTitle: '',
    postUrl: '',
    createdAt: '2026-01-01T00:00:00Z',
    nsfw: false,
    artworkUrl: '',
    source: 'signal',
  };
  await seedStorage(page, { 'CapacitorStorage.liked': [gone] });
  await start(page);
  await openLibrary(page, 'liked');
  await page.getByTestId('liked-list').getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-title')).toHaveText('Gone Station Song');
  await openNowPlaying(page);
  const line = page.getByTestId('np-signal');
  await expect(line).toHaveText('On Signal Radio · GONE FM');
  expect(await line.evaluate((el) => [el.tagName, getComputedStyle(el).borderStyle, el.querySelector('svg') == null])).toEqual(['P', 'none', true]);
  await expect(page.getByRole('button', { name: /On Signal Radio/ })).toHaveCount(0);
});

test('the Radio tab lists both bands; tuning in plays the station and Now Playing says so', async ({ page }) => {
  await start(page);
  await openRadio(page);
  const screen = page.getByTestId('screen-radio');
  await expect(screen.locator('.topbar')).toContainText('Signal Radio');
  await expect(page.getByTestId('band-ym').getByTestId('station')).toHaveCount(8);
  await expect(page.getByTestId('band-zm').getByTestId('station')).toHaveCount(8);
  const cipher = page.locator('[data-testid="station"][data-station="cipher"]');
  await expect(cipher).toContainText('133.7');
  await expect(cipher).toContainText('CIPHER');
  await expect(cipher).toContainText('digital infiltration, late-night breakbeat');
  await expect(page.locator('[data-testid="station"][data-station="cold-wave"]')).toContainText('273.0');
  await expect(screen.locator('[aria-current]')).toHaveCount(0);

  await tune(page, 'cipher');
  expect(titlesOf('cipher')).toContain((await page.getByTestId('mini-title').textContent())!.trim());
  // The station row is marked as on air.
  await expect(cipher).toHaveAttribute('aria-current', 'true');
  await expect(cipher.getByTestId('station-on')).toBeVisible();
  await expect(screen.locator('[aria-current]')).toHaveCount(1);
  // The on-air tag keeps its own colours while the card is held: in soft colours the card's would hide it.
  const tag = screen.locator('.hero-kicker');
  const ink = () => tag.evaluate((el) => getComputedStyle(el).color);
  await page.evaluate(() => document.documentElement.toggleAttribute('data-soft', true));
  const free = await ink();
  await screen.locator('.hero-text').evaluate((el) => el.setAttribute('data-pressed', ''));
  expect(await ink()).toBe(free);
  await page.evaluate(() => {
    document.documentElement.toggleAttribute('data-soft', false);
    document.querySelector('.hero-text[data-pressed]')?.removeAttribute('data-pressed');
  });

  // A station is an endless queue (S2): its round (all 50 tracks, once each), the next one near its end.
  const q = await queueState(page);
  expect(q.context).toEqual({ label: 'Signal Radio · CIPHER', mode: 'radio' });
  expect([q.current, ...q.list]).toHaveLength(50);
  expect(q.autoplay).toEqual([]);
  expect(q.current?.source).toBe('signal');
  expect(q.current?.id).toMatch(/^sig:cipher:[A-Za-z0-9_-]{11}$/);

  await openNowPlaying(page);
  await expect(page.getByTestId('np-from')).toHaveText('Playing from Signal Radio · CIPHER');
  await expect(page.getByTestId('np-signal')).toHaveText('On Signal Radio · CIPHER');
  // No post to open, no genre page for a callsign.
  await expect(page.getByTestId('np-post')).toHaveCount(0);
  await expect(page.getByTestId('np-genre')).toHaveCount(0);
  await expect(page.getByTestId('upnext-list-label').locator('.upnext-title')).toHaveText('Next from Signal Radio · CIPHER');
  // A name that needs two lines never breaks the fold's [-] in two (seen at 360px).
  const fold = page.getByTestId('upnext-list-label').getByTestId('upnext-fold');
  const mark = () => fold.evaluate((el) => getComputedStyle(el, '::before').width);
  const [size, whole] = [page.viewportSize()!, await mark()];
  await page.setViewportSize({ ...size, width: 320 });
  expect(await mark()).toBe(whole);
  await page.setViewportSize(size);
  await page.getByTestId('np-close').click();

  // The info button: the station's description and size, and Tune in.
  await page.locator('[data-testid="station"][data-station="the-crypt"]').getByTestId('station-info').click();
  const sheet = page.getByTestId('confirm-sheet');
  await expect(sheet).toContainText('THE CRYPT · 1031.0');
  await expect(sheet).toContainText('32 tracks');
  await expect(sheet).toContainText(station('the-crypt').desc);
  // Information, not a warning: a plain dialog, with Tune in focused first.
  await expect(sheet).toHaveAttribute('role', 'dialog');
  await expect(page.getByTestId('confirm-ok')).toBeFocused();
  // Nothing to cancel: it closes.
  await expect(page.getByTestId('confirm-cancel')).toHaveText('[Close]');
  await page.getByTestId('confirm-ok').click();
  // Another station: its own tracks, and the mark moves.
  await expect(page.locator('[data-testid="station"][data-station="the-crypt"]')).toHaveAttribute('aria-current', 'true');
  await expect(cipher).not.toHaveAttribute('aria-current');
  await expect.poll(async () => (await queueState(page)).context?.label).toBe('Signal Radio · THE CRYPT');
  expect(titlesOf('the-crypt')).toContain((await page.getByTestId('mini-title').textContent())!.trim());
  const crypt = await queueState(page);
  expect([crypt.current, ...crypt.list].every((t) => t!.id.startsWith('sig:the-crypt:'))).toBe(true);
});

test('the band filter shows All, YM or ZM, and is remembered', async ({ page }) => {
  await start(page);
  await openRadio(page);
  const rail = page.getByTestId('screen-radio').locator('.topbar').getByTestId('radio-band');
  await expect(rail).toHaveAttribute('role', 'radiogroup');
  await expect(rail.getByRole('radio')).toHaveText(['All', 'YM', 'ZM']);
  const all = page.getByTestId('radio-band-all');
  const ym = page.getByTestId('radio-band-ym');
  const zm = page.getByTestId('radio-band-zm');
  await expect(all).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('station')).toHaveCount(16);

  await ym.click();
  await expect(ym).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('band-zm')).toHaveCount(0);
  await expect(page.getByTestId('band-ym').getByTestId('station')).toHaveCount(8);
  // The band's heading stays.
  await expect(page.getByTestId('band-ym').locator('.section-head')).toContainText('8 stations');

  await zm.click();
  await expect(page.getByTestId('band-ym')).toHaveCount(0);
  await expect(page.getByTestId('band-zm').getByTestId('station')).toHaveCount(8);

  await page.reload();
  await openRadio(page);
  await expect(zm).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('band-ym')).toHaveCount(0);
  await expect(page.getByTestId('band-zm').getByTestId('station')).toHaveCount(8);
});

test('a tagline shows whole, on up to two lines', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await start(page);
  await openRadio(page);
  const tagline = page.locator('[data-testid="station"][data-station="cipher"] .row-artist');
  await expect(tagline).toHaveText(station('cipher').tagline);
  expect(await tagline.evaluate((el) => [el.scrollWidth <= el.clientWidth, el.scrollHeight <= el.clientHeight])).toEqual([true, true]);
  expect(await lineCount(tagline)).toBeLessThanOrEqual(2);
});

test('Now Playing\'s "On Signal Radio" switches a hidden band\'s filter to its station, and it stays', async ({ page }) => {
  await start(page);
  await openRadio(page);
  await tune(page, 'cipher');
  await page.getByTestId('radio-band-zm').click();
  await expect(page.getByTestId('band-ym')).toHaveCount(0);
  await openNowPlaying(page);
  await page.getByTestId('np-signal').click();
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  // The filter goes to the station's band, and stays there, as if tapped.
  await expect(page.getByTestId('radio-band-ym')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-testid="station"][data-station="cipher"]').getByTestId('station-tune')).toBeFocused();
  await expect(page.getByTestId('band-zm')).toHaveCount(0);
});

test('a station plays on past its rounds, and its tracks are kept like any other', async ({ page }) => {
  await clockStart(page);
  await start(page);
  await openRadio(page);
  await tune(page, 'the-crypt');
  await openNowPlaying(page);
  // The first round; the next comes near its end.
  expect((await queueState(page)).list).toHaveLength(31);
  // Past both of them but the last few: another round comes.
  await playOn(page, 60 * (FAKE_TRACK_MS + 200));
  // The station's later rounds are its own songs, as its first (S2): no Autoplay heading.
  await expect(page.getByTestId('np-from')).toHaveText('Playing from Signal Radio · THE CRYPT');
  await expect(page.getByTestId('upnext-autoplay-label')).toHaveCount(0);
  const q = await queueState(page);
  expect(q.list).toHaveLength(96 - 61);
  expect(q.autoplay).toEqual([]);
  expect(q.context?.label).toBe('Signal Radio · THE CRYPT');
  expect([...q.list, ...q.autoplay].every((t) => t.id.startsWith('sig:the-crypt:'))).toBe(true);
  const now = q.current!.title;
  expect(titlesOf('the-crypt')).toContain(now);
  await page.getByTestId('np-close').click();

  // Played station tracks come back after a reload with their titles (Recently played).
  await page.reload();
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'recent');
  const recent = page.getByTestId('recent-list').getByTestId('track-title');
  await expect(recent.first()).toHaveText(now);
});

test('a station shows no count, and a new round adds rows at the bottom without moving the ones above', async ({ page }) => {
  await start(page);
  await openRadio(page);
  await tune(page, 'the-crypt');
  await openNowPlaying(page);
  const up = page.getByTestId('up-next');
  const rows = up.locator('li[data-track-id]');
  // Its first round (32 tracks), the one playing first.
  await expect(rows).toHaveCount(32);
  // No count: it was the number that jumped as each round came.
  await expect(up).not.toContainText(/\d+\+? tracks?\b/);
  const round = await rows.evaluateAll((els) => els.map((el) => el.getAttribute('data-track-id')));
  // A tap 28 rows down leaves 4 of the round: the next one (32 more) comes, at the bottom.
  await rows.nth(27).locator('.row-main').click();
  await expect.poll(async () => (await queueState(page)).queue).toHaveLength(64);
  await expect.poll(() => rows.count()).toBeGreaterThan(32);
  await expect(rows.nth(27)).toHaveAttribute('data-playing', 'true');
  expect((await rows.evaluateAll((els) => els.map((el) => el.getAttribute('data-track-id')))).slice(0, 32)).toEqual(round);
  await expect(up).not.toContainText(/\d+\+? tracks?\b/);
});

test("a station's next round loads with Autoplay off, and turning Autoplay off leaves it alone (S2, A2, A3)", async ({ page }) => {
  await start(page);
  await openSettings(page);
  const toggle = page.getByTestId('autoplay-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await openRadio(page);
  await tune(page, 'slow-orbit');
  await openNowPlaying(page);
  const rows = nextRows(page, 'list');
  await expect(rows).toHaveCount(31);
  // A tap 27 songs on leaves 4 of the round: its next one (32 more) follows, as with Autoplay on.
  await rows.nth(26).locator('.row-main').click();
  // (Up next shows the rows past the playing one a screen at a time: the queue holds them all.)
  const ahead = async () => (await queueState(page)).list.length;
  await expect.poll(ahead).toBe(4 + 32);
  await expect(page.getByTestId('upnext-autoplay-label')).toHaveCount(0);
  // Turning Autoplay on and off again while a station plays leaves its rounds alone.
  await page.getByTestId('np-close').click();
  await openSettings(page);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await openNowPlaying(page);
  expect(await expectStable(ahead, 500)).toBe(4 + 32);
});

test("a station's track played from another list is just a track there: with Autoplay off it stops at the end", async ({ page }) => {
  await start(page);
  await openSettings(page);
  const toggle = page.getByTestId('autoplay-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await openRadio(page);
  await tune(page, 'slow-orbit');
  const first = (await page.getByTestId('mini-title').textContent())!.trim();
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Pause');
  await page.getByTestId('mini-next').click();
  await expect(page.getByTestId('mini-title')).not.toHaveText(first);
  // From Recently played, which now holds two of the station's tracks: the older one.
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'recent');
  const rows = page.getByTestId('recent-list').getByTestId('track-row');
  await expect(rows).toHaveCount(2);
  await rows.filter({ hasText: first }).getByTestId('track-play').click();
  await expect(page.getByTestId('mini-title')).toHaveText(first);
  await openNowPlaying(page);
  await expect(page.getByTestId('np-from')).toContainText('Recently played');
  // The two plays and nothing after them, no round of the station (U3: Now Playing has no count to say so).
  const held = await expectStable(async () => {
    const q = await queueState(page);
    return { queue: q.queue.length, current: q.current?.title };
  }, 1000);
  expect(held).toEqual({ queue: 2, current: first });
  await expect(page.getByTestId('upnext-autoplay-label')).toHaveCount(0);
});

test("a station's song's Start radio tunes in to its station from that song, with Autoplay off too (the station is its radio)", async ({ page }) => {
  await start(page);
  await openSettings(page);
  await page.getByTestId('autoplay-toggle').click();
  await expect(page.getByTestId('autoplay-toggle')).toHaveAttribute('aria-checked', 'false');
  await openRadio(page);
  await tune(page, 'slow-orbit');
  const first = (await page.getByTestId('mini-title').textContent())!.trim();
  await page.getByTestId('mini-next').click();
  await expect(page.getByTestId('mini-title')).not.toHaveText(first);
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'recent');
  await page.getByTestId('recent-list').getByTestId('track-row').filter({ hasText: first }).getByTestId('track-more').click();
  await page.getByTestId('track-menu').getByTestId('menu-start-radio').click();
  await expect(page.getByTestId('mini-title')).toHaveText(first);
  expect((await playing(page))?.id).toBe('slow-orbit');
  expect((await queueState(page)).queue.length).toBe(station('slow-orbit').tracks.length);
});

test('offline the stations dim like any track that cannot play, and a tap says why; the one on air stays bright', async ({ page, backend }) => {
  await start(page);
  await openRadio(page);
  const stations = page.getByTestId('station');
  const cipher = page.locator('[data-testid="station"][data-station="cipher"]');
  await setOffline(page, backend, true);
  await expect(stations.and(page.locator('.off'))).toHaveCount(16);
  await expect(cipher.getByTestId('station-tune')).toHaveAttribute('aria-disabled', 'true');
  // The ⓘ still opens.
  await expect(cipher.getByTestId('station-info')).not.toHaveAttribute('aria-disabled');
  await cipher.getByTestId('station-tune').click({ force: true });
  await expect(page.getByTestId('toast').last()).toHaveText(OFFLINE.tap);
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
  await setOffline(page, backend, false);
  await expect(stations.and(page.locator('.off'))).toHaveCount(0);
  await expect(cipher.getByTestId('station-tune')).not.toHaveAttribute('aria-disabled');

  // Tuned in, then the connection drops: the station playing stays bright, the rest dim.
  await tune(page, 'cipher');
  await setOffline(page, backend, true);
  await expect(stations.and(page.locator('.off'))).toHaveCount(15);
  await expect(cipher).not.toHaveClass(/\boff\b/);
  // A tap on it still opens Now Playing.
  await cipher.getByTestId('station-tune').click();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
});

test('offline a station dims, and a tap is refused, even with its songs saved: a round starts anywhere, and needs the network', async ({ page, backend }) => {
  await start(page);
  await openRadio(page);
  const cipher = page.locator('[data-testid="station"][data-station="cipher"]');
  // Every song, so the round's random first song is saved whichever it is.
  await saved(
    page,
    station('cipher').tracks.map((t) => t.ytId),
  );
  await setOffline(page, backend, true);
  await expect(cipher).toHaveClass(/\boff\b/);
  await expect(cipher.getByTestId('station-tune')).toHaveAttribute('aria-disabled', 'true');
  await cipher.getByTestId('station-tune').click({ force: true });
  await expect(page.getByTestId('toast').last()).toContainText('No carrier');
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
});

test('the station on air, paused: a tap plays it on (as a track row does), and Now Playing stays shut', async ({ page }) => {
  await start(page);
  await openRadio(page);
  const cipher = page.locator('[data-testid="station"][data-station="cipher"]');
  await tune(page, 'cipher');
  const first = (await page.getByTestId('mini-title').textContent())!.trim();
  await page.getByTestId('mini-toggle').click();
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Play');
  // Paused, its label and its info sheet say a tap plays it, not that it opens Now Playing.
  const tuneBtn = cipher.getByTestId('station-tune');
  await expect(tuneBtn).toHaveAttribute('aria-label', /, on air, paused: tap to play$/);
  await cipher.getByTestId('station-info').click();
  await expect(page.getByTestId('confirm-ok')).toHaveText('Play');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('confirm-sheet')).toBeHidden();
  await tuneBtn.click();
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Pause');
  await expect(tuneBtn).toHaveAttribute('aria-label', /, on air: open Now Playing$/);
  await expect(page.getByTestId('mini-title')).toHaveText(first);
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  // Playing, the same tap opens Now Playing.
  await cipher.getByTestId('station-tune').click();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
});

test('Here on the Radio tab searches every station track, and plays the one found', async ({ page }) => {
  await start(page);
  await openRadio(page);
  await openSearch(page);
  await expect(page.getByTestId('mode-here')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Search in Signal Radio');
  await page.getByTestId('search-input').fill('vintervaldet');
  const found = page.getByTestId('here-results').getByTestId('track-title');
  await expect(found).toHaveText(['Vinterväldet']);
  await found.first().click();
  await expect(page.getByTestId('mini-title')).toHaveText('Vinterväldet');
  // It plays its station, as tuning in does, from that song: a round of the station's tracks, on air on the Radio tab.
  const s = STATIONS.find((x) => x.tracks.some((t) => t.title === 'Vinterväldet'))!;
  await openNowPlaying(page);
  await expect(page.getByTestId('np-from')).toHaveText(`Playing from Signal Radio · ${s.callsign}`);
  const q = await queueState(page);
  expect(q.context).toEqual({ label: `Signal Radio · ${s.callsign}`, mode: 'radio' });
  expect(new Set([q.current!.title, ...q.list.map((t) => t.title)])).toEqual(new Set(titlesOf(s.id)));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator(`[data-testid="station"][data-station="${s.id}"]`)).toHaveAttribute('aria-current', 'true');
});

test('Here on the Radio tab with nothing typed: a tapped track plays its station too', async ({ page }) => {
  await start(page);
  await openRadio(page);
  await openSearch(page);
  const row = page.getByTestId('here-list').getByTestId('track-title').nth(5);
  const title = (await row.textContent())!.trim();
  await row.click();
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  const s = STATIONS.find((x) => x.tracks.some((t) => t.title === title))!;
  expect((await queueState(page)).context).toEqual({ label: `Signal Radio · ${s.callsign}`, mode: 'radio' });
});

test('with nothing on air the card says "Feeling lucky? / Scan the dial / Tunes to a random station", and Scan plays a random station', async ({ page }) => {
  await start(page);
  await openRadio(page);
  const card = page.getByTestId('radio-card');
  await expect(card.locator('.hero-kicker')).toHaveText('Feeling lucky?');
  await expect(card.locator('.hero-title')).toHaveText('Scan the dial');
  await expect(card.locator('.hero-sub')).toHaveText('Tunes to a random station');
  // Above the bands.
  expect(
    await card.evaluate((el) => !!(el.compareDocumentPosition(document.querySelector('[data-testid="band-ym"]')!) & Node.DOCUMENT_POSITION_FOLLOWING)),
  ).toBe(true);
  // Nothing on air: the whole card is Scan, its one button, as Home's is Shuffle.
  const scan = page.getByRole('button', { name: 'Scan: tune to a random station' });
  await expect(scan).toHaveAttribute('data-testid', 'radio-scan');
  await expect(card.getByRole('button')).toHaveCount(1);
  await expect(scan.locator('.hero-title')).toHaveText('Scan the dial');

  await scan.click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await expect.poll(() => playing(page)).not.toBeNull();
  const s = (await playing(page))!;
  const q = await queueState(page);
  expect(q.context?.mode).toBe('radio');
  const track = s.tracks.find((t) => q.current?.id === `sig:${s.id}:${t.ytId}`)!;
  await expect(page.getByTestId('mini-title')).toHaveText(track.title);
  // On air: the station and what it plays, and its row marked.
  await expect(card.locator('.hero-kicker')).toHaveText(`On air · ${s.freq.toFixed(1)}`);
  await expect(card.locator('.hero-title')).toHaveText(s.callsign);
  // A no-break space before the ·: a wrapped line never starts with it.
  expect(await card.locator('.hero-sub').textContent()).toBe(`${track.title}\u00a0· ${track.artist}`);
  await expect(page.locator(`[data-testid="station"][data-station="${s.id}"]`)).toHaveAttribute('aria-current', 'true');
  await openNowPlaying(page);
  await expect(page.getByTestId('np-from')).toHaveText(`Playing from Signal Radio · ${s.callsign}`);
});

test('Scan picks from the band in view and never the one on air', async ({ page }) => {
  await start(page);
  await openRadio(page);
  await page.getByTestId('radio-band-ym').click();
  await tune(page, 'cipher');
  let on = 'cipher';
  for (let i = 0; i < 5; i++) {
    await page.waitForTimeout(550); // past Scan's double-tap guard
    await page.getByTestId('radio-scan').click();
    await expect.poll(async () => (await playing(page))?.id).not.toBe(on);
    const s = (await playing(page))!;
    expect(s.band).toBe('ym');
    on = s.id;
    await expect(page.getByTestId('radio-card').locator('.hero-title')).toHaveText(s.callsign);
  }
});

test('a double tap on Scan starts one station', async ({ page }) => {
  await start(page);
  await openRadio(page);
  const scan = page.getByTestId('radio-scan');
  await scan.click();
  await page.waitForTimeout(120);
  await scan.click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  expect(await expectStable(() => setQueues(page), 800)).toBe(1);
});

test("the card's text opens Now Playing while playing, and plays when paused", async ({ page }) => {
  await start(page);
  await openRadio(page);
  await tune(page, 'cold-wave');
  const text = page.getByTestId('radio-onair');
  await expect(text).toHaveJSProperty('tagName', 'BUTTON');
  await expect(text).toHaveAttribute('aria-label', /^COLD WAVE, 273\.0, on air, .+ by .+: open Now Playing$/);
  const first = (await page.getByTestId('mini-title').textContent())!.trim();
  await page.getByTestId('mini-toggle').click();
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Play');
  await expect(text).toHaveAttribute('aria-label', /, paused: tap to play$/);
  await text.click();
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Pause');
  await expect(page.getByTestId('mini-title')).toHaveText(first);
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await text.click();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  expect(await setQueues(page)).toBe(1);
});

test('offline, Scan and the card change nothing and say No carrier', async ({ page, backend }) => {
  await start(page);
  await openRadio(page);
  const card = page.getByTestId('radio-card');
  const scan = page.getByTestId('radio-scan');
  await setOffline(page, backend, true);
  // Dimmed, as a station row is: it can't start anything, and says why as Home's hero does.
  await expect(scan).toHaveAttribute('aria-disabled', 'true');
  await expect(scan).toHaveAttribute('aria-describedby', 'offline-reason');
  // With nothing on air the whole card is Scan: a tap on its text is one on Scan.
  await card.locator('.hero-title').click({ force: true });
  await expect(page.getByTestId('toast').last()).toHaveText(OFFLINE.tap);
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
  await expect(card.locator('.hero-kicker')).toHaveText('Feeling lucky?');
  expect(await setQueues(page)).toBe(0);

  // On air, then the connection drops: Scan keeps the station.
  await setOffline(page, backend, false);
  await tune(page, 'cipher');
  await setOffline(page, backend, true);
  await expect(scan).toHaveAttribute('aria-describedby', 'offline-reason');
  await page.waitForTimeout(550); // past Scan's double-tap guard
  await scan.click({ force: true });
  await expect(page.getByTestId('toast').last()).toHaveText(OFFLINE.tap);
  expect(await setQueues(page)).toBe(1);
  await expect(card.locator('.hero-title')).toHaveText('CIPHER');
});

test('a station track played from Liked leaves the card at "Feeling lucky?"', async ({ page }) => {
  const s = station('cold-wave');
  const t = s.tracks[0];
  const liked = {
    id: `sig:cold-wave:${t.ytId}`,
    ytId: t.ytId,
    title: t.title,
    artist: t.artist,
    genre: s.callsign,
    by: '',
    postTitle: '',
    postUrl: '',
    createdAt: '2026-01-01T00:00:00Z',
    nsfw: false,
    artworkUrl: '',
    source: 'signal',
  };
  await seedStorage(page, { 'CapacitorStorage.liked': [liked] });
  await start(page);
  await openLibrary(page, 'liked');
  await page.getByTestId('liked-list').getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-title')).toHaveText(t.title);
  await openRadio(page);
  const card = page.getByTestId('radio-card');
  await expect(card.locator('.hero-kicker')).toHaveText('Feeling lucky?');
  await expect(card.locator('.hero-title')).toHaveText('Scan the dial');
  await expect(card.getByRole('button')).toHaveCount(1);
});

test('while a station plays, ‹ › hop across the dial, YM and ZM together, wrapping round', async ({ page }) => {
  await start(page);
  await openRadio(page);
  // YM's last station: › goes on to ZM's first, ‹ comes back.
  await tune(page, 'hackback');
  await openNowPlaying(page);
  await expect(page.getByRole('button', { name: 'Previous station: CITY LIGHTS' })).toHaveAttribute('data-testid', 'np-station-prev');
  await page.getByRole('button', { name: 'Next station: THE CRYPT' }).click();
  await expect.poll(() => playing(page)).toEqual(station('the-crypt'));
  await expect(page.getByTestId('np-signal')).toHaveAccessibleName('On Signal Radio · THE CRYPT: open the station on Radio');
  await expect(page.getByTestId('np-station-next')).toHaveAccessibleName('Next station: MIRRORBALL');
  await page.getByTestId('np-station-prev').click();
  await expect.poll(() => playing(page)).toEqual(station('hackback'));
  expect(await setQueues(page)).toBe(3);
  // ZM's last: › wraps round to YM's first.
  await page.keyboard.press('Escape');
  await tune(page, 'circuit-crush');
  await openNowPlaying(page);
  await expect(page.getByTestId('np-station-next')).toHaveAccessibleName('Next station: CIPHER');
  await page.getByTestId('np-station-next').click();
  await expect.poll(() => playing(page)).toEqual(station('cipher'));
  await expect(page.getByTestId('np-station-prev')).toHaveAccessibleName('Previous station: CIRCUIT CRUSH');
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
});

test('the ‹ › hop shows only while a station itself plays, paused too, not for its track played from Liked', async ({ page }) => {
  const s = station('cold-wave');
  const t = s.tracks[0];
  const liked = {
    id: `sig:cold-wave:${t.ytId}`,
    ytId: t.ytId,
    title: t.title,
    artist: t.artist,
    genre: s.callsign,
    by: '',
    postTitle: '',
    postUrl: '',
    createdAt: '2026-01-01T00:00:00Z',
    nsfw: false,
    artworkUrl: '',
    source: 'signal',
  };
  await seedStorage(page, { 'CapacitorStorage.liked': [liked] });
  await start(page);
  await openLibrary(page, 'liked');
  await page.getByTestId('liked-list').getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-title')).toHaveText(t.title);
  await openNowPlaying(page);
  // Its station's card, but one stray tap can't replace Liked.
  await expect(page.getByTestId('np-signal')).toHaveAccessibleName('On Signal Radio · COLD WAVE: open the station on Radio');
  await expect(page.locator('[data-testid^="np-station-"]')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await openRadio(page);
  await tune(page, 'cold-wave');
  await openNowPlaying(page);
  await page.getByTestId('np-toggle').click();
  await expect(page.getByTestId('np-toggle')).toHaveAttribute('aria-label', 'Play');
  await expect(page.getByTestId('np-station-prev')).toHaveAccessibleName('Previous station: DISTORTION FIELD');
  await expect(page.getByTestId('np-station-next')).toHaveAccessibleName('Next station: NEON STASIS');
});

test('offline, ‹ › change nothing and say No carrier', async ({ page, backend }) => {
  await start(page);
  await openRadio(page);
  await tune(page, 'cipher');
  await openNowPlaying(page);
  await setOffline(page, backend, true);
  const next = page.getByTestId('np-station-next');
  // Dimmed, as Scan and a station row are: tuning in needs the network.
  await expect(next).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('np-station-prev')).toHaveAttribute('aria-disabled', 'true');
  await next.click({ force: true });
  await expect(page.getByTestId('toast').last()).toHaveText(OFFLINE.tap);
  await toastsGone(page);
  await page.getByTestId('np-station-prev').click({ force: true });
  await expect(page.getByTestId('toast').last()).toHaveText(OFFLINE.tap);
  expect(await setQueues(page)).toBe(1);
  expect(await playing(page)).toEqual(station('cipher'));
});

for (const [width, theme] of [
  [320, 'dark'],
  [360, 'dark'],
  [320, 'c64'],
  [320, 'brutalist'],
  [320, 'vt320'],
] as const) {
  test(`five tabs fit at ${width} px in ${theme}, every label whole and apart`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await seedStorage(page, { [SETTINGS_KEY]: { theme } });
    await start(page);
    const tabs = page.locator('.tabbar .tab');
    await expect(tabs).toHaveCount(5);
    await expect(tabs.locator('.tab-label')).toHaveText(['Home', 'Genres', 'Artists', 'Library', 'Radio']);
    const fits = await page.locator('.tabbar').evaluate((bar) => {
      const labels = [...bar.querySelectorAll<HTMLElement>('.tab-label')];
      const rects = labels.map((l) => l.getBoundingClientRect());
      return {
        bar: bar.scrollWidth <= bar.clientWidth,
        labels: labels.map((l, i) => {
          const tab = l.closest('.tab')!.getBoundingClientRect();
          const r = rects[i];
          return r.left >= tab.left - 0.5 && r.right <= tab.right + 0.5 && l.scrollWidth <= Math.ceil(r.width) && r.height < 20;
        }),
        // Neighbouring labels never read as one word: a visible gap between them.
        apart: rects.slice(1).every((r, i) => r.left - rects[i].right >= 3),
      };
    });
    expect(fits).toEqual({ bar: true, labels: [true, true, true, true, true], apart: true });
  });
}
