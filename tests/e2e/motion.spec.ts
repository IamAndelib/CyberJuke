import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { box, expectStable, isFeedQuery, nextFrame, openNowPlaying, playAndOpen, recordToasts, scrollTo, scrollTopOf, setOffline, setVisibility, start, toastsSeen, toListEnd, waitForTracks } from '../helpers';

/**
 * Motion and touch: text selection, the marquee, press feedback, pull-to-refresh,
 * the click guard, touch targets, and the mini player swipe.
 */

/** Hold one finger still at (x, y) for `ms` (a long-press), through CDP touch events. */
async function longPress(page: Page, x: number, y: number, ms = 800): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  // Gesture timing, not a wait for the app: the finger stays down this long.
  await new Promise((r) => setTimeout(r, ms));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

const selection = (page: Page) => page.evaluate(() => getSelection()?.toString() ?? '');

test('a long-press or double tap selects no text; inputs still can', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-genres').click();
  const title = page.getByTestId('screen-genres').locator('.topbar-title');
  await expect(title).toHaveText(/genres/i);
  const b = (await title.boundingBox())!;
  await longPress(page, b.x + 20, b.y + b.height / 2);
  expect(await selection(page)).toBe('');
  await title.dblclick();
  expect(await selection(page)).toBe('');

  await page.getByTestId('tab-home').click();
  await waitForTracks(page);
  await expect(page.locator('.art img').first()).toHaveAttribute('draggable', 'false');
  expect(await page.locator('.art img').first().evaluate((el) => getComputedStyle(el).getPropertyValue('-webkit-user-drag'))).toBe('none');
  await page.getByTestId('search-fab').click();
  const input = page.getByTestId('search-input');
  await input.fill('select me');
  await input.selectText();
  expect(await input.evaluate((el: HTMLInputElement) => el.value.slice(el.selectionStart!, el.selectionEnd!))).toBe('select me');
  expect(await input.evaluate((el) => getComputedStyle(el).userSelect)).toBe('text');
});

// ---- Pull to refresh -------------------------------------------------------------------

type Renders = { counts: Record<string, number>; reset(): void };
const renders = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.counts }));
const resetRenders = (page: Page) => page.evaluate(() => (window as unknown as { __cyberjukeRenders: Renders }).__cyberjukeRenders.reset());

/**
 * One finger down at (x, y) through CDP; returns move(dx, dy) and end(). Each move continues
 * from where the last one left the finger (starting over from (x, y) would jump the finger
 * back up, which the browser scrolls natively and the pull rightly gives up on).
 */
async function finger(page: Page, x: number, y: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  let cx = x;
  let cy = y;
  return {
    async move(dx: number, dy: number, steps = 10) {
      const [x0, y0] = [cx, cy];
      for (let i = 1; i <= steps; i++) {
        cx = x0 + (dx * i) / steps;
        cy = y0 + (dy * i) / steps;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy, id: 1 }] });
        await nextFrame(page);
      }
    },
    async end() {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    },
    /** The system takes the gesture over (an edge swipe, a palm). */
    async cancel() {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      await cdp.detach();
    },
  };
}

/** Waits until nothing has rendered for `quiet` ms (late chunk fills and image loads included). */
async function rendersSettle(page: Page, quiet = 400, timeout = 10_000): Promise<void> {
  const end = Date.now() + timeout;
  let last = JSON.stringify(await renders(page));
  let since = Date.now();
  while (Date.now() - since < quiet) {
    if (Date.now() > end) throw new Error('renders never settled');
    await nextFrame(page);
    const now = JSON.stringify(await renders(page));
    if (now !== last) [last, since] = [now, Date.now()];
  }
}

const offsetOf = (page: Page, testid: string) =>
  page.getByTestId(testid).locator('.screen-body').evaluate((el) => {
    const t = getComputedStyle(el).transform;
    return t === 'none' ? 0 : new DOMMatrix(t).m42;
  });

test('pull to refresh: follows the finger on a rubber band with no re-render, then refreshes', async ({ page }) => {
  await start(page);
  const ptr = page.getByTestId('ptr');
  // Let Home settle first (the catalog arriving re-renders the genre chips and Home).
  await expect(page.getByTestId('genre-chip').first()).toBeVisible();
  await rendersSettle(page);
  await resetRenders(page);
  const f = await finger(page, 200, 320);
  await f.move(0, 60);
  const small = await offsetOf(page, 'screen-home');
  expect(small).toBeGreaterThan(10);
  expect(small).toBeLessThan(60 * 0.65);
  await expect(ptr).toHaveText('[ pull to refresh ]');
  await f.move(0, 400);
  const big = await offsetOf(page, 'screen-home');
  // A rubber band: far less than the finger, never past the limit.
  expect(big).toBeGreaterThan(56);
  expect(big).toBeLessThan(140);
  await expect(ptr).toHaveText('[ release to refresh ]');
  // The drag re-rendered nothing of the screen.
  const counts = await renders(page);
  for (const c of ['App', 'Screen', 'Home', 'TrackRow']) expect(counts[c] ?? 0, c).toBe(0);
  // Watch the refreshing state from inside the page (round trips can be slower than it).
  await ptr.evaluate((el) => {
    const w = window as unknown as { __busy: { on?: number; off?: number; label?: string } };
    w.__busy = {};
    new MutationObserver(() => {
      const now = performance.now();
      if (el.getAttribute('aria-busy') === 'true') w.__busy.on ??= (w.__busy.label = el.textContent ?? '', now);
      else if (w.__busy.on != null) w.__busy.off ??= now;
    }).observe(el, { attributes: true, attributeFilter: ['aria-busy'] });
  });
  await f.end();
  const busy = () => page.evaluate(() => (window as unknown as { __busy: { on?: number; off?: number; label?: string } }).__busy);
  await expect.poll(async () => (await busy()).off != null).toBe(true);
  const b = await busy();
  expect(b.label).toBe('[ refreshing… ]');
  // The spinner stayed up at least 400 ms, then everything sprang back.
  expect(b.off! - b.on!).toBeGreaterThanOrEqual(395);
  await expect.poll(() => offsetOf(page, 'screen-home')).toBe(0);
  // At rest the content carries no transform at all.
  await expect.poll(() => page.getByTestId('screen-home').locator('.screen-body').evaluate((el) => (el as HTMLElement).style.transform)).toBe('');
});

