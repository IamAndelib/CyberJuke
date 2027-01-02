import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import {
  androidBack,
  box,
  clockStart,
  musicCalls,
  nextRows,
  openNowPlaying,
  playAndOpen,
  playerCalls,
  seedStorage,
  setLyricsMode,
  SETTINGS_KEY,
  start,
  toListEnd,
  touchDrag,
  touchSwipe,
  touchTap,
  waitingForNetwork,
  openGenres,
  fileKey,
  waitForTracks,
} from '../helpers';

/** Mini player, Now Playing (controls, swipe, links), the queue, lyrics and Share. */

test('tapping a track shows the mini player, which opens Now Playing', async ({ page }) => {
  await start(page);
  const title = (await page.getByTestId('track-title').nth(1).textContent())!.trim();
  await page.getByTestId('track-play').nth(1).click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  await expect(page.getByTestId('track-row').nth(1)).toHaveClass(/is-current/);

  await openNowPlaying(page);
  await expect(page.getByTestId('np-title')).toHaveText(title);
  await expect(page.getByTestId('np-post')).toContainText('Posted by @');
  await expect(page.getByTestId('upnext-row').first()).toBeVisible();

  // Remove the first one: it leaves Up next (the list may hold more than is shown).
  const removed = (await page.getByTestId('upnext-row').first().locator('.row-title').textContent())!;
  await page.getByTestId('upnext-remove').first().click();
  await expect(page.getByTestId('upnext-row').first().locator('.row-title')).not.toHaveText(removed);

  // R1: a Home song's radio has no Repeat all; its first step is Repeat one.
  await page.getByTestId('np-repeat').click();
  await expect(page.getByTestId('np-repeat')).toHaveAttribute('data-mode', 'one');
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('np-close').click();
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  // Closed, the sheet's contents go away (nothing renders or fetches behind it).
  await expect(page.getByTestId('np-title')).toHaveCount(0);
});

test('while native waits for the network, "Waiting for carrier…" replaces the time and the artist', async ({ page }) => {
  await start(page);
  await playAndOpen(page, 0);
  await expect(page.getByTestId('time-pos')).toBeVisible();
  await expect(page.getByTestId('np-waiting')).toHaveCount(0);
  // A blip (a saved song buffering from the cache, a handover being checked) is never shown.
  await waitingForNetwork(page, true);
  await page.waitForTimeout(400);
  await expect(page.getByTestId('np-waiting')).toHaveCount(0);
  await waitingForNetwork(page, false);
  await page.waitForTimeout(1200);
  await expect(page.getByTestId('np-waiting')).toHaveCount(0);
  await waitingForNetwork(page, true);
  await expect(page.getByTestId('np-waiting')).toHaveText('Waiting for carrier…');
  await expect(page.getByTestId('np-waiting')).toHaveAttribute('role', 'status');
  await expect(page.getByTestId('time-pos')).toHaveCount(0);
  await expect(page.getByTestId('time-dur')).toHaveCount(0);
  await page.getByTestId('np-close').click();
  await expect(page.getByTestId('mini-waiting')).toHaveText('Waiting for carrier…');
  const artist = page.getByTestId('mini-player').locator('.mini-artist');
  await expect(artist).toHaveCount(1);
  await waitingForNetwork(page, false);
  await expect(page.getByTestId('mini-waiting')).toHaveCount(0);
  await expect(artist).not.toHaveText('Waiting for carrier…');
  await expect(artist).not.toHaveText('');
  await openNowPlaying(page);
  await expect(page.getByTestId('time-pos')).toBeVisible();
  await expect(page.getByTestId('np-waiting')).toHaveCount(0);
});

test('while native waits for the network, the button says Pause and a tap calls off the resume', async ({ page }) => {
  await start(page);
  await playAndOpen(page, 0);
  const btn = page.getByTestId('np-toggle');
  // An outage paused it; native resumes by itself once the network is back.
  await btn.click();
  await expect(btn).toHaveAttribute('aria-label', 'Play');
  await waitingForNetwork(page, true);
  await expect(page.getByTestId('np-waiting')).toBeVisible();
  await expect(btn).toHaveAttribute('aria-label', 'Pause');
  await expect(btn.locator('svg[data-icon="pause"]')).toHaveCount(1);
  await btn.click();
  await expect(page.getByTestId('np-waiting')).toHaveCount(0);
  await expect(btn).toHaveAttribute('aria-label', 'Play');
  await page.getByTestId('np-close').click();
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Play');
});

test('the play icon is optically centred in its round button', async ({ page }) => {
  await start(page);
  await playAndOpen(page, 0);
  const btn = page.getByTestId('np-toggle');
  await expect(btn).toHaveAttribute('aria-label', 'Pause');
  await btn.click();
  await expect(btn).toHaveAttribute('aria-label', 'Play');

  for (const id of ['np-toggle', 'mini-toggle']) {
    if (id === 'mini-toggle') await page.getByTestId('np-close').click();
    const b = page.getByTestId(id);
    const icon = b.locator('svg[data-icon="play"]');
    await expect(icon).toHaveAttribute('shape-rendering', 'geometricPrecision');
    const m = await b.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const p = el.querySelector('svg path')!.getBoundingClientRect();
      return { bx: r.left + r.width / 2, by: r.top + r.height / 2, left: p.left, top: p.top, w: p.width, h: p.height };
    });
    // Right-pointing triangle: centroid is a third of the way in from the flat side.
    expect(Math.abs(m.left + m.w / 3 - m.bx)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(m.top + m.h / 2 - m.by)).toBeLessThanOrEqual(1);
    const lean = m.left + m.w / 2 - m.bx;
    expect(lean).toBeGreaterThan(0);
    expect(lean).toBeLessThan(m.w / 6 + 1);
  }
});

test('Now Playing: a swipe down closes it, a short drag springs back, the seek bar is ignored', async ({ page }) => {
  await start(page);
  await playAndOpen(page);
  const np = page.getByTestId('now-playing');
  await expect(page.getByTestId('np-grab')).toBeVisible();
  const h = page.viewportSize()!.height;

  // Short, slow drag: springs back.
  await touchDrag(page, 200, 200, 260, 600);
  await expect(np).toHaveClass(/open/);
  await expect.poll(() => np.evaluate((el) => (el as HTMLElement).style.transform)).toBe('');

  // A drag on the seek bar never moves the sheet.
  const seek = (await page.getByTestId('seek').boundingBox())!;
  await touchDrag(page, seek.x + 20, seek.y + seek.height / 2, seek.y + seek.height / 2 + h * 0.4, 400);
  await expect(np).toHaveClass(/open/);

  // Horizontal drag (right to left: headless Chrome turns left-to-right into "back"): nothing.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 320, y: 300, id: 1 }] });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 320 - i * 30, y: 300 + i * 4, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(np).toHaveClass(/open/);

  // Past 25% of the height: closes.
  await touchDrag(page, 200, 150, 150 + h * 0.35, 500);
  await expect(np).not.toHaveClass(/open/);

  // A quick flick closes too, even when short: 100px (< 25%) in 60 ms, by the events'
  // own timestamps (a busy machine can't stretch it past the velocity window).
  await openNowPlaying(page);
  await touchDrag(page, 200, 150, 250, 60, 4, true);
  await expect(np).not.toHaveClass(/open/);

  // Scrolled down: dragging down scrolls the content instead of closing.
  await openNowPlaying(page);
  await np.locator('.np-scroll').evaluate((el) => el.scrollTo(0, 300));
  await touchDrag(page, 200, 300, 300 + h * 0.4, 500);
  await expect(np).toHaveClass(/open/);
});

