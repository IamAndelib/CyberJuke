import { expect, test } from '../../fixtures';
import {
  clockStart,
  homeSettled,
  isFeedQuery,
  playOn,
  recordToasts,
  runFor,
  setVisibility,
  start,
  toastsSeen,
  tracksEndedIn,
  openLibrary,
  isCatalogQuery,
  toNextPage,
} from '../../helpers';

/**
 * An hour with the phone in the pocket, screen locked, music on. In the background the app
 * asks Cyberspace for nothing; back in the foreground it catches up once: the new-tracks
 * check, the catalog's hourly refresh, and the one list that had failed before the screen
 * went dark. The hour passes on the faked clock, a track at a time (playOn).
 */

test('an hour locked: nothing is asked in the background; on return one check, one catalog refresh, the failed list once', async ({ page, backend }) => {
  await clockStart(page);
  await start(page);
  await recordToasts(page);
  const title = (await page.getByTestId('track-title').first().textContent())!.trim();
  await page.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-title')).toHaveText(title);
  // The start-up's own requests (the catalog) are done: what is dropped below is Latest's next page.
  await homeSettled(page, backend);
  // Latest's next page failed just before (both tries lost in a handover): the list's end offers Retry.
  const home = page.getByTestId('screen-home');
  const retry = home.getByRole('button', { name: 'Retry loading more' });
  backend.failNext = 2;
  await toNextPage(page, backend);
  await expect(retry).toBeVisible();
  await expect(page.getByTestId('offline-banner')).toHaveCount(0);
  const asked = backend.queries.length;

  // Screen locked, an hour passes.
  const HOUR = 61 * 60_000;
  await setVisibility(page, 'hidden');
  await playOn(page, HOUR);
  expect(backend.queries.length, 'requests while in the background').toBe(asked);
  // The music played on, through about twenty tracks.
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Pause');
  await expect(page.getByTestId('mini-title')).not.toHaveText(title);

  // Unlocked: the app catches up, once each.
  await setVisibility(page, 'visible');
  await expect(retry).toHaveCount(0);
  const limits = () =>
    backend.queries
      .slice(asked)
      .map((q) => q.limit ?? 0)
      .sort((a, b) => a - b);
  await expect.poll(limits).toEqual([24, 25, 50]);
  const since = backend.queries.slice(asked);
  expect(since.filter(isFeedQuery)).toHaveLength(1);
  // The catalog's refresh stops at the posts it has: one page.
  expect(since.filter(isCatalogQuery)).toHaveLength(1);
  // And then nothing more for a while.
  await runFor(page, 10_000);
  expect(limits()).toEqual([24, 25, 50]);
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'recent');
  // Recently played: the track that was playing and every one that followed it.
  const count = Number(/(\d+)/.exec((await page.getByTestId('lib-recent').textContent())!)![1]);
  expect(count).toBe(tracksEndedIn(HOUR) + 1);
  expect(await toastsSeen(page)).toEqual([]);
});