test('pull to refresh offline: it says to connect first, asks for nothing, and the list stays', async ({ page, backend }) => {
  await start(page);
  await expect(page.getByTestId('genre-chip').first()).toBeVisible();
  await setOffline(page, backend, true);
  const rows = await page.getByTestId('screen-home').getByTestId('track-row').count();
  const asked = backend.queries.length;
  await recordToasts(page);
  const f = await finger(page, 200, 320);
  await f.move(0, 400);
  await f.end();
  await expect(page.getByTestId('toast')).toHaveText('No carrier. Connect, then refresh.');
  await expect.poll(() => offsetOf(page, 'screen-home')).toBe(0);
  expect(backend.queries.length).toBe(asked);
  expect(await page.getByTestId('screen-home').getByTestId('track-row').count()).toBe(rows);
  await expect(page.getByTestId('screen-home').getByTestId('offline')).toHaveCount(0);
  expect(await toastsSeen(page)).toEqual(['No carrier. Connect, then refresh.']);
});

test('pull to refresh: a short pull springs back, a sideways swipe is ignored', async ({ page, backend }) => {
  await start(page);
  const latest = () => backend.queries.filter((q) => isFeedQuery(q) && !q.startAt).length;
  const before = latest();
  let f = await finger(page, 200, 320);
  await f.move(0, 70);
  expect(await offsetOf(page, 'screen-home')).toBeGreaterThan(10);
  await f.end();
  await expect.poll(() => offsetOf(page, 'screen-home')).toBe(0);
  // Sideways (and a little down): the genre chips' swipe, not a pull.
  f = await finger(page, 300, 320);
  await f.move(-160, 40);
  expect(await offsetOf(page, 'screen-home')).toBe(0);
  await f.end();
  await expectStable(async () => latest(), 600);
  expect(latest()).toBe(before);
});

test('pull to refresh: a pull the system takes over springs back without refreshing', async ({ page }) => {
  await start(page);
  const ptr = page.getByTestId('ptr');
  // Any refresh at all, however short, is seen from inside the page.
  await ptr.evaluate((el) => {
    const w = window as unknown as { __refreshed: boolean };
    w.__refreshed = false;
    new MutationObserver(() => {
      if (el.getAttribute('aria-busy') === 'true') w.__refreshed = true;
    }).observe(el, { attributes: true, attributeFilter: ['aria-busy'] });
  });
  const f = await finger(page, 200, 320);
  await f.move(0, 400);
  await expect(ptr).toHaveText('[ release to refresh ]');
  await f.cancel();
  await expect.poll(() => offsetOf(page, 'screen-home')).toBe(0);
  await expectStable(() => page.evaluate(() => (window as unknown as { __refreshed: boolean }).__refreshed), 600);
  expect(await page.evaluate(() => (window as unknown as { __refreshed: boolean }).__refreshed)).toBe(false);
});

// ---- Back-to-top and the search button --------------------------------------------------

test('a tap that stops back-to-top plays nothing; a tap after it does', async ({ page }) => {
  await start(page);
  const screen = page.getByTestId('screen-home');
  await screen.evaluate((el) => el.scrollTo(0, el.clientHeight * 3));
  await expect(screen.getByTestId('back-to-top')).toBeVisible();
  // All in the page, so the tap surely lands mid-jump: finger down and up on the
  // button, then a tap (finger down, click) on a row while the list moves.
  const run = await screen.evaluate((el) => {
    const touch = (target: Element, type: string) => target.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true }));
    const btn = el.querySelector('[data-testid="back-to-top"]')!;
    const from = el.scrollTop;
    touch(btn, 'pointerdown');
    touch(btn, 'pointerup');
    const play = [...el.querySelectorAll<HTMLElement>('[data-testid="track-play"]')].find((b) => b.getBoundingClientRect().top > 200)!;
    touch(play, 'pointerdown');
    touch(play, 'pointerup');
    const click = new MouseEvent('click', { detail: 1, bubbles: true, cancelable: true });
    play.dispatchEvent(click);
    return { from, swallowed: click.defaultPrevented, at: el.scrollTop };
  });
  expect(run.swallowed).toBe(true);
  // The jump stopped where the finger came down, far from the top.
  expect(run.at).toBeGreaterThan(run.from / 2);
  await expectStable(() => scrollTopOf(page, 'screen-home'), 400);
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
  // Nothing moving now: a tap plays the row.
  await screen.getByTestId('track-play').nth(5).click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
});