test('in Now Playing, the genre opens its genre page and the artist opens the artist page', async ({ page }) => {
  await start(page);
  const row = page
    .getByTestId('track-row')
    .filter({ has: page.locator('.tag') })
    .first();
  const genre = (await row.locator('.tag').textContent())!.trim();
  await row.getByTestId('track-play').click();
  await openNowPlaying(page);
  await page.getByTestId('np-genre').click();
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await expect(page.getByTestId('screen-genre')).toBeVisible();
  await expect(page.getByTestId('screen-genre').locator('.topbar-title')).toHaveText(genre);
  // P4: it opens in place, on the tab you were on.
  await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');

  await page.getByTestId('mini-open').click();
  await page.getByTestId('np-artist').click();
  if (await page.getByTestId('artist-chooser').isVisible()) await page.getByTestId('chooser-artist').first().click();
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await expect(page.getByTestId('screen-artist')).toBeVisible();
  await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('artist-jukebox').getByTestId('track-row').first()).toBeVisible();
  await page.getByTestId('artist-jukebox').getByTestId('track-more').first().click();
  await expect(page.getByTestId('menu-more-by').first()).toContainText('More by ');
});

test('several credited artists open a chooser from Now Playing', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('search-fab').click();
  await page.getByTestId('mode-global').click();
  await page.getByTestId('search-input').fill('Lumen');
  const results = page.getByTestId('global-results');
  // The stub credits its second song to "Lumen, Tycho".
  const row = results.getByTestId('track-row').filter({ hasText: 'Lumen, Tycho' }).first();
  await row.getByTestId('track-play').click();
  await page.getByTestId('search-close').click();
  await openNowPlaying(page);
  await page.getByTestId('np-artist').click();
  const chooser = page.getByTestId('artist-chooser');
  await expect(chooser).toBeVisible();
  await expect(chooser.getByTestId('chooser-artist')).toHaveText(['Lumen', 'Tycho']);
  await chooser.getByTestId('chooser-artist').nth(1).click();
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await expect(page.getByTestId('screen-artist')).toBeVisible();
  await expect(page.getByTestId('screen-artist').locator('.topbar-title')).toHaveText('Tycho');
  await expect(chooser).toBeHidden();
});

test.describe('an artist that searching their name does not find', () => {
  test.use({ musicOptions: { linkedArtist: 'Grover Washington, Jr.', unknownArtists: ['Grover Washington, Jr.'] } });
  test("a Global song's artist opens their page by channel", async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('search-fab').click();
    await page.getByTestId('mode-global').click();
    await page.getByTestId('search-input').fill('Grover Washington, Jr.');
    const row = page.getByTestId('global-results').getByTestId('track-row').first();
    await expect(row).toContainText('Grover Washington, Jr.');
    await row.getByTestId('track-play').click();
    await page.getByTestId('search-close').click();
    await openNowPlaying(page);
    await page.getByTestId('np-artist').click();
    await expect(page.getByTestId('artist-chooser')).toBeHidden();
    await expect(page.getByTestId('screen-artist').locator('.topbar-title')).toHaveText('Grover Washington, Jr.');
    await expect(page.getByTestId('artist-top').getByTestId('track-row').first()).toBeVisible();
    const pages = await musicCalls(page, 'artistPage');
    expect(pages).toEqual([['artistPage', expect.stringMatching(/^UC/)]]);
  });
});

// ---- Queue ---------------------------------------------------------------------------

/** ⋯ → Add to queue (or another item) on row i (a real tap: the fast scroller's thumb stays clear of ⋯). */
async function queue(page: Page, i: number, item = 'menu-add-queue') {
  await page.locator('[data-testid="track-more"]:visible').nth(i).click();
  await expect(page.getByTestId('track-menu')).toBeVisible();
  await page.getByTestId(item).click();
  // The sheet slides away; a tap meanwhile would land on its scrim.
  await expect(page.getByTestId('track-menu')).toBeHidden();
  await expect(page.locator('.sheet-wrap.open')).toHaveCount(0);
}

test('⋯ offers Add to queue right after Start radio, and no Play next: Add to queue is the one way to queue a song (QB8)', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await page.locator('[data-testid="track-more"]:visible').nth(5).click();
  const menu = page.getByTestId('track-menu');
  // YouTube Music's order: Start radio, then the queue.
  await expect(menu.locator('.sheet-item').nth(0)).toHaveAttribute('data-testid', 'menu-start-radio');
  await expect(menu.locator('.sheet-item').nth(1)).toHaveAttribute('data-testid', 'menu-add-queue');
  await expect(menu).not.toContainText('Play next');
});

test('⋯ → Add to queue puts songs under "Queued by you", right after the playing one, first in, first out; shuffle leaves them next (QB1, QB3, QB6)', async ({
  page,
}) => {
  await start(page);
  const titles = (await page.getByTestId('track-title').allTextContents()).map((t) => t.trim());
  // A list of one song, a genre's (the last tile of the Popular grid once it is whole), then its suggestions (A1).
  await page.getByTestId('tab-genres').click();
  const sub = page.getByTestId('screen-genres').locator('.topbar-sub');
  await expect(sub).toHaveText(/^\d+ genres on the Jukebox$/);
  const grid = page.getByTestId('genre-grid');
  await expect(grid.getByTestId('genre-tile')).toHaveCount(Number((await sub.textContent())!.split(' ')[0]));
  await grid.getByTestId('genre-tile').last().click();
  await expect(page.locator('[data-testid="track-row"]:visible')).toHaveCount(1);
  await page.locator('[data-testid="track-play"]:visible').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await page.getByTestId('tab-home').click();
  for (const i of [5, 6]) {
    await queue(page, i);
    await expect(page.getByTestId('toast').last()).toHaveText('Added to queue');
  }
  await openNowPlaying(page);
  const rows = page.getByTestId('upnext-row');
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  // Under their own heading, right after the playing song, in the order added; then Autoplay.
  await expect(page.locator('[data-testid="up-next"] ol > li').first()).toHaveAttribute('data-testid', 'upnext-queued-label');
  await expect(page.getByTestId('upnext-queued-label').locator('.upnext-title')).toHaveText('Queued by you');
  await expect(queued.locator('.row-title')).toHaveText([titles[5], titles[6]]);
  await expect(rows.nth(2)).toHaveAttribute('data-section', 'autoplay');
  // A screen reader hears it is queued, as an autoplay row says ", autoplay".
  await expect(queued.first().locator('.row-main')).toHaveAttribute('aria-label', new RegExp(`^Play ${titles[5]} by .+, queued$`));
  expect(await playerCalls(page, 'addToQueue')).toHaveLength(2);

  // With shuffle on they stay next, in their order: they are never shuffled (SH1, QB3).
  await page.getByTestId('np-shuffle').click();
  await expect(page.getByTestId('np-shuffle')).toHaveAttribute('aria-pressed', 'true');
  await expect(queued.locator('.row-title')).toHaveText([titles[5], titles[6]]);
  await expect(rows.nth(2)).toHaveAttribute('data-section', 'autoplay');
  // The first one plays: it is no longer queued (QB4).
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(titles[5]);
  await expect(queued.locator('.row-title')).toHaveText([titles[6]]);
});

test('a seek-bar drag held still before release still seeks, and the bar follows the next track', async ({ page }) => {
  await start(page);
  await playAndOpen(page);
  const pos = page.getByTestId('time-pos');
  // The fake player starts every track at 1:11 of 4:07.
  await expect(pos).toHaveText(/^1:1\d$/);
  const bar = (await page.getByTestId('seek').boundingBox())!;
  const y = bar.y + bar.height / 2;
  const xAt = (sec: number) => bar.x + (bar.width * sec) / 247;
  // Press on the thumb, drag to about 2:54, then hold still while the bar re-renders (the
  // clock ticks every second while playing) before letting go.
  await page.mouse.move(xAt(72), y);
  await page.mouse.down();
  await page.mouse.move(xAt(174), y, { steps: 8 });
  await page.waitForTimeout(1600);
  await page.mouse.up();
  await expect(pos).toHaveText(/^2:5\d$/);
  // One seek for the whole drag, when it ends (not one per step).
  expect(await page.evaluate(() => window.__ytSeeks)).toBe(1);
  // Next: the new track starts at 1:11 again, and the bar shows that, not the dragged spot.
  await page.getByTestId('np-next').click();
  await expect(pos).toHaveText(/^1:1\d$/);
  await expect.poll(async () => Number(await page.getByTestId('seek').inputValue())).toBeLessThan(80_000);
});

