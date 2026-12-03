import { expect, type Page } from '@playwright/test';
import { nextFrame, toastsGone } from '../helpers';

export const THEMES = ['dark', 'light', 'c64', 'vt320', 'matrix', 'crypt', 'bubblegum', 'brutalist'] as const;

/** Nothing loading, fonts in, every visible image decoded, a frame painted; with `toasts`, no toast showing either. */
export async function settle(page: Page, toasts = false): Promise<void> {
  await expect(page.getByTestId('skeleton')).toHaveCount(0);
  if (toasts) await toastsGone(page);
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.images].every((img) => {
          const r = img.getBoundingClientRect();
          const onScreen = r.bottom > 0 && r.top < innerHeight && r.width > 0;
          return !onScreen || img.complete;
        }),
      ),
    )
    .toBe(true);
  await nextFrame(page);
}