test('the scroll to the top from a tap on the tab you are on is stopped by a tap, which plays nothing (P5, M6)', async ({ page }) => {
  await start(page);
  const screen = page.getByTestId('screen-home');
  await screen.evaluate((el) => el.scrollTo(0, el.clientHeight * 3));
  await expect.poll(() => scrollTopOf(page, 'screen-home')).toBeGreaterThan(0);
  const run = await screen.evaluate((el) => {
    const touch = (target: Element, type: string) => target.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true }));
    const from = el.scrollTop;
    (document.querySelector('[data-testid="tab-home"]') as HTMLElement).click();
    const play = [...el.querySelectorAll<HTMLElement>('[data-testid="track-play"]')].find((b) => b.getBoundingClientRect().top > 200)!;
    touch(play, 'pointerdown');
    touch(play, 'pointerup');
    const click = new MouseEvent('click', { detail: 1, bubbles: true, cancelable: true });
    play.dispatchEvent(click);
    return { from, swallowed: click.defaultPrevented, at: el.scrollTop };
  });
  expect(run.swallowed).toBe(true);
  expect(run.at).toBeGreaterThan(run.from / 2);
  await expectStable(() => scrollTopOf(page, 'screen-home'), 400);
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
});

test('the back-to-top and search buttons show their press, and the search button tucks away scrolling down', async ({ page }) => {
  await start(page);
  const screen = page.getByTestId('screen-home');
  const fab = page.getByTestId('search-fab');
  // A quick press still shows for a moment (released at once, kept ~100 ms). The finger
  // drifts past the tap slop, so it shows the press without opening Search (tapThrough).
  const held = await fab.evaluate(async (el) => {
    el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 0 }));
    el.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 40 }));
    const at = performance.now();
    const on = el.hasAttribute('data-pressed');
    await new Promise<void>((r) => {
      const check = () => (!el.hasAttribute('data-pressed') ? r() : requestAnimationFrame(check));
      requestAnimationFrame(check);
    });
    return { on, ms: performance.now() - at };
  });
  expect(held.on).toBe(true);
  expect(held.ms).toBeGreaterThanOrEqual(90);
  await expect(page.getByTestId('search')).toHaveCount(0);

  // Scrolling down hides it; up brings it back; the top always shows it.
  const dock = page.locator('.fab');
  for (let y = 100; y <= 700; y += 100) await scrollTo(page, 'screen-home', y);
  await expect(dock).toHaveClass(/\baway\b/);
  await expect(fab).toBeHidden();
  await scrollTo(page, 'screen-home', 600);
  await scrollTo(page, 'screen-home', 500);
  await expect(dock).not.toHaveClass(/\baway\b/);
  await expect(fab).toBeVisible();
  for (let y = 600; y <= 1000; y += 100) await scrollTo(page, 'screen-home', y);
  await expect(dock).toHaveClass(/\baway\b/);
  // Another tab: back in view.
  await page.getByTestId('tab-genres').click();
  await expect(fab).toBeVisible();
  await page.getByTestId('tab-home').click();
  await scrollTo(page, 'screen-home', 0);
  await expect(dock).not.toHaveClass(/\baway\b/);

  // The back-to-top button is 48px and presses the same way.
  await screen.evaluate((el) => el.scrollTo(0, el.clientHeight * 3));
  const top = screen.getByTestId('back-to-top');
  await expect(top).toBeVisible();
  const tb = await box(top);
  expect(tb.width).toBeCloseTo(48, 1);
  expect(tb.height).toBeCloseTo(48, 1);

  // Reduced motion keeps the press: a change of colour, not motion.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await fab.evaluate((el) => {
    el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 0 }));
    const on = el.hasAttribute('data-pressed');
    el.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', isPrimary: true, bubbles: true, clientX: 40 }));
    return on;
  });
  expect(reduced).toBe(true);
});

// ---- Fast scroller ----------------------------------------------------------------------

test('fast scroller: 24px to grab, a tap does nothing, the thumb is kept out of the back gesture', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-artists').click();
  await page.getByTestId('grid-sort-az').click();
  const screen = page.getByTestId('screen-artists');
  await expect(screen.getByTestId('az-head').first()).toBeVisible();
  const exclusions = () => page.evaluate(() => (window as unknown as { __cyberjukeGestureExclusion: unknown[] }).__cyberjukeGestureExclusion.slice());
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, 600);
  const sb = screen.getByTestId('scrollbar');
  await expect(sb).toHaveClass(/draggable/);
  await expect(sb).toHaveClass(/\bon\b/);
  const thumb = screen.getByTestId('scroll-thumb');
  const tb = await box(thumb);
  expect(tb.width).toBe(24);
  expect(tb.x + tb.width).toBeCloseTo(page.viewportSize()!.width, 0);
  // While it shows, its rect is excluded from the back gesture.
  await expect
    .poll(async () => {
      const last = (await exclusions()).at(-1) as { left: number; top: number; width: number; height: number } | null;
      return last && Math.abs(last.left - tb.x) <= 1 && Math.abs(last.width - tb.width) <= 1 && last.height >= 48;
    })
    .toBe(true);
  // A tap on the resting thumb doesn't move the list.
  const y0 = await scrollTopOf(page, 'screen-artists');
  await page.mouse.click(tb.x + tb.width / 2, tb.y + tb.height - 4);
  await nextFrame(page);
  expect(await scrollTopOf(page, 'screen-artists')).toBe(y0);
  await expect(sb).not.toHaveClass(/dragging/);
  // Once it fades, the exclusion is cleared.
  await expect(sb).not.toHaveClass(/\bon\b/, { timeout: 3000 });
  await expect.poll(async () => (await exclusions()).at(-1)).toBeNull();
});

/** How many times the accessibility tree (what TalkBack reads) has `text` as a text node under `selector`'s first match. */
async function axCopies(page: Page, selector: string, text: string): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { nodes } = await cdp.send('Accessibility.queryAXTree', { nodeId, accessibleName: text, role: 'StaticText' });
  await cdp.detach();
  return nodes.length;
}