test('the Now Playing heart follows the track: liked on one, empty on the next, liked again back', async ({ page }) => {
  await start(page);
  await playAndOpen(page);
  const heart = page.getByTestId('np-like');
  const title = page.getByTestId('np-title');
  const first = (await title.textContent())!.trim();
  await heart.click();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('np-next').click();
  await expect(title).not.toHaveText(first);
  await expect(heart).toHaveAttribute('aria-pressed', 'false');
  // Previous restarts a track past its first seconds; the second one goes back.
  await page.getByTestId('np-prev').click();
  await page.getByTestId('np-prev').click();
  await expect(title).toHaveText(first);
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
});

test('a scroll that starts on the seek bar scrolls Now Playing and seeks nothing', async ({ page }) => {
  await start(page);
  await playAndOpen(page);
  const pos = page.getByTestId('time-pos');
  await expect(pos).toHaveText(/^1:1\d$/);
  const bar = (await page.getByTestId('seek').boundingBox())!;
  const scroller = page.locator('.np-scroll');
  const top0 = await scroller.evaluate((el) => el.scrollTop);
  // Everything the bar shows while the finger moves: no input, the time never jumps.
  await page.evaluate(() => {
    const w = window as unknown as { __seekInputs: number; __times: string[] };
    w.__seekInputs = 0;
    w.__times = [];
    document.querySelector('[data-testid="seek"]')!.addEventListener('input', () => w.__seekInputs++);
    const time = document.querySelector('[data-testid="time-pos"]')!;
    new MutationObserver(() => w.__times.push(time.textContent ?? '')).observe(time, { childList: true, characterData: true, subtree: true });
  });
  // A finger lands on the seek bar (right of the thumb) and pushes the sheet up.
  await touchDrag(page, bar.x + bar.width * 0.85, bar.y + bar.height / 2, bar.y + bar.height / 2 - 300, 300);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(top0 + 50);
  expect(await page.evaluate(() => window.__ytSeeks ?? 0)).toBe(0);
  await expect(pos).toHaveText(/^1:[12]\d$/);
  const seen = await page
    .evaluate(() => window as unknown as { __seekInputs: number; __times: string[] })
    .then(() =>
      page.evaluate(() => {
        const w = window as unknown as { __seekInputs: number; __times: string[] };
        return { inputs: w.__seekInputs, times: w.__times };
      }),
    );
  // The thumb never moved: no input from the bar, and only the playing time was shown.
  expect(seen.inputs).toBe(0);
  for (const t of seen.times) expect(t).toMatch(/^1:[12]\d$/);
});

test('the seek bar by touch: a sideways drag seeks once where it ends, a tap seeks there; keys still seek', async ({ page }) => {
  await start(page);
  await playAndOpen(page);
  const pos = page.getByTestId('time-pos');
  await expect(pos).toHaveText(/^1:1\d$/);
  const seeks = () => page.evaluate(() => window.__ytSeeks ?? 0);
  const bar = await box(page.getByTestId('seek'));
  const y = bar.y + bar.height / 2;
  // The thumb's travel: the bar less the thumb (20px), as drawn.
  const xAt = (sec: number) => bar.x + 10 + ((bar.width - 20) * sec) / 247;
  await touchSwipe(page, xAt(72), xAt(200), y, 300);
  await expect(pos).toHaveText(/^3:2[0-2]$/);
  expect(await seeks()).toBe(1);
  // A tap on the bar seeks to that spot.
  await touchTap(page, page.getByTestId('seek'));
  await expect(pos).toHaveText(/^2:0\d$/);
  expect(await seeks()).toBe(2);
  // Keyboard: the bar is still a slider.
  await page.getByTestId('seek').focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(seeks).toBe(3);
});

test('a swipe down closes Now Playing in one motion: on from the finger, never back up', async ({ page }) => {
  await start(page);
  await playAndOpen(page);
  const h = page.viewportSize()!.height;
  // Every frame from the release on: the sheet's offset, and when.
  await page.evaluate(() => {
    const w = window as unknown as { __frames: [number, number][]; __end: number; __start: number | null };
    w.__frames = [];
    w.__end = 0;
    w.__start = null;
    const np = document.querySelector<HTMLElement>('[data-testid="now-playing"]')!;
    window.addEventListener(
      'touchend',
      () => {
        w.__end = performance.now();
        const t0 = w.__end;
        const sample = () => {
          // When the closing motion itself began (same clock as performance.now()).
          const run = np.getAnimations().find((a) => (a as CSSTransition).transitionProperty === 'transform');
          if (w.__start === null && run?.startTime != null) w.__start = Number(run.startTime) - t0;
          const m = new DOMMatrix(getComputedStyle(np).transform);
          w.__frames.push([performance.now() - t0, m.m42]);
          if (performance.now() - t0 < 900) requestAnimationFrame(sample);
        };
        sample();
      },
      { capture: true, once: true },
    );
  });
  await touchDrag(page, 200, 150, 150 + h * 0.3, 240);
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __frames: [number, number][] }).__frames.at(-1)?.[0] ?? 0)).toBeGreaterThan(850);
  const { frames, began } = await page.evaluate(() => {
    const w = window as unknown as { __frames: [number, number][]; __start: number | null };
    return { frames: w.__frames, began: w.__start };
  });
  expect(began, 'the close is a transition').not.toBeNull();
  const start0 = frames[0][1];
  const sheet = await page.getByTestId('now-playing').evaluate((el) => el.clientHeight);
  // Never back up towards the top.
  for (let i = 1; i < frames.length; i++) expect(frames[i][1], `frame ${i}`).toBeGreaterThanOrEqual(frames[i - 1][1] - 0.5);
  // Straight on from the finger: well under way 80 ms into the motion (the old close stood
  // still that long on a slow-start curve, then sped off: two steps), and all the way down.
  // Timed from the motion's own start, not the release: a busy machine can draw the first
  // frames after the release late, which says nothing about the curve.
  // (The first frame from 80 ms on: on a busy machine none may come sooner.)
  const from = (ms: number) => frames.find(([t]) => t >= began! + ms)![1];
  expect((from(80) - start0) / (sheet - start0)).toBeGreaterThan(0.3);
  expect(frames.at(-1)![1]).toBeGreaterThanOrEqual(sheet - 1);
});

test('quick taps on the Now Playing heart leave one toast, about the last tap', async ({ page }) => {
  await start(page);
  await playAndOpen(page);
  const heart = page.getByTestId('np-like');
  for (let i = 0; i < 3; i++) await heart.click();
  await expect(heart).toHaveAttribute('aria-pressed', 'true');
  const toasts = page.getByTestId('toast');
  await expect(toasts).toHaveCount(1);
  await expect(toasts).toHaveText('Added to Liked');
  await heart.click();
  await expect(toasts).toHaveCount(1);
  await expect(toasts).toContainText('Removed from Liked');
  await expect(toasts).not.toContainText('songs');
});

