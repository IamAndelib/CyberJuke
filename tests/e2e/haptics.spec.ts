import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { box, dragHandle, expectStable, openNowPlaying, start, touchTap } from '../helpers';

/**
 * The touch cues (ui/haptics.ts): what the page asks Android for, recorded by the test build. On a
 * phone each is the system's own feedback, following its Touch feedback setting (docs/TESTING.md).
 */

const haptics = (page: Page) => page.evaluate(() => (window as unknown as { __cyberjukeHaptics: string[] }).__cyberjukeHaptics?.slice() ?? []);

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