// ---- Mini player and Now Playing ------------------------------------------------------

test('a long title scrolls in the mini player and Now Playing; short ones and reduced motion keep the ellipsis', async ({ page }) => {
  await start(page);
  const rows = page.getByTestId('track-row');
  const long = rows.filter({ hasText: '(Official Video)' }).first();
  // Load pages until one has a title too long for the players.
  await expect
    .poll(async () => {
      if (await long.count()) return true;
      await scrollTo(page, 'screen-home', 1e6);
      return false;
    })
    .toBe(true);
  const title = (await long.getByTestId('track-title').textContent())!.trim();
  await long.getByTestId('track-play').click();
  const mini = page.getByTestId('mini-title');
  await expect(mini).toHaveText(title);
  await expect(mini.locator('.marquee')).toHaveClass(/\brun\b/);
  // A transform animation that holds still first, then moves left.
  const anim = await mini.locator('.marquee-text').evaluate((el) => {
    const a = el.getAnimations()[0];
    const kf = (a.effect as KeyframeEffect).getKeyframes();
    return { n: el.getAnimations().length, hold: kf[1].offset as number, end: String(kf[2].transform), duration: Number(a.effect!.getTiming().duration) };
  });
  expect(anim.n).toBe(1);
  expect(anim.end).toMatch(/translateX\(-\d+(\.\d+)?px\)/);
  expect(anim.hold * anim.duration).toBeCloseTo(1500, -1);

  await openNowPlaying(page);
  await expect(page.getByTestId('np-title')).toHaveText(title);
  await expect(page.getByTestId('np-title').locator('.marquee')).toHaveClass(/\brun\b/);
  // TalkBack reads it once: the loop's copy (::after) is drawn, with no text for it.
  expect(await page.getByTestId('np-title').locator('.marquee-text').evaluate((el) => getComputedStyle(el, '::after').content)).toContain(title);
  expect(await axCopies(page, '[data-testid="np-title"]', title)).toBe(1);
  // Under Now Playing the mini player's title holds still.
  await expect(mini.locator('.marquee')).not.toHaveClass(/\brun\b/);
  await page.getByTestId('np-close').click();
  await expect(mini.locator('.marquee')).toHaveClass(/\brun\b/);

  // A title that fits doesn't move.
  const titles = await page.getByTestId('track-title').allTextContents();
  const i = titles.reduce((best, t, j) => (t.trim().length < titles[best].trim().length ? j : best), 0);
  await page.getByTestId('track-play').nth(i).click();
  await expect(mini).toHaveText(titles[i].trim());
  await expect(mini.locator('.marquee')).not.toHaveClass(/\brun\b/);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await long.getByTestId('track-play').click();
  await expect(mini).toHaveText(title);
  await nextFrame(page);
  await expect(mini.locator('.marquee')).not.toHaveClass(/\brun\b/);
  expect(await mini.locator('.marquee').evaluate((el) => getComputedStyle(el).textOverflow)).toBe('ellipsis');
});

test("a long title scrolls in a track menu's header, as in Now Playing; a short one stays still, and screen readers get it once", async ({ page }) => {
  // A small phone: a long video title doesn't fit beside the cover.
  await page.setViewportSize({ width: 360, height: 780 });
  await start(page);
  const long = page.getByTestId('track-row').filter({ hasText: '(Official Video)' }).first();
  await expect
    .poll(async () => {
      if (await long.count()) return true;
      await scrollTo(page, 'screen-home', 1e6);
      return false;
    })
    .toBe(true);
  const title = (await long.getByTestId('track-title').textContent())!.trim();
  const menu = page.getByTestId('track-menu');
  const head = menu.locator('.sheet-head .row-title');
  await long.getByTestId('track-more').click();
  await expect(menu).toBeVisible();
  await expect(head).toHaveText(title);
  await expect(head.locator('.marquee')).toHaveClass(/\brun\b/);
  // The loop's copy isn't in the DOM's text nor read by TalkBack, the menu is still "Track options", and the artist line doesn't move.
  await expect(head.locator('.marquee-text')).toHaveText(title);
  expect(await axCopies(page, '[data-testid="track-menu"] .sheet-head', title)).toBe(1);
  await expect(menu).toHaveAccessibleName('Track options');
  await expect(menu.locator('.sheet-head .row-artist .marquee')).toHaveCount(0);
  await page.locator('.sheet-cancel button').click();
  await expect(menu).toBeHidden();
  // Closed, it stops.
  await expect(menu.locator('.marquee.run')).toHaveCount(0);

  // A title that fits holds still.
  const titles = await page.getByTestId('track-title').allTextContents();
  const i = titles.reduce((best, t, j) => (t.trim().length < titles[best].trim().length ? j : best), 0);
  await page.getByTestId('track-more').nth(i).click();
  await expect(head).toHaveText(titles[i].trim());
  await nextFrame(page);
  await expect(head.locator('.marquee')).not.toHaveClass(/\brun\b/);
});

/** Now Playing scrolled to the bottom of Up next, or back to the top. */
const scrollNp = (page: Page, to: 'bottom' | 'top') => page.locator('.np-scroll').evaluate((el, end) => el.scrollTo(0, end === 'bottom' ? el.scrollHeight : 0), to);

/** Plays the first Home row with a title too long for the players (loading pages until one shows); returns the row. */
async function playLong(page: Page): Promise<Locator> {
  const long = page.getByTestId('track-row').filter({ hasText: '(Official Video)' }).first();
  await expect
    .poll(async () => {
      if (await long.count()) return true;
      await scrollTo(page, 'screen-home', 1e6);
      return false;
    })
    .toBe(true);
  await long.getByTestId('track-play').click();
  return long;
}