test('a tapped suggestion plays where it is, and the songs you added stay next (J1, tests/spec/queue-rules.json)', async ({ page }) => {
  await start(page);
  // A genre's list, played to its last song: its suggestions follow (A1).
  await openGenres(page);
  await page.getByTestId('genre-tile').nth(5).click();
  const genre = page.getByTestId('screen-genre');
  await expect(genre.getByTestId('track-row').nth(3)).toBeVisible();
  await page.locator('[data-testid="genre-play-all"]:visible').click();
  await openNowPlaying(page);
  await toListEnd(page);
  await page.getByTestId('np-close').click();
  const titles = (await genre.getByTestId('track-title').allTextContents()).map((t) => t.trim());
  for (const i of [1, 2]) {
    await genre.getByTestId('track-more').nth(i).click();
    await page.getByTestId('menu-add-queue').click();
    await expect(page.locator('.sheet-wrap.open')).toHaveCount(0);
  }
  await openNowPlaying(page);
  // Jump to a suggestion further down: it plays where it is, and the queued songs stay right after it (J1, QB3).
  const target = page.locator('[data-testid="upnext-row"][data-section="autoplay"]').nth(2);
  const pick = (await target.locator('.row-title').textContent())!.trim();
  await target.locator('.row-main').click();
  await expect(page.getByTestId('np-title')).toHaveText(pick);
  const rows = nextRows(page);
  await expect(rows.nth(0).locator('.row-title')).toHaveText(titles[1]);
  await expect(rows.nth(1).locator('.row-title')).toHaveText(titles[2]);
  await expect(page.locator('[data-testid="upnext-row"][data-section="queued"]')).toHaveCount(2);
});

// ---- Lyrics --------------------------------------------------------------------------

test('lyrics replace the art: synced lines follow the position, a tap seeks, other scripts and states', async ({ page }) => {
  await start(page);
  await setLyricsMode(page, 'greek');
  await playAndOpen(page, 0);
  const artBox = (await page.locator('.np-art .dos-frame').boundingBox())!;
  await page.getByTestId('np-art').click();
  const panel = page.getByTestId('np-lyrics');
  await expect(panel).toHaveAttribute('data-kind', 'synced');
  const lyrBox = (await page.locator('.np-art .dos-frame').boundingBox())!;
  expect(Math.abs(lyrBox.width - artBox.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(lyrBox.height - artBox.height)).toBeLessThanOrEqual(1);
  await expect(page.getByTestId('lyrics-credit')).toHaveText('Lyrics: LRCLIB');
  await expect(panel).toContainText('Το φεγγάρι λάμπει');

  // The fake player starts at 71 s: lines are 4 s apart.
  const synced = page.getByTestId('lyrics-synced');
  await expect.poll(async () => Number(await synced.getAttribute('data-current'))).toBeGreaterThanOrEqual(17);
  const current = page.locator('.lyr-line.on');
  if (await current.count()) await expect(current).toBeInViewport();

  // Tap a line: seeks there. A tap that lands while the panel glides to the next line
  // only stops it (clickGuard), so tap again if it did.
  const line = page.locator('.lyr-line[data-i="40"]');
  await expect(async () => {
    await line.click();
    await expect.poll(async () => Number(await synced.getAttribute('data-current')), { timeout: 2000 }).toBeGreaterThanOrEqual(40);
  }).toPass();
  await expect(line).toHaveClass(/\bon\b/);
  await expect(page.getByTestId('time-pos')).toHaveText(/^2:4\d$/);
  for (const d of await page.getByTestId('lyric-line').evaluateAll((els) => els.slice(0, 5).map((e) => e.getAttribute('dir')))) expect(d).toBe('auto');

  // Arabic (right to left) on the next track; the panel stays open.
  await setLyricsMode(page, 'arabic');
  await page.getByTestId('np-next').click();
  await expect(panel).toContainText('القمر يضيء فوق البحر');
  const rtl = await page
    .getByTestId('lyric-line')
    .first()
    .evaluate((el) => el.matches(':dir(rtl)') && getComputedStyle(el).direction === 'rtl');
  expect(rtl).toBe(true);

  await setLyricsMode(page, 'japanese');
  await page.getByTestId('np-next').click();
  await expect(panel).toContainText('夜の街に光が揺れる');
  await expect(page.getByTestId('lyrics-credit')).toHaveText('Lyrics: LyricFind');

  await setLyricsMode(page, 'spanish');
  await page.getByTestId('np-next').click();
  await expect(panel).toContainText('Bajo la luna bailamos');

  await setLyricsMode(page, 'plain');
  await page.getByTestId('np-next').click();
  await expect(panel).toHaveAttribute('data-kind', 'plain');
  await expect(panel).toContainText('Hold the tape and press rewind');

  await setLyricsMode(page, 'none');
  await page.getByTestId('np-next').click();
  await expect(panel).toHaveAttribute('data-kind', 'none');
  await expect(page.getByTestId('lyrics-state')).toHaveText('No lyrics found');

  await setLyricsMode(page, 'instrumental');
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('lyrics-state')).toContainText('Instrumental');

  const req = (await musicCalls(page, 'lyrics')).map((c) => c[1] as { ytId: string; title: string; durationSec?: number });
  expect(req.length).toBeGreaterThanOrEqual(7);
  for (const r of req) {
    expect(r.ytId).toMatch(/^[A-Za-z0-9_-]{11}$/);
    expect(r.title).not.toMatch(/official (music )?video/i);
    // Each next track's lyrics are asked for with its length (a closer match), not without.
    expect(r.durationSec, r.title).toBeGreaterThan(0);
  }

  await page.getByTestId('np-lyrics-toggle').click();
  await expect(page.getByTestId('np-lyrics')).toHaveCount(0);
  await expect(page.getByTestId('np-art')).toBeVisible();
  expect(await page.getByTestId('now-playing').innerText()).not.toMatch(/youtube/i);
});

test('lyrics kept ahead of playing, looked up without the length, show at once and are matched again with it', async ({ page }) => {
  await start(page);
  const id = (await page.getByTestId('track-row').first().getAttribute('data-track-id'))!;
  await page.evaluate(
    ([key, v]) => localStorage.setItem(key, v),
    [
      fileKey('cache/cyberjuke-cache/lyrics.json'),
      JSON.stringify([[id, { at: Date.now(), l: { found: true, plain: 'Another version of it' }, nd: true, mx: true }]]),
    ],
  );
  await page.reload();
  await waitForTracks(page);
  await setLyricsMode(page, 'spanish');
  await playAndOpen(page, 0);
  await page.getByTestId('np-lyrics-toggle').click();
  await expect(page.getByTestId('np-lyrics')).toContainText('Bajo la luna bailamos');
  const asked = (await musicCalls(page, 'lyrics')).map((c) => (c[1] as { durationSec?: number }).durationSec);
  expect(asked).toHaveLength(1);
  expect(asked[0]).toBeGreaterThan(0);
});

test('lyrics are fetched only while the lyrics panel shows', async ({ page }) => {
  await start(page);
  await setLyricsMode(page, 'spanish');
  await playAndOpen(page, 0);
  await page.getByTestId('np-lyrics-toggle').click();
  await expect(page.getByTestId('lyrics-synced')).toBeVisible();
  const lyricsCalls = async () => (await musicCalls(page, 'lyrics')).length;
  const n = await lyricsCalls();
  expect(n).toBe(1);
  // Closed sheet (lyrics still chosen): skipping tracks looks nothing up.
  await page.getByTestId('np-close').click();
  await expect(page.getByTestId('np-lyrics')).toHaveCount(0);
  const title = await page.getByTestId('mini-title').textContent();
  await page.getByTestId('mini-next').click();
  await expect(page.getByTestId('mini-title')).not.toHaveText(title!);
  await page.getByTestId('mini-next').click();
  expect(await lyricsCalls()).toBe(n);
  // Opening it again fetches the current track's.
  await openNowPlaying(page);
  await expect(page.getByTestId('np-lyrics')).toHaveAttribute('data-kind', 'synced');
  expect(await lyricsCalls()).toBe(n + 1);
});

