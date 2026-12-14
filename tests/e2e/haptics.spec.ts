import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { box, dragHandle, expectStable, nextFrame, openNowPlaying, start, touchTap } from '../helpers';

/**
 * The touch cues (ui/haptics.ts): what the page asks Android for, recorded by the test build. On a
 * phone each is the system's own feedback, following its Touch feedback setting (docs/TESTING.md).
 */

const haptics = (page: Page) => page.evaluate(() => window.__cyberjukeHaptics?.slice() ?? []);

/** A finger down at (x, y), through CDP touch events; returns the lift. */
async function fingerDown(page: Page, x: number, y: number): Promise<() => Promise<void>> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  return async () => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  };
}

test('holding a row until its menu opens gives a hold cue', async ({ page }) => {
  await start(page);
  const b = await box(page.getByTestId('track-play').nth(1));
  const lift = await fingerDown(page, b.x + 40, b.y + b.height / 2);
  await expect(page.getByTestId('track-menu')).toBeVisible();
  expect(await haptics(page)).toEqual(['hold']);
  await lift();
  expect(await haptics(page)).toEqual(['hold']);
});

test("a quick tap on a row or on Up next's handle gives none", async ({ page }) => {
  await start(page);
  await touchTap(page, page.getByTestId('track-play').nth(1));
  await expect(page.getByTestId('mini-player')).toBeVisible();
  await openNowPlaying(page);
  const row = page.locator('[data-testid="upnext-row"][data-section="list"]').first();
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await touchTap(page, row.getByTestId('upnext-drag'));
  await expect(page.getByTestId('track-menu')).toBeVisible();
  // Longer than a hold would take, either one's.
  await expectStable(() => haptics(page), 700);
  expect(await haptics(page)).toEqual([]);
});

test("Up next's drag gives a cue when the row is picked up and when it is dropped", async ({ page }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  const list = page.locator('[data-testid="upnext-row"][data-section="list"]');
  await expect(list.nth(4)).toBeVisible();
  const h = (await list.first().boundingBox())!.height;
  // Picked up and let go where it started: no drop.
  await dragHandle(list.nth(2), 0.2 * h);
  expect(await haptics(page)).toEqual(['pickUp']);
  const before = await list.nth(1).getAttribute('data-track-id');
  await dragHandle(list.nth(1), 2.4 * h);
  await expect(list.nth(1)).not.toHaveAttribute('data-track-id', before!);
  expect(await haptics(page)).toEqual(['pickUp', 'pickUp', 'drop']);
});

test('dragging the A–Z scroller ticks once each time the letter changes', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-artists').click();
  await page.getByTestId('grid-sort-az').click();
  const screen = page.getByTestId('screen-artists');
  // The whole Jukebox has loaded.
  await expect(screen.locator('.topbar-sub')).toHaveText(/^\d+ artists/);
  const n = Number(/\d+/.exec((await screen.locator('.topbar-sub').textContent())!)![0]);
  await expect(screen.getByTestId('artist-tile')).toHaveCount(n);
  // Scrolling past letters, not dragging the scroller: no tick.
  for (const f of [0.3, 0.6, 0]) {
    await screen.evaluate((el, frac) => el.scrollTo(0, el.scrollHeight * frac), f);
    await nextFrame(page);
    await nextFrame(page);
  }
  await screen.evaluate((el) => el.scrollBy(0, 1));
  const thumb = screen.getByTestId('scroll-thumb');
  await expect(screen.getByTestId('scrollbar')).toHaveClass(/draggable/);
  const tb = await box(thumb);
  const x = tb.x + tb.width / 2;
  const y0 = tb.y + 10;
  // Where the finger goes for the list's top line to be in the middle of the 2nd, 3rd and 4th letters.
  const stops = await screen.evaluate((el, grab) => {
    const head = el.querySelector<HTMLElement>(':scope > .topbar')!.offsetHeight;
    const base = el.getBoundingClientRect().top - el.scrollTop;
    const secs = [...el.querySelectorAll<HTMLElement>('.az-section')].filter((s) => s.offsetParent);
    const tops = secs.map((s) => s.getBoundingClientRect().top - base);
    const track = el.querySelector('.sb-track')!.getBoundingClientRect();
    const span = track.height - el.querySelector<HTMLElement>('.sb-thumb')!.offsetHeight;
    const max = el.scrollHeight - el.clientHeight;
    return [1, 2, 3].map((k) => ({
      letter: secs[k].dataset.letter!,
      y: track.top + grab + (((tops[k] + tops[k + 1]) / 2 - head - 8) / max) * span,
    }));
  }, y0 - tb.y);
  expect(await haptics(page)).toEqual([]);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0, id: 1 }] });
  for (const { letter, y } of stops) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
    await expect(screen.locator('.az-pop-letter')).toHaveText(letter);
  }
  // Moving within a letter: no tick.
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: stops[2].y + 1, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  await expectStable(() => haptics(page), 300);
  expect(await haptics(page)).toEqual(['tick', 'tick', 'tick']);
});