test('Now Playing\u2019s header stays pinned; with the title scrolled under it, it reads "<title> · <artist>", and back up "Playing from …"', async ({ page }) => {
  await start(page);
  const row = page.getByTestId('track-row').first();
  const title = (await row.getByTestId('track-title').textContent())!.trim();
  const artist = (await row.locator('.row-artist').textContent())!.trim();
  await row.getByTestId('track-play').click();
  await openNowPlaying(page);
  const from = page.getByTestId('np-from');
  await expect(from).toHaveText(/^Playing from /);
  const playingFrom = (await from.textContent())!.trim();
  await expect(page.getByTestId('upnext-row').nth(10)).toBeVisible();
  await scrollNp(page, 'bottom');
  await expect(page.getByTestId('np-title')).not.toBeInViewport();
  // Pinned at the top, under the status bar's inset, above the rows.
  const head = page.locator('.np-head');
  await expect(head).toBeInViewport({ ratio: 1 });
  expect((await head.boundingBox())!.y).toBeLessThan(60);
  expect(await page.evaluate(() => {
    const h = document.querySelector('.np-head')!.getBoundingClientRect();
    return document.elementFromPoint(h.x + h.width / 2, h.y + h.height / 2)?.closest('.np-head') != null;
  })).toBe(true);
  await expect(from).toHaveText(`${title} · ${artist}`);
  await expect(page.getByTestId('np-close')).toBeInViewport();
  await scrollNp(page, 'top');
  await expect(from).toHaveText(playingFrom);
});

test('the pinned header follows its own height: taller, the title counts as under it sooner, and its --np-head-h (the scroll padding) follows', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  const from = page.getByTestId('np-from');
  await expect(from).toHaveText(/^Playing from /);
  // The header grows (a larger font, a second line): 60px more.
  const head = page.locator('.np-head');
  await head.evaluate((h: HTMLElement) => (h.style.paddingTop = '68px'));
  await expect.poll(() => page.locator('.np-scroll').evaluate((el) => getComputedStyle(el).getPropertyValue('--np-head-h').trim())).toBe(`${(await head.boundingBox())!.height}px`);
  // The title just under the taller header's bottom edge, though well below where the old one ended.
  await page.getByTestId('np-title').evaluate((t) => {
    const scroll = t.closest('.np-scroll')!;
    const bottom = scroll.querySelector('.np-head')!.getBoundingClientRect().bottom;
    scroll.scrollTop += t.getBoundingClientRect().bottom - (bottom - 10);
  });
  await expect(from).not.toHaveText(/^Playing from /);
  await expect(head).toHaveClass(/\bover\b/);
  await scrollNp(page, 'top');
  await expect(from).toHaveText(/^Playing from /);
  await expect(head).not.toHaveClass(/\bover\b/);
});

test('the pinned header\u2019s "<title> · <artist>" scrolls like a ticker only when it doesn\u2019t fit', async ({ page }) => {
  // A small phone: a long video title and its artist don't fit the header.
  await page.setViewportSize({ width: 360, height: 780 });
  await start(page);
  const long = await playLong(page);
  const longLine = `${(await long.getByTestId('track-title').textContent())!.trim()} · ${(await long.locator('.row-artist').textContent())!.trim()}`;
  await openNowPlaying(page);
  const from = page.getByTestId('np-from');
  await expect(page.getByTestId('upnext-row').nth(10)).toBeVisible();
  await scrollNp(page, 'bottom');
  await expect(from).toHaveText(longLine);
  await expect(from.locator('.marquee')).toHaveClass(/\brun\b/);
  // Screen readers get the text once: the loop's copy isn't in the DOM's text.
  await expect(from.locator('.marquee-text')).toHaveText((await from.locator('.marquee-text').getAttribute('data-text'))!);
  await scrollNp(page, 'top');
  await page.getByTestId('np-close').click();

  // A short title and artist fit: no ticker.
  const titles = await page.getByTestId('track-title').allTextContents();
  const i = titles.reduce((best, t, j) => (t.trim().length < titles[best].trim().length ? j : best), 0);
  await page.getByTestId('track-play').nth(i).click();
  await openNowPlaying(page);
  await expect(page.getByTestId('upnext-row').nth(10)).toBeVisible();
  await scrollNp(page, 'bottom');
  await expect(from).toHaveText(new RegExp(`^${titles[i].trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} · `));
  await nextFrame(page);
  await expect(from.locator('.marquee')).not.toHaveClass(/\brun\b/);
});

test('with reduced motion, the pinned header\u2019s long "<title> · <artist>" holds still on one line, cut with "…"', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page);
  const long = await playLong(page);
  const longLine = `${(await long.getByTestId('track-title').textContent())!.trim()} · ${(await long.locator('.row-artist').textContent())!.trim()}`;
  await openNowPlaying(page);
  const from = page.getByTestId('np-from');
  await expect(page.getByTestId('upnext-row').nth(10)).toBeVisible();
  await scrollNp(page, 'bottom');
  await expect(from).toHaveText(longLine);
  await nextFrame(page);
  await expect(from.locator('.marquee')).not.toHaveClass(/\brun\b/);
  expect(await from.locator('.marquee-text').evaluate((el) => el.getAnimations().length)).toBe(0);
  expect(await from.locator('.marquee').evaluate((el) => [getComputedStyle(el).textOverflow, getComputedStyle(el).whiteSpace])).toEqual(['ellipsis', 'nowrap']);
});