test('scrolling the lyrics by hand pauses the auto-scroll', async ({ page }) => {
  await start(page);
  await setLyricsMode(page, 'spanish');
  await playAndOpen(page, 0);
  await page.getByTestId('np-lyrics-toggle').click();
  const synced = page.getByTestId('lyrics-synced');
  await expect(synced).toBeVisible();
  // Auto-scroll has centred the current line.
  await expect.poll(() => synced.evaluate((el) => el.scrollTop)).toBeGreaterThan(50);
  // Scroll to the top by hand and watch for 2.5 s of the 4 s pause, all inside the
  // page (no round trips eating into the pause on a busy machine).
  const seen = await synced.evaluate(async (el) => {
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: -2000, bubbles: true }));
    el.scrollTo({ top: 0, behavior: 'auto' });
    const tops: number[] = [];
    const t0 = performance.now();
    await new Promise<void>((r) => {
      const tick = () => {
        tops.push(el.scrollTop);
        if (performance.now() - t0 < 2500) requestAnimationFrame(tick);
        else r();
      };
      requestAnimationFrame(tick);
    });
    return tops;
  });
  expect(seen.length).toBeGreaterThan(10);
  // Near the top (an auto-scroll already in flight may stop a few px short), and still there:
  // nothing scrolled it back during the pause.
  expect(seen[0]).toBeLessThan(20);
  expect(new Set(seen)).toEqual(new Set([seen[0]]));
  // After the pause it centres the current line again.
  await expect.poll(() => synced.evaluate((el) => el.scrollTop), { timeout: 8000 }).toBeGreaterThan(50);
});

// ---- Share ---------------------------------------------------------------------------

test('Share in the ⋯ menu shares the track title, artist and music.youtube.com link', async ({ page }) => {
  await start(page);
  await playAndOpen(page, 0);
  const src = (await page.locator('.np-art img').getAttribute('src'))!;
  const ytId = /\/vi\/([^/]+)\//.exec(src)![1];
  const title = (await page.getByTestId('np-title').innerText()).trim();
  await page.getByTestId('np-more').click();
  // One Share item: the track link (no separate "Share post").
  await expect(page.getByTestId('menu-share')).toHaveText('Share');
  await expect(page.getByTestId('track-menu').getByRole('button', { name: /share/i })).toHaveCount(1);
  await page.getByTestId('menu-share').click();
  await expect(page.getByTestId('track-menu')).not.toBeVisible();
  const shares = (await musicCalls(page, 'share')).map((c) => c[1] as { title: string; text: string; url: string });
  expect(shares).toHaveLength(1);
  expect(shares[0].url).toBe(`https://music.youtube.com/watch?v=${ytId}`);
  expect(shares[0].title.startsWith(title)).toBe(true);
  expect(shares[0].text).toBe(shares[0].title);
  await page.getByTestId('np-close').click();
  await page.getByTestId('track-more').nth(3).click();
  await expect(page.getByTestId('menu-share')).toBeVisible();
});

test("the Now Playing genre is a tappable chip, as Home's genres are, and takes a tap a little above or below it (44px target)", async ({ page }) => {
  await start(page);
  const chip = await page.getByTestId('chip-all').evaluate((el) => {
    const c = getComputedStyle(el);
    return { radius: c.borderRadius, border: c.borderTopWidth, underline: c.textDecorationLine };
  });
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  const tag = page.getByTestId('np-genre');
  // It opens the genre: the look of Home's chips, not of the static tags in rows.
  const look = await tag.evaluate((el) => {
    const c = getComputedStyle(el);
    return { radius: c.borderRadius, border: c.borderTopWidth, underline: c.textDecorationLine };
  });
  expect(look).toEqual(chip);
  // At the height of a row's tag: the chip doesn't make Now Playing taller.
  const b = (await tag.boundingBox())!;
  expect(b.height).toBeLessThanOrEqual(22);
  expect((await page.locator('.np-tags').boundingBox())!.height).toBeLessThanOrEqual(22);
  const reach = (44 - b.height) / 2 - 1;
  const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid="np-genre"]') != null, [b.x + b.width / 2, b.y - reach]);
  expect(hit).toBe(true);
  expect(
    await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid="np-genre"]') != null, [b.x + b.width / 2, b.y + b.height + reach]),
  ).toBe(true);
});

test("Now Playing's toggles keep one name and say their state with aria-pressed; Repeat, with three states, says its state in its name", async ({ page }) => {
  await start(page);
  const title = (await page.getByTestId('track-title').first().textContent())!.trim();
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  const shuffle = page.getByTestId('np-shuffle');
  await expect(shuffle).toHaveAttribute('aria-label', 'Shuffle');
  await expect(shuffle).toHaveAttribute('aria-pressed', 'false');
  await shuffle.click();
  await expect(shuffle).toHaveAttribute('aria-pressed', 'true');
  await expect(shuffle).toHaveAttribute('aria-label', 'Shuffle');
  // Its visible label stays "[lyrics]" (a name holds what it shows); on, it's lit, as Shuffle is.
  const lyrics = page.getByTestId('np-lyrics-toggle');
  await expect(lyrics).toHaveAttribute('aria-label', 'Lyrics');
  await expect(lyrics).toHaveAttribute('aria-pressed', 'false');
  await expect(lyrics).toHaveText('[lyrics]');
  await expect(lyrics).not.toHaveClass(/\bon\b/);
  await lyrics.click();
  await expect(lyrics).toHaveAttribute('aria-pressed', 'true');
  await expect(lyrics).toHaveAttribute('aria-label', 'Lyrics');
  await expect(lyrics).toHaveText('[lyrics]');
  await expect(lyrics).toHaveClass(/\bon\b/);
  const repeat = page.getByTestId('np-repeat');
  await expect(repeat).toHaveAttribute('aria-label', 'Repeat off');
  await expect(repeat).not.toHaveAttribute('aria-pressed');
  await repeat.click();
  await expect(repeat).toHaveAttribute('aria-label', 'Repeat one');
  await expect(repeat).not.toHaveAttribute('aria-pressed');
  // Its ⋯, as every ⋯: names what it's for and that it opens a dialog.
  const more = page.getByTestId('np-more');
  await expect(more).toHaveAttribute('aria-label', `More options for ${title}`);
  await expect(more).toHaveAttribute('aria-haspopup', 'dialog');
});

test('Up next from the keyboard: a row focused just under the pinned header is scrolled clear of it, by Tab and after a move', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  await expect(rows.nth(12)).toBeVisible();
  /** Scrolls Now Playing so row k sits under the pinned header, but for its last 12px. */
  const underHead = (k: number) =>
    rows.nth(k).evaluate((row) => {
      const scroll = row.closest('.np-scroll')!;
      const head = scroll.querySelector('.np-head')!;
      const r = row.getBoundingClientRect();
      scroll.scrollTop += r.top - (head.getBoundingClientRect().bottom - r.height + 12);
    });
  /** Whether what has focus shows: its middle isn't under the header. */
  const focusShows = () =>
    page.evaluate(() => {
      const a = document.activeElement as HTMLElement;
      const r = a.getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.np-head') == null;
    });
  // Shift+Tab from row 7 into row 6's last button (its handle), under the header.
  await underHead(6);
  await rows
    .nth(7)
    .locator('.row-main')
    .evaluate((b: HTMLElement) => b.focus({ preventScroll: true }));
  await underHead(6);
  await page.keyboard.press('Shift+Tab');
  await expect(rows.nth(6).getByTestId('upnext-drag')).toBeFocused();
  expect(await focusShows()).toBe(true);
  // ↑ on row 9's handle moves it to row 8's place, under the header: focus follows it there, and it shows.
  const id = (await rows.nth(9).getAttribute('data-track-id'))!;
  await underHead(8);
  await rows
    .nth(9)
    .getByTestId('upnext-drag')
    .evaluate((b: HTMLElement) => b.focus({ preventScroll: true }));
  await underHead(8);
  await page.keyboard.press('ArrowUp');
  await expect(rows.nth(8)).toHaveAttribute('data-track-id', id);
  await expect(rows.nth(8).getByTestId('upnext-drag')).toBeFocused();
  await expect.poll(focusShows).toBe(true);
});

test('Up next from the keyboard: focus follows a moved row, and goes to the next row after a removal', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  // A Home tap: its radio's own songs.
  const rows = page.locator('[data-testid="upnext-row"][data-section="list"]');
  const id = (await rows.nth(1).getAttribute('data-track-id'))!;
  const focused = () =>
    page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return `${a?.dataset.testid}:${a?.closest('[data-testid="upnext-row"]')?.getAttribute('data-track-id')}`;
    });
  await rows.nth(1).getByTestId('upnext-drag').focus();
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(2)).toHaveAttribute('data-track-id', id);
  await expect.poll(focused).toBe(`upnext-drag:${id}`);
  await page.keyboard.press('ArrowUp');
  await expect(rows.nth(1)).toHaveAttribute('data-track-id', id);
  await expect.poll(focused).toBe(`upnext-drag:${id}`);

  const after = (await rows.nth(2).getAttribute('data-track-id'))!;
  await rows.nth(1).getByTestId('upnext-remove').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(`[data-testid="upnext-row"][data-track-id="${id}"]`)).toHaveCount(0);
  await expect.poll(focused).toBe(`upnext-remove:${after}`);
});

test('Up next from the keyboard: removing the only row of its part moves focus to the next row', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  // One song queued by you: the only row under Queued by you.
  await queue(page, 3);
  await openNowPlaying(page);
  const queued = page.locator('[data-testid="upnext-row"][data-section="queued"]');
  await expect(queued).toHaveCount(1);
  const next = (await page.locator('[data-testid="upnext-row"][data-section="list"]').first().getAttribute('data-track-id'))!;
  await queued.getByTestId('upnext-remove').focus();
  await page.keyboard.press('Enter');
  await expect(queued).toHaveCount(0);
  // Its heading went with it: focus goes on to the next row, not off the page.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        return `${a?.dataset.testid}:${a?.closest('li')?.getAttribute('data-track-id')}`;
      }),
    )
    .toBe(`upnext-remove:${next}`);
});

test('in Now Playing an Undo message sits at the bottom, and Up next scrolls clear of it', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  const rows = page.getByTestId('upnext-row');
  await expect(rows.nth(3)).toBeVisible();
  await rows.first().getByTestId('upnext-remove').click();
  const toast = page.getByTestId('toast');
  await expect(toast).toContainText('Removed from Up next');
  const t = await box(toast);
  const vh = page.viewportSize()!.height;
  expect(vh - (t.y + t.height)).toBeLessThanOrEqual(30);
  // At the end of Up next, the last row's buttons are all above the message.
  await page.locator('.np-scroll').evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const last = rows.last();
  for (const id of ['upnext-drag', 'upnext-remove']) {
    const b = await box(last.getByTestId(id));
    expect(b.y + b.height, id).toBeLessThanOrEqual(t.y);
  }
});

test('closing Now Playing gives focus back to the mini player, keeps the app inert only while open, and takes the next tap', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid ?? document.activeElement?.tagName);
  const inert = () => page.locator('.app').evaluate((el) => (el as HTMLElement).inert);
  for (const how of ['button', 'escape', 'swipe'] as const) {
    await page.getByTestId('mini-open').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
    await expect.poll(inert).toBe(true);
    if (how === 'button') {
      await page.getByTestId('np-close').focus();
      await page.keyboard.press('Enter');
    } else if (how === 'escape') await page.keyboard.press('Escape');
    else await touchDrag(page, 200, 150, 150 + page.viewportSize()!.height * 0.35, 200);
    await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
    await expect.poll(focused, how).toBe('mini-open');
    await expect.poll(inert, how).toBe(false);
  }
  // A tab tapped straight after a flick-close works (the app isn't inert for long).
  await page.getByTestId('mini-open').click();
  await expect.poll(inert).toBe(true);
  await touchDrag(page, 200, 150, 250, 60, 4, true);
  await page.waitForTimeout(80);
  await touchTap(page, page.getByTestId('tab-genres'));
  await expect(page.getByTestId('tab-genres')).toHaveClass(/\bon\b/);
});

test('the app behind Now Playing is drawn only while the sheet is on the move', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  const drawn = () => page.locator('.app').evaluate((el) => getComputedStyle(el).contentVisibility !== 'hidden');
  // Every frame: the sheet away from the top with nothing drawn behind it would show a gap.
  await page.evaluate(() => {
    const w = window as unknown as { gaps: number };
    w.gaps = 0;
    const look = () => {
      const top = document.querySelector('.np')!.getBoundingClientRect().top;
      if (top > 0.5 && getComputedStyle(document.querySelector('.app')!).contentVisibility === 'hidden') w.gaps++;
      requestAnimationFrame(look);
    };
    look();
  });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...ys: number[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: ys.map((y) => ({ x: 200, y })) });
  await openNowPlaying(page);
  await expect.poll(drawn).toBe(false);

  // Dragged a little and let go, slowly (not a flick): it springs back.
  await touch('touchStart', 150);
  for (const y of [170, 190, 210]) await touch('touchMove', y);
  expect(await drawn()).toBe(true);
  await page.waitForTimeout(200);
  await touch('touchMove', 205);
  await touch('touchEnd');
  await expect.poll(() => page.locator('.np').evaluate((el) => el.getBoundingClientRect().top)).toBe(0);
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  await expect.poll(drawn).toBe(false);

  // Closed by its button, by Back, by a swipe; the last time without motion.
  await page.getByTestId('np-close').click();
  await expect.poll(drawn).toBe(true);
  await openNowPlaying(page);
  await expect.poll(drawn).toBe(false);
  await androidBack(page);
  await expect.poll(drawn).toBe(true);
  await openNowPlaying(page);
  await expect.poll(drawn).toBe(false);
  await touchDrag(page, 200, 150, 150 + page.viewportSize()!.height * 0.35, 200);
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await expect.poll(drawn).toBe(true);
  await expect(page.getByTestId('now-playing')).toBeHidden();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openNowPlaying(page);
  await expect.poll(drawn).toBe(false);
  await page.getByTestId('np-close').click();
  await expect.poll(drawn).toBe(true);
  await expect(page.locator('.app')).toHaveJSProperty('inert', false);
  expect(await page.evaluate(() => (window as unknown as { gaps: number }).gaps)).toBe(0);
});

test("a second finger, or a drag whose end never comes, doesn't leave Now Playing part-way down", async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  const top = () => page.locator('.np').evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await expect.poll(top).toBe(0);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...ys: number[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: ys.map((y, id) => ({ x: 200 + id * 60, y, id })) });
  await touch('touchStart', 150);
  for (const y of [170, 190, 210]) await touch('touchMove', y);
  await touch('touchStart', 210, 300);
  await page.waitForTimeout(200);
  await touch('touchMove', 200, 300);
  expect(await top()).toBe(50);
  await touch('touchEnd');
  await expect.poll(top).toBe(0);

  // What the finger is on is taken away mid-drag (the song changed): its touchend never reaches the sheet.
  await touch('touchStart', 150);
  for (const y of [170, 190, 210]) await touch('touchMove', y);
  await page.waitForTimeout(200);
  await touch('touchMove', 205);
  await page.evaluate(() => document.elementFromPoint(200, 205)!.remove());
  expect(await top()).toBe(55);
  await touch('touchEnd');
  await expect.poll(top).toBe(0);
});