test('swipe up on the mini player opens Now Playing; sideways, while it plays, does nothing', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  const mini = await box(page.getByTestId('mini-player'));
  const title = await page.getByTestId('mini-title').textContent();
  const cx = mini.x + mini.width / 3;
  const cy = mini.y + mini.height / 2;
  // Sideways: no skip, nothing opens.
  let f = await finger(page, cx + 80, cy);
  await f.move(-120, 0, 6);
  await f.end();
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await expect(page.getByTestId('mini-title')).toHaveText(title!);
  f = await finger(page, cx, cy);
  await f.move(0, -80, 6);
  await f.end();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
});

test('paused, a sideways swipe on the mini player closes it, with Undo; once Undo is gone the session is cleared', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  const miniPlayer = page.getByTestId('mini-player');
  const title = (await page.getByTestId('mini-title').textContent())!.trim();
  const toggle = page.getByTestId('mini-toggle');
  await expect(toggle).toHaveAttribute('aria-label', 'Pause');
  const swipe = async (dx: number) => {
    const m = await box(miniPlayer);
    const f = await finger(page, m.x + m.width / 2, m.y + m.height / 2);
    await f.move(dx, 4, 8);
    await f.end();
  };
  // Playing: nothing.
  await swipe(-200);
  await expect(miniPlayer).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-label', 'Pause');
  // Paused: a short drag springs back; a long one closes it.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-label', 'Play');
  await swipe(40);
  await expect(miniPlayer).toBeVisible();
  await swipe(220);
  await expect(miniPlayer).toHaveCount(0);
  const toast = page.getByTestId('toast');
  await expect(toast).toContainText('Player closed');
  // Undo: back as it was, paused.
  await toast.getByTestId('toast-action').click();
  await expect(miniPlayer).toBeVisible();
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  await expect(toggle).toHaveAttribute('aria-label', 'Play');
  const queue = () => page.evaluate(() => (window as unknown as { __cyberjukeQueue: () => { current: unknown; queue: string[] } }).__cyberjukeQueue());
  expect((await queue()).current).not.toBeNull();
  // Closed again, and left: once its Undo is gone, nothing is loaded any more.
  await swipe(-220);
  await expect(miniPlayer).toHaveCount(0);
  await expect(toast).toHaveCount(0, { timeout: 8000 });
  await expect.poll(async () => (await queue()).queue).toEqual([]);
  expect((await queue()).current).toBeNull();
  await expect(miniPlayer).toHaveCount(0);
});

/** Play the first track, pause it and swipe the mini player away: "Player closed" with Undo. */
async function closeMiniPlayer(page: Page): Promise<string> {
  await start(page);
  await page.getByTestId('track-play').first().click();
  const toggle = page.getByTestId('mini-toggle');
  await expect(toggle).toHaveAttribute('aria-label', 'Pause');
  const title = (await page.getByTestId('mini-title').textContent())!.trim();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-label', 'Play');
  const m = await box(page.getByTestId('mini-player'));
  const f = await finger(page, m.x + m.width / 2, m.y + m.height / 2);
  await f.move(220, 4, 8);
  await f.end();
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
  await expect(page.getByTestId('toast')).toContainText('Player closed');
  return title;
}

const queueNow = (page: Page) => page.evaluate(() => (window as unknown as { __cyberjukeQueue: () => { current: { title: string } | null; queue: string[]; context: { label: string } | null } }).__cyberjukeQueue());

test('closed, Add to queue first settles the close, then plays the song as with nothing loaded ("Playing")', async ({ page }) => {
  const closed = await closeMiniPlayer(page);
  const row = page.getByTestId('screen-home').getByTestId('track-row').nth(4);
  const title = (await row.getByTestId('track-title').textContent())!.trim();
  await row.getByTestId('track-more').click();
  await page.getByTestId('menu-add-queue').click();
  await expect(page.getByTestId('toast')).toHaveText('Playing');
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  const q = await queueNow(page);
  expect(q.queue).toHaveLength(1);
  expect(q.current?.title).toBe(title);
  expect(q.current?.title).not.toBe(closed);
});

test('closed, the app going to the background settles the close: nothing is left loaded', async ({ page }) => {
  await closeMiniPlayer(page);
  await setVisibility(page, 'hidden');
  // At once, not when the message's time is up.
  await expect.poll(async () => (await queueNow(page)).queue, { timeout: 1500 }).toEqual([]);
  await setVisibility(page, 'visible');
  await expect(page.getByTestId('toast')).toHaveCount(0);
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
});

test('closed, the player coming back (another song) takes the "Player closed" message away', async ({ page }) => {
  await closeMiniPlayer(page);
  await page.getByTestId('track-play').nth(3).click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await expect(page.getByTestId('toast')).toHaveCount(0, { timeout: 1500 });
  // The new song stays: nothing clears it later.
  await page.waitForTimeout(6500);
  expect((await queueNow(page)).current).not.toBeNull();
});

test("paused, Now Playing's ⋯ offers Close player (no swipe needed, TalkBack too); playing, it doesn't", async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  await page.getByTestId('np-more').click();
  await expect(page.getByTestId('track-menu')).toBeVisible();
  await expect(page.getByTestId('menu-close-player')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByTestId('np-toggle').click();
  await expect(page.getByTestId('np-toggle')).toHaveAttribute('aria-label', 'Play');
  await page.getByTestId('np-more').click();
  await page.getByTestId('menu-close-player').click();
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
  await expect(page.getByTestId('toast')).toContainText('Player closed');
  await page.getByTestId('toast-action').click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
});