test('a menu opened while Now Playing slides in and closed after leaves the app behind inert', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  const inert = () => page.locator('.app').evaluate((el) => (el as HTMLElement).inert);
  // ⋯ straight away, while the sheet is still sliding in (before the app behind is inert).
  await page.evaluate(() => {
    (document.querySelector('[data-testid="mini-open"]') as HTMLElement).click();
    // Next frame: the sheet has its content, and is only starting to move.
    requestAnimationFrame(() => (document.querySelector('[data-testid="np-more"]') as HTMLElement).click());
  });
  await expect(page.getByTestId('track-menu')).toBeVisible();
  await expect.poll(inert).toBe(true);
  // Closed once Now Playing has settled: the app must stay inert under the open sheet.
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('track-menu')).toBeHidden();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  await page.waitForTimeout(300);
  expect(await inert()).toBe(true);
});

test('the seek bar: a second finger seeks; the mouse then the keys; a drag through a track change seeks nothing', async ({ page }) => {
  await start(page);
  await playAndOpen(page);
  const pos = page.getByTestId('time-pos');
  await expect(pos).toHaveText(/^1:1\d$/);
  const seeks = () => page.evaluate(() => window.__ytSeeks ?? 0);
  const bar = await box(page.getByTestId('seek'));
  const y = bar.y + bar.height / 2;
  const xAt = (sec: number) => bar.x + 10 + ((bar.width - 20) * sec) / 247;

  // A thumb resting elsewhere on the screen, a second finger drags the bar.
  const cdp = await page.context().newCDPSession(page);
  const rest = { x: 30, y: 420, id: 1 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [rest] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [rest, { x: xAt(50), y, id: 2 }] });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [rest, { x: xAt(50 + (150 * i) / 8), y, id: 2 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [rest] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expect(pos).toHaveText(/^3:2[0-2]$/);
  expect(await seeks()).toBe(1);

  // A mouse click on the bar seeks there, and leaves the keys working it.
  await page.mouse.click(xAt(100), y);
  await expect.poll(seeks).toBe(2);
  await page.keyboard.press('ArrowRight');
  await expect.poll(seeks).toBe(3);

  // A finger dragging when the next track starts: letting go seeks nothing on the new one.
  const drag = await page.context().newCDPSession(page);
  const at = (x: number) => [{ x, y, id: 3 }];
  await drag.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(xAt(60)) });
  for (let i = 1; i <= 4; i++) await drag.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(xAt(60 + 20 * i)) });
  const title = await page.getByTestId('np-title').textContent();
  await page.evaluate(() => (document.querySelector('[data-testid="np-next"]') as HTMLElement).click());
  await expect(page.getByTestId('np-title')).not.toHaveText(title!);
  for (let i = 5; i <= 8; i++) await drag.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(xAt(60 + 20 * i)) });
  await drag.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await drag.detach();
  await page.waitForTimeout(300);
  expect(await seeks()).toBe(3);
  await expect(pos).toHaveText(/^1:1\d$/);
});

test("Now Playing's ♥ lines up with Repeat below it, as far from the edge as the title side", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  const right = (id: string) =>
    page
      .getByTestId(id)
      .locator('svg')
      .evaluate((el) => Math.round(el.getBoundingClientRect().right));
  await expect.poll(() => right('np-like')).toBe(await right('np-repeat'));
});

test('Back from a page opened in Now Playing (its artist) gives focus to the page underneath, not to nothing', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  await page.getByTestId('np-artist').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('screen-artist').locator('h1.topbar-title')).toBeFocused();
  // What opened it is in Now Playing, closed now: focus goes to Home's title instead.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('screen-home').locator('h1.topbar-title')).toBeFocused();
});

test('"Playing from" a genre opens its page; a song\'s radio from Home has no page to open', async ({ page }) => {
  await start(page);
  // Home's rows play a song's radio: text only.
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  await expect(page.getByTestId('np-from')).toContainText('Playing from');
  await expect(page.getByTestId('np-from-open')).toHaveCount(0);
  // In the middle, under "Now Playing".
  const middle = (sel: string) =>
    page.locator(sel).evaluate((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      const b = r.getBoundingClientRect();
      return (b.left + b.right) / 2;
    });
  expect(Math.abs((await middle('.np-from .marquee-text')) - (await middle('.np-kicker')))).toBeLessThan(2);
  await page.getByTestId('np-close').click();

  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-grid').locator('[data-testid="genre-tile"][data-genre="pop"]').click();
  const genre = page.getByTestId('screen-genre');
  await genre.getByTestId('track-play').first().click();
  await page.getByTestId('tab-home').click();
  await openNowPlaying(page);
  await page.getByTestId('np-from-open').click();
  await expect(page.getByTestId('now-playing')).toBeHidden();
  await expect(page.locator('[data-testid="screen-genre"]:visible .topbar-title')).toHaveText('pop');
});

test("Sleep timer: picked on its wheel in Now Playing's ⋯, it counts down there and in the mini player (zZ), and pauses at 0:00", async ({ page }) => {
  await clockStart(page);
  await start(page);
  // A row's ⋯ is about that song: no Sleep timer.
  await page.locator('[data-testid="track-more"]:visible').first().click();
  await expect(page.getByTestId('track-menu')).toBeVisible();
  await expect(page.getByTestId('menu-sleep')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await playAndOpen(page, 0);
  await expect(page.getByTestId('np-toggle')).toHaveAccessibleName('Pause');
  await expect(page.getByTestId('np-sleep')).toHaveCount(0);

  await page.getByTestId('np-more').click();
  await expect(page.getByTestId('menu-sleep')).toHaveText('Sleep timer');
  await page.getByTestId('menu-sleep').click();
  const sheet = page.getByTestId('sleep-sheet');
  const choices = sheet.getByTestId('sleep-choice');
  await expect(choices).toHaveText(['5 min', '10 min', '15 min', '30 min', '45 min', '1 hour', '1 h 30', '2 hours', 'End of track']);
  // It opens on 30 min; a tap on another brings it to the middle.
  await expect(choices.filter({ hasText: '30 min' })).toHaveAttribute('aria-checked', 'true');
  await choices.filter({ hasText: '15 min' }).click();
  await expect(choices.filter({ hasText: '15 min' })).toHaveAttribute('aria-checked', 'true');
  await sheet.getByTestId('sleep-start').click();
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('toast')).toHaveText('Sleep timer: 15 min');
  expect(await playerCalls(page, 'setSleepTimer')).toEqual([['setSleepTimer', { minutes: 15, endOfTrack: false }]]);
  const box = page.getByTestId('np-sleep');
  await expect(box).toHaveText('15:00');
  await expect(box).toHaveAccessibleName('Sleep timer: 15:00 left');
  // It opens the timer's sheet, and says so, as Add to playlist and ⋯ beside it do.
  await expect(box).toHaveAttribute('aria-haspopup', 'dialog');
  await page.getByTestId('np-more').click();
  await expect(page.getByTestId('menu-sleep')).toHaveText('Sleep timer · 15:00');
  await page.keyboard.press('Escape');

  await page.clock.runFor(5 * 60_000);
  await expect(box).toHaveText('10:00');
  await page.getByTestId('np-close').click();
  // In the mini player zZ sits on the cover's corner, with no time (maintainer, 2026-12-10); a tap opens Now Playing.
  const mini = page.getByTestId('mini-open').locator('.mini-art').getByTestId('mini-sleep');
  await expect(mini).toBeVisible();
  await expect(mini).toHaveText('');
  await expect(page.getByTestId('mini-open')).toHaveAccessibleName(/Sleep timer on\. Open Now Playing$/);
  await mini.click();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  await expect(page.getByTestId('sleep-sheet')).toBeHidden();
  await page.getByTestId('np-close').click();
  await page.clock.runFor(10 * 60_000);
  await expect(page.getByTestId('mini-toggle')).toHaveAccessibleName('Play');
  await expect(mini).toHaveCount(0);
});

test('Sleep timer: its wheel is a radio group; moving focus along it (TalkBack, a keyboard) scrolls it but chooses nothing, a tap does', async ({ page }) => {
  await start(page);
  await playAndOpen(page, 0);
  await page.getByTestId('np-more').click();
  await page.getByTestId('menu-sleep').click();
  const sheet = page.getByTestId('sleep-sheet');
  await expect(sheet.getByRole('radiogroup')).toBeVisible();
  const choices = sheet.getByRole('radio');
  await expect(choices.filter({ hasText: '30 min' })).toHaveAttribute('aria-checked', 'true');
  const far = choices.filter({ hasText: '2 hours' });
  await far.focus();
  await expect.poll(() => sheet.getByTestId('sleep-wheel').evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  await expect(choices.filter({ hasText: '30 min' })).toHaveAttribute('aria-checked', 'true');
  await expect(far).toHaveAttribute('aria-checked', 'false');
  await far.click();
  await expect(far).toHaveAttribute('aria-checked', 'true');
});

test('Sleep timer: scrolled to End of track, it counts down the song; Back closes the wheel; [Turn off] by [Cancel]', async ({ page }) => {
  await start(page);
  await playAndOpen(page, 0);
  await page.getByTestId('np-more').click();
  await page.getByTestId('menu-sleep').click();
  const sheet = page.getByTestId('sleep-sheet');
  // Nothing to turn off yet.
  await expect(sheet.getByTestId('sleep-off')).toHaveCount(0);
  // Back closes the sheet, as every sheet's, and only it: Now Playing stays.
  await androidBack(page);
  await expect(sheet).toBeHidden();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  await page.getByTestId('np-more').click();
  await page.getByTestId('menu-sleep').click();
  // Scrolled to its end, the wheel's middle is End of track.
  // A finger swipe chooses (a scroll that moving focus makes doesn't: see the radio group's test).
  // Once the sheet has slid in: on screen, and in the same place twice running.
  const height = page.viewportSize()!.height;
  let wheel = (await sheet.getByTestId('sleep-wheel').boundingBox())!;
  await expect
    .poll(async () => {
      const was = wheel.y;
      wheel = (await sheet.getByTestId('sleep-wheel').boundingBox())!;
      return wheel.y === was && wheel.y + wheel.height <= height;
    })
    .toBe(true);
  const end = sheet.getByTestId('sleep-choice').filter({ hasText: 'End of track' });
  await expect(async () => {
    await touchDrag(page, wheel.x + wheel.width / 2, wheel.y + wheel.height - 4, wheel.y + 4, 150);
    await expect(end).toHaveAttribute('aria-checked', 'true', { timeout: 600 });
  }).toPass();
  await sheet.getByTestId('sleep-start').click();
  await expect(page.getByTestId('toast')).toHaveText('Sleep timer: end of track');
  const box = page.getByTestId('np-sleep');
  await expect(box).toHaveText(/^\d+:\d\d$/);
  await box.click();
  // Crossfade is Off (its default): no fade, so the sheet doesn't promise one.
  await expect(sheet.locator('.sheet-head .row-artist')).toHaveText('Stops at the end of this track');
  await expect(sheet.locator('.sheet-cancel button')).toHaveText(['[Cancel]', '[Turn off]', '[Start]']);
  await sheet.getByTestId('sleep-off').click();
  await expect(page.getByTestId('toast').filter({ hasText: 'Sleep timer off' })).toBeVisible();
  await expect(box).toHaveCount(0);
  expect((await playerCalls(page, 'setSleepTimer')).map((c) => c[1])).toEqual([
    { minutes: 0, endOfTrack: true },
    { minutes: 0, endOfTrack: false },
  ]);
});

test('Sleep timer: with Crossfade on, it fades out over that length, and the sheet says so', async ({ page }) => {
  await seedStorage(page, { [SETTINGS_KEY]: { crossfadeMs: 6000, version: 3 } });
  await start(page);
  await playAndOpen(page, 0);
  await page.getByTestId('np-more').click();
  await page.getByTestId('menu-sleep').click();
  const sheet = page.getByTestId('sleep-sheet');
  await sheet.getByTestId('sleep-start').click();
  await expect(sheet).toBeHidden();
  await page.getByTestId('np-sleep').click();
  await expect(sheet.locator('.sheet-head .row-artist')).toHaveText(/^Stops in \d+:\d\d, fading out$/);
});

test("Sleep timer: closing the player turns it off, so music played later doesn't stop unexplained", async ({ page }) => {
  await clockStart(page);
  await start(page);
  await playAndOpen(page, 0);
  await page.getByTestId('np-more').click();
  await page.getByTestId('menu-sleep').click();
  await page.getByTestId('sleep-start').click();
  await expect(page.getByTestId('np-sleep')).toBeVisible();
  await page.getByTestId('np-toggle').click();
  await page.getByTestId('np-more').click();
  await page.getByTestId('menu-close-player').click();
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
  // The close settles once its Undo is gone (playing again before that only brings the player back).
  await page.clock.runFor(30_000);
  await expect(page.getByTestId('toast')).toHaveCount(0);
  await page.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await expect(page.getByTestId('mini-sleep')).toHaveCount(0);
});

test("Sleep timer: its chip sits right-aligned in the genre row, ending where the seek bar does, a 48px target that leaves Like and the seek bar theirs; it shows while waiting for the network; the wheel's rows are 48px", async ({
  page,
}) => {
  await start(page);
  await playAndOpen(page, 0);
  await page.getByTestId('np-more').click();
  await page.getByTestId('menu-sleep').click();
  for (const b of await page.getByTestId('sleep-choice').all()) expect((await box(b)).height).toBeGreaterThanOrEqual(48);
  await page.getByTestId('sleep-start').click();
  const chip = page.getByTestId('np-sleep');
  await expect(chip).toBeVisible();
  const c = await box(chip);
  // Its right edge lines up with the seek bar's end (and the time under it), not the icons' column.
  const seek = await box(page.getByTestId('seek'));
  expect(Math.abs(c.x + c.width - (seek.x + seek.width))).toBeLessThanOrEqual(1);
  const g = await box(page.getByTestId('np-genre'));
  expect(Math.abs(c.y + c.height / 2 - (g.y + g.height / 2))).toBeLessThanOrEqual(1);
  const at = (x: number, y: number, sel: string) =>
    page.evaluate(([x, y, sel]) => document.elementFromPoint(x as number, y as number)?.closest(sel as string) != null, [x, y, sel] as const);
  const cx = c.x + c.width / 2;
  const cy = c.y + c.height / 2;
  expect(await at(cx, cy - 23.5, '[data-testid="np-sleep"]')).toBe(true);
  expect(await at(cx, cy + 23.5, '[data-testid="np-sleep"]')).toBe(true);
  for (const id of ['np-like', 'np-add-playlist']) {
    const b = await box(page.getByTestId(id));
    expect(await at(b.x + b.width / 2, b.y + b.height / 2, `[data-testid="${id}"]`)).toBe(true);
  }
  // The seek thumb's upper half (26px, centred in the bar's 48px strip) stays the seek bar's.
  expect(await at(cx, seek.y + 12, '.seek-hit, [data-testid="seek"]')).toBe(true);
  await waitingForNetwork(page, true);
  await expect(page.getByTestId('np-waiting')).toBeVisible();
  await expect(chip).toBeVisible();
});