test('Next is off at the end of the queue in both players; Repeat steps through its modes; 48px targets; 12px text', async ({ page }) => {
  await start(page);
  // The last row: whatever comes after it, both Next buttons agree.
  await page.getByTestId('track-play').last().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  const miniOff = await page.getByTestId('mini-next').isDisabled();
  await openNowPlaying(page);
  expect(await page.getByTestId('np-next').isDisabled()).toBe(miniOff);
  const repeat = page.getByTestId('np-repeat');
  await expect(repeat).toHaveAttribute('aria-label', 'Repeat off');
  await repeat.click();
  // R1: a Home song's radio has no Repeat all, so its button goes off ↔ one.
  await expect(repeat).toHaveAttribute('data-mode', 'one');
  await expect(repeat).toHaveAttribute('aria-label', 'Repeat one');
  await repeat.click();
  await expect(repeat).toHaveAttribute('data-mode', 'off');
  await expect(repeat).toHaveAttribute('aria-label', 'Repeat off');

  // The seek bar's touch area and the [lyrics] toggle are 48px.
  expect((await box(page.getByTestId('seek'))).height).toBeCloseTo(48, 1);
  const flip = await page.getByTestId('np-lyrics-toggle').evaluate((el) => {
    const a = getComputedStyle(el, '::after');
    const r = el.getBoundingClientRect();
    return r.height - 2 * parseFloat(a.top);
  });
  expect(flip).toBeGreaterThanOrEqual(48);
  await page.getByTestId('np-close').click();
  for (const id of ['mini-toggle', 'mini-next']) {
    const b = await box(page.getByTestId(id));
    expect(b.width).toBeGreaterThanOrEqual(48);
    expect(b.height).toBeGreaterThanOrEqual(48);
  }
  const t = await box(page.getByTestId('mini-toggle'));
  const n = await box(page.getByTestId('mini-next'));
  expect(n.x - (t.x + t.width)).toBeGreaterThanOrEqual(8);
  for (const sel of ['.tag', '.mtag', '.lyr-credit'])
    for (const size of await page.locator(sel).evaluateAll((els) => els.filter((e) => e.isConnected).map((e) => parseFloat(getComputedStyle(e).fontSize))))
      if (!Number.isNaN(size)) expect(size, sel).toBeGreaterThanOrEqual(12);
});

test('the track menu keeps its content while it slides away', async ({ page }) => {
  await start(page);
  await page.getByTestId('track-more').first().click();
  const menu = page.getByTestId('track-menu');
  await expect(menu.getByTestId('menu-share')).toBeVisible();
  const seen = await menu.evaluate(async (el) => {
    const cancel = el.querySelector('.sheet-cancel button') as HTMLElement;
    let ended = false;
    el.addEventListener('transitionend', () => (ended = true));
    cancel.click();
    // First sample once the close has rendered (microtasks only: a slow runner can't let the
    // 200 ms slide finish first), then every frame until the slide ends.
    for (let i = 0; i < 50; i++) await Promise.resolve();
    const items: number[] = [el.querySelectorAll('.sheet-item').length];
    await new Promise<void>((r) => {
      const t0 = performance.now();
      const tick = () => {
        if (ended || performance.now() - t0 > 150) return r();
        items.push(el.querySelectorAll('.sheet-item').length);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    return items;
  });
  // Still all there while it moves (the slide-out takes 200 ms).
  expect(seen.length).toBeGreaterThanOrEqual(1);
  expect(Math.min(...seen)).toBeGreaterThan(2);
  await expect(menu).toBeHidden();
  await expect(menu.locator('.sheet-item')).toHaveCount(0);
});

test('Now Playing says where the music comes from; a list says so, with no count (U3)', async ({ page }) => {
  await start(page);
  await playAndOpen(page, 0);
  const from = page.getByTestId('np-from');
  // A Home tap: the feed it came from, no position; its radio's next songs are its own (S2).
  await expect(from).toHaveText('Playing from Home · Latest');
  const radioNext = page.locator('[data-testid="upnext-row"][data-section="list"]').first();
  await expect(radioNext).toBeVisible();
  const next = (await radioNext.locator('.row-title').textContent())!.trim();
  await page.getByTestId('np-next').click();
  await expect(page.getByTestId('np-title')).toHaveText(next);
  await expect(from).toHaveText('Playing from Home · Latest');
  await page.getByTestId('np-close').click();
  // A genre's Play: the list, with no count of its songs (U3).
  await page.getByTestId('tab-genres').click();
  const genre = (await page.getByTestId('genre-tile').nth(5).getAttribute('data-genre'))!;
  await page.getByTestId('genre-tile').nth(5).click();
  await expect(page.locator('[data-testid="track-row"]:visible').nth(1)).toBeVisible();
  await page.locator('[data-testid="genre-play-all"]:visible').click();
  await openNowPlaying(page);
  await expect(from).toHaveText(`Playing from ${genre}`);
  await page.getByTestId('np-shuffle').click();
  await expect(from).toHaveText(`Playing from ${genre}`);
  await page.getByTestId('np-shuffle').click();
  await expect(from).toHaveText(`Playing from ${genre}`);
  // After the list, a suggestion: just "Autoplay" (U3).
  await toListEnd(page);
  await expect(page.locator('[data-testid="upnext-row"][data-section="autoplay"]').first()).toBeVisible();
  await page.getByTestId('np-next').click();
  await expect(from).toHaveText('Autoplay');
});

/** Tiles in a grid once it's whole (it fills in idle time after its first screen). */
async function wholeGridCount(page: Page, screen: Locator): Promise<number> {
  const count = () => screen.getByTestId('genre-tile').count();
  await expect
    .poll(async () => {
      const a = await count();
      await page.waitForTimeout(300);
      return a === (await count());
    })
    .toBe(true);
  return count();
}

test('pull to refresh that fails says so and keeps what was shown', async ({ page, backend }) => {
  await page.goto('/');
  await page.getByTestId('tab-genres').click();
  const screen = page.getByTestId('screen-genres');
  await expect(screen.locator('.topbar-sub')).toContainText('genres on the Jukebox');
  const tiles = await wholeGridCount(page, screen);
  backend.offline = true;
  const f = await finger(page, 200, 320);
  await f.move(0, 400);
  await f.end();
  await expect(page.getByTestId('toast')).toHaveText(/^(Couldn't refresh\. Try again in a moment\.|No carrier\. Connect, then refresh\.)$/);
  await expect(screen.getByTestId('genre-tile')).toHaveCount(tiles);
});

test('pull to refresh offline says to connect, then refresh, and keeps the grid', async ({ page, backend }) => {
  await page.goto('/');
  await page.getByTestId('tab-genres').click();
  const screen = page.getByTestId('screen-genres');
  await expect(screen.locator('.topbar-sub')).toContainText('genres on the Jukebox');
  const tiles = await wholeGridCount(page, screen);
  backend.offline = true;
  await page.context().setOffline(true);
  await expect(page.getByTestId('offline-banner')).toBeVisible();
  const f = await finger(page, 200, 320);
  await f.move(0, 400);
  await f.end();
  await expect(page.getByTestId('toast')).toHaveText('No carrier. Connect, then refresh.');
  await expect(screen.getByTestId('genre-tile')).toHaveCount(tiles);
});

/**
 * Every frame from a tap until `ms` later: whether anything of a page underneath is on top
 * anywhere on the screen (hit-tested on a 6×16 grid, every element counted), and whether the
 * page on top lets one underneath show through.
 */
function pageFrames(page: Page, act: (page: Page) => Promise<unknown>, ms = 600) {
  const run = page.evaluate((ms) => {
    // Everything hit-testable for the count; a constructed sheet, which the CSP allows.
    const all = new CSSStyleSheet();
    all.replaceSync('* { pointer-events: auto !important }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, all];
    return new Promise<{ under: string[]; seeThrough: boolean }[]>((done) => {
      const frames: { under: string[]; seeThrough: boolean }[] = [];
      const t0 = performance.now();
      const tick = (ts: number) => {
        const pane = document.querySelector('.tab-pane.on')!;
        const top = pane.querySelector(':scope > .page.top');
        const under = new Set<string>();
        for (let i = 0; i < 6; i++)
          for (let j = 0; j < 16; j++) {
            const el = document.elementFromPoint(((i + 0.5) * innerWidth) / 6, ((j + 0.5) * innerHeight) / 16);
            const pg = el?.closest('.page');
            if (pg && pg.parentElement === pane && pg !== top) under.add(`${el!.tagName.toLowerCase()}.${[...el!.classList].join('.')}`);
          }
        const shown = [...pane.querySelectorAll<HTMLElement>(':scope > .page')].filter((p) => p !== top && p.checkVisibility());
        const seeThrough = !!top && shown.length > 0 && Number(getComputedStyle(top).opacity) < 1;
        frames.push({ under: [...under], seeThrough });
        if (ts - t0 < ms) requestAnimationFrame(tick);
        else {
          document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== all);
          done(frames);
        }
      };
      requestAnimationFrame(tick);
    });
  }, ms);
  return act(page).then(() => run);
}

const opensGrid = (tab: string, tile: string) => async (page: Page) => {
  await page.getByTestId(tab).click();
  await expect(page.getByTestId(tile).first()).toBeVisible();
};

for (const { name, open, tap, next } of [
  { name: 'a genre page', open: opensGrid('tab-genres', 'genre-tile'), tap: 'genre-tile', next: 'screen-genre' },
  { name: 'an artist page', open: opensGrid('tab-artists', 'artist-tile'), tap: 'artist-tile', next: 'screen-artist' },
  { name: 'Search', open: async (_page: Page) => undefined, tap: 'search-fab', next: 'search-input' },
]) {
  test(`${name} covers the screen it opens over from its first frame: nothing of that one shows through or on top`, async ({ page }) => {
    await start(page);
    await open(page);
    const frames = await pageFrames(page, (p) => p.getByTestId(tap).first().click());
    await expect(page.getByTestId(next)).toBeVisible();
    expect(frames.flatMap((f) => f.under)).toEqual([]);
    expect(frames.filter((f) => f.seeThrough)).toHaveLength(0);
  });
}

test("with animations off, a long title in Now Playing wraps to a second line instead of hiding behind '…'", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page);
  await playAndOpen(page);
  // A title far longer than the screen (the marquee would scroll it; with animations off it can't).
  const long = 'A Very Long Song Title That Runs Well Past The Edge Of A Phone';
  const title = page.getByTestId('np-title').locator('.marquee');
  await title.evaluate((el, t) => {
    el.querySelector('.marquee-text')!.textContent = t;
  }, long);
  const m = await title.evaluate((el) => ({ h: el.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(el).lineHeight), over: el.scrollWidth > el.clientWidth + 1 }));
  expect(m.h).toBeGreaterThan(m.lh * 1.5);
  expect(m.over).toBe(false);
  // The mini player stays one line.
  expect(await page.getByTestId('mini-title').evaluate((el) => getComputedStyle(el).whiteSpace)).toBe('nowrap');
});
