import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import {
  box,
  bufferedAhead,
  nextFrame,
  openNowPlaying,
  openSettings,
  playAndOpen,
  playerCalls,
  recordToasts,
  saved,
  seedStorage,
  setOffline,
  start,
  toastsSeen,
  openLibrary,
  pastOpenGuard,
} from '../helpers';

/**
 * The listening cache (native): liked songs saved on the phone play offline, from any list,
 * nothing else does, and Settings sets its size. The browser has no cache: the test hook says which liked
 * songs native would report as saved.
 */

const track = (id: string) => ({
  id,
  ytId: 'abcdefghij' + id.slice(-1),
  title: 'Track ' + id,
  artist: 'A',
  genre: '',
  by: '',
  postTitle: '',
  postUrl: '',
  createdAt: '2026-01-01T00:00:00Z',
  nsfw: false,
  artworkUrl: '',
});
const LIKED = [track('l1'), track('l2'), track('l3')];

const BANNER = '[ offline ] no carrier · connect to play';
const BANNER_LIKED = '[ offline ] no carrier · your liked tracks still play';
const TAP = 'No carrier. Connect to play.';
const TAP_LIKED = 'No carrier. Your liked tracks still play.';
const NOT_SAVED = 'Not saved yet. Needs a connection.';

const queues = async (page: Page) => (await playerCalls(page, 'setQueue')).map((c) => c[1] as { n: number; context: { label: string } });

test('offline, any list plays its saved songs from the tapped one; unsaved rows are dimmed and say so', async ({ page, backend }) => {
  await seedStorage(page, { 'CapacitorStorage.liked': LIKED });
  await page.goto('/');
  await openLibrary(page, 'liked');
  const rows = page.getByTestId('liked-list').getByTestId('track-row');
  await expect(rows).toHaveCount(3);
  // Liked is sent to native, newest like first.
  const cacheCalls = async () => (await playerCalls(page)).filter((c) => c[0] === 'setLikedIds' || c[0] === 'signedOut');
  const likedIds = ['abcdefghij1', 'abcdefghij2', 'abcdefghij3'];
  await expect.poll(cacheCalls).toEqual([['setLikedIds', likedIds]]);
  await saved(page, ['abcdefghij1', 'abcdefghij3']);

  await setOffline(page, backend, true);
  await expect(page.getByTestId('offline-banner')).toHaveText(BANNER_LIKED);
  await expect(rows.nth(0).getByTestId('track-play')).not.toHaveAttribute('aria-disabled');
  await expect(rows.nth(2).getByTestId('track-play')).not.toHaveAttribute('aria-disabled');
  await expect(rows.nth(1).getByTestId('track-play')).toHaveAttribute('aria-disabled', 'true');
  await expect(rows.nth(1)).toHaveClass(/\boff\b/);

  // Not saved: says so, nothing starts.
  await rows.nth(1).getByTestId('track-play').click({ force: true });
  await expect(page.getByTestId('toast')).toHaveText(NOT_SAVED);
  await expect(page.getByTestId('mini-player')).toHaveCount(0);
  expect(await queues(page)).toHaveLength(0);

  // Saved: the saved ones play, from the tapped one.
  await rows.nth(2).getByTestId('track-play').click();
  await expect(page.getByTestId('mini-title')).toHaveText('Track l3');
  await expect.poll(() => queues(page)).toEqual([{ n: 2, context: { label: 'Liked', mode: 'list' } }]);

  // Play: the saved ones, in order.
  await page.getByTestId('lib-play-all').click();
  await expect(page.getByTestId('mini-title')).toHaveText('Track l1');
  await expect.poll(async () => (await queues(page)).at(-1)).toEqual({ n: 2, context: { label: 'Liked', mode: 'list' } });

  // Recently played follows the same rule: a saved liked song is bright there and plays, and
  // Play plays the saved ones.
  await openLibrary(page, 'recent');
  const recent = page.getByTestId('recent-list').getByTestId('track-row');
  await expect(recent).toHaveCount(2);
  for (const play of await recent.getByTestId('track-play').all()) await expect(play).not.toHaveAttribute('aria-disabled');
  const l3 = recent.filter({ hasText: 'Track l3' });
  await expect(l3).not.toHaveClass(/\boff\b/);
  // Past the double-tap window since Track l3 was tapped in Liked (it would be ignored).
  await page.waitForTimeout(500);
  await l3.getByTestId('track-play').click();
  await expect(page.getByTestId('mini-title')).toHaveText('Track l3');
  await expect.poll(async () => (await queues(page)).at(-1)).toEqual({ n: 2, context: { label: 'Recently played', mode: 'list' } });
  await page.getByTestId('lib-play-all').click();
  await expect(page.getByTestId('mini-title')).toHaveText('Track l3');
  await expect.poll(async () => (await queues(page)).length).toBe(4);

  // Back online: every row plays again.
  await setOffline(page, backend, false);
  await openLibrary(page, 'liked');
  for (const play of await rows.getByTestId('track-play').all()) await expect(play).not.toHaveAttribute('aria-disabled');
});

test.describe('signed out', () => {
  test.use({ signedIn: false });
  test('starting signed out, native hears Liked again before signedOut (it drops any members-only audio)', async ({ page }) => {
    await seedStorage(page, { 'CapacitorStorage.liked': LIKED });
    await page.goto('/');
    const likedIds = ['abcdefghij1', 'abcdefghij2', 'abcdefghij3'];
    await expect
      .poll(async () => (await playerCalls(page)).filter((c) => c[0] === 'setLikedIds' || c[0] === 'signedOut'))
      .toEqual([['setLikedIds', likedIds], ['setLikedIds', likedIds], ['signedOut']]);
  });
});

test('offline with liked songs saved, the banner and the refusal toast open Liked; with none, they ask to connect', async ({ page, backend }) => {
  await seedStorage(page, { 'CapacitorStorage.liked': LIKED });
  await start(page);
  await saved(page, ['abcdefghij2']);
  // A screen reader hears it go offline: the status region is there, empty, before the text comes.
  const region = page.getByTestId('offline-banner-status');
  await expect(region).toHaveAttribute('role', 'status');
  await expect(region).toHaveText('');
  await region.evaluate((el) => ((window as unknown as { __region: Element }).__region = el));
  await setOffline(page, backend, true);
  await expect(region).toHaveText(BANNER_LIKED);
  expect(await region.evaluate((el) => el === (window as unknown as { __region: Element }).__region)).toBe(true);
  // And back online: it hears that too, for a moment (the text is for screen readers only).
  await setOffline(page, backend, false);
  await expect(region).toHaveText('CONNECT. Back online.');
  expect(await region.locator('.sr-only').evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(1);
  await expect(region).toHaveText('', { timeout: 8000 });
  await setOffline(page, backend, true);
  await expect(region).toHaveText(BANNER_LIKED);

  // The banner opens Library, a full-size target.
  const banner = page.getByTestId('offline-banner');
  await expect(banner).toHaveText(BANNER_LIKED);
  expect((await page.getByTestId('offline-banner-library').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.getByTestId('offline-banner-library').click();
  await expect(page.getByTestId('screen-library')).toBeVisible();

  // Elsewhere, playing what isn't saved is refused, pointing to Library (Home's Shuffle plays them).
  await openLibrary(page, 'recent');
  await page.getByTestId('tab-home').click();
  await expect(page.getByTestId('shuffle-all')).toContainText('Shuffle liked tracks');
  // A tap this soon after the tab switch is ignored as a double tap's second half (OPEN_GUARD_MS).
  await pastOpenGuard(page);
  await page.getByTestId('screen-home').locator('.row.off').first().getByTestId('track-play').click({ force: true });
  await expect(page.getByTestId('toast')).toContainText(TAP_LIKED);
  await page.getByTestId('toast-action').click();
  await expect(page.getByTestId('screen-library')).toBeVisible();
  await openLibrary(page, 'liked');
  await expect(page.getByTestId('liked-list').getByTestId('track-row')).toHaveCount(3);

  // Nothing saved (yet): back to asking for a connection.
  await saved(page, []);
  await expect(banner).toHaveText(BANNER);
  await expect(page.getByTestId('offline-banner-library')).toHaveCount(0);
  await page.getByTestId('tab-home').click();
  await pastOpenGuard(page);
  // Dimmed (aria-disabled) with nothing saved; tapped anyway, it says why.
  await page.getByTestId('shuffle-all').click({ force: true });
  await expect(page.getByTestId('toast')).toHaveText(TAP);
  await expect(page.getByTestId('toast-action')).toHaveCount(0);
});

test('offline, no line of the page shows between the bar and the header over it', async ({ page, backend }) => {
  await start(page);
  await setOffline(page, backend, true);
  const bar = page.getByTestId('offline-banner');
  await expect(bar).toBeVisible();
  await openSettings(page);
  await page.getByTestId('screen-settings').evaluate((el) => el.scrollTo(0, 400));
  await nextFrame(page);
  const b = await box(bar);
  const png = await page.screenshot({ clip: { x: 4, y: b.y + b.height - 3, width: b.width - 8, height: 6 } });
  // Colours in each row of pixels across the join, decoded in the page: the bar's or the header's own, one each.
  const colours = await page.evaluate(
    async (bytes) => {
      const bmp = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
      const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      return Array.from({ length: bmp.height }, (_, y) => new Set(new Uint32Array(ctx.getImageData(0, y, bmp.width, 1).data.buffer)).size);
    },
    [...png],
  );
  expect(Math.max(...colours)).toBe(1);
});

test('with nothing playing, Add to queue says "Playing" when it starts the song (Q3); offline, unsaved, only why it was refused', async ({ page, backend }) => {
  await start(page);
  await setOffline(page, backend, true);
  await recordToasts(page);
  // A toast still showing is marked: the check below is the refusal's own toast.
  await page.getByTestId('toast').evaluateAll((els) => els.forEach((el) => el.setAttribute('data-before', '')));
  await page.getByTestId('track-more').first().click();
  await page.getByTestId('menu-add-queue').click();
  await expect(page.locator('[data-testid="toast"]:not([data-before])')).toHaveText(TAP);
  expect(await toastsSeen(page)).toEqual([TAP]); // no "Playing" before it
  expect(await queues(page)).toEqual([]);
  // Online, the same tap starts it and says so.
  await setOffline(page, backend, false);
  await page.getByTestId('track-more').first().click();
  await page.getByTestId('menu-add-queue').click();
  await expect(page.getByTestId('toast')).toHaveText('Playing');
  await expect(page.getByTestId('mini-player')).toBeVisible();
});

test('offline with a song playing, Add to queue of an unsaved song is refused and changes nothing (D3, QB8)', async ({ page, backend }) => {
  await start(page);
  await page.getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-player')).toBeVisible();
  const title = await page.getByTestId('mini-title').textContent();
  await setOffline(page, backend, true);
  await recordToasts(page);
  const adds = async () => await playerCalls(page, 'addToQueue');
  await page.getByTestId('track-more').nth(1).click();
  await page.getByTestId('menu-add-queue').click();
  await expect(page.getByTestId('toast')).toHaveText(TAP);
  // Only why: no "Added to queue" before it.
  expect(await toastsSeen(page)).toEqual([TAP]);
  expect(await adds()).toEqual([]);
  await expect(page.getByTestId('mini-title')).toHaveText(title!);
});

test('offline, Up next tells a screen reader which songs can\u2019t play', async ({ page, backend }) => {
  await start(page);
  await playAndOpen(page);
  await setOffline(page, backend, true);
  const row = page.getByTestId('upnext-row').first();
  await expect(row).toHaveClass(/\boff\b/);
  await expect(row.locator('.row-main')).toHaveAttribute('aria-disabled', 'true');
  // Back online: playable again.
  await setOffline(page, backend, false);
  await expect(row.locator('.row-main')).not.toHaveAttribute('aria-disabled');
});

test('offline, the track the app reopened on is dimmed and asks to connect unless saved; with audio loaded it plays', async ({ page, backend }) => {
  await seedStorage(page, { 'CapacitorStorage.liked': LIKED });
  await page.goto('/');
  await openLibrary(page, 'liked');
  const rows = page.getByTestId('liked-list').getByTestId('track-row');
  await expect(rows).toHaveCount(3);
  await saved(page, ['abcdefghij1']);
  const toggle = page.getByTestId('mini-toggle');
  const toast = page.getByTestId('toast');

  // Track l2 (liked, not saved) is current and paused with nothing loaded, as after a restart.
  await rows.nth(1).getByTestId('track-play').click();
  await expect(toggle).toHaveAttribute('aria-label', 'Pause');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-label', 'Play');
  await bufferedAhead(page, 0);
  await setOffline(page, backend, true);

  // Its row is dimmed like any unsaved song, and Play (mini player or its row) says why.
  const current = rows.nth(1);
  await expect(current).toHaveClass(/\bis-current\b/);
  await expect(current).toHaveClass(/\boff\b/);
  await expect(current.getByTestId('track-play')).toHaveAttribute('aria-disabled', 'true');
  await toggle.click();
  await expect(toast).toHaveText(NOT_SAVED);
  await expect(toggle).toHaveAttribute('aria-label', 'Play');
  // Any other tap clears the message first (past the row's double-tap window, too).
  await openLibrary(page, 'liked');
  await expect(toast).toHaveCount(0);
  await page.waitForTimeout(500);
  await current.getByTestId('track-play').click({ force: true });
  await expect(toast).toHaveText(NOT_SAVED);
  await expect(toggle).toHaveAttribute('aria-label', 'Play');
  await expect(page.getByTestId('mini-title')).toHaveText('Track l2');

  // With audio loaded ahead (paused mid-song), it is bright and resumes.
  await bufferedAhead(page, 30_000);
  await expect(current).not.toHaveClass(/\boff\b/);
  await expect(current.getByTestId('track-play')).not.toHaveAttribute('aria-disabled');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-label', 'Pause');
  await expect(page.getByTestId('mini-title')).toHaveText('Track l2');

  // A saved track the app reopened on plays from the phone, nothing loaded or not.
  await rows.nth(0).getByTestId('track-play').click();
  await expect(page.getByTestId('mini-title')).toHaveText('Track l1');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-label', 'Play');
  await bufferedAhead(page, 0);
  await expect(rows.nth(0)).not.toHaveClass(/\boff\b/);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-label', 'Pause');
});

test('offline, Now Playing says so too: with liked songs saved its line opens Liked; with none it asks to connect', async ({ page, backend }) => {
  await seedStorage(page, { 'CapacitorStorage.liked': LIKED });
  await start(page);
  await playAndOpen(page);
  // Online: no line.
  await expect(page.getByTestId('np-offline')).toHaveCount(0);

  // Offline with nothing saved: it asks to connect (the bar at the top is covered by the sheet).
  await setOffline(page, backend, true);
  const line = page.getByTestId('np-offline');
  await expect(line).toHaveText(BANNER);
  await expect(page.getByTestId('np-offline-status')).toHaveAttribute('role', 'status');
  await expect(page.getByTestId('np-offline-status')).toHaveText(BANNER);
  await expect(page.getByTestId('np-offline-library')).toHaveCount(0);
  // A bar across the top of Now Playing, as the app's own: full width, above the header, clear of its buttons.
  const sheet = (await page.getByTestId('now-playing').boundingBox())!;
  const box = (await line.boundingBox())!;
  const close = (await page.getByTestId('np-close').boundingBox())!;
  const more = (await page.getByTestId('np-more').boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(sheet.width - 1);
  expect(box.y + box.height).toBeLessThanOrEqual(Math.min(close.y, more.y));

  // With a liked song saved: they still play, and a tap closes the sheet and opens Library.
  await saved(page, ['abcdefghij2']);
  await expect(page.getByTestId('np-offline-library')).toHaveText(BANNER_LIKED);
  // Its whole height is the target.
  expect((await page.getByTestId('np-offline-library').boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.getByTestId('np-offline-library').click();
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  await expect(page.getByTestId('screen-library')).toBeVisible();

  // Back online: gone.
  await openNowPlaying(page);
  await expect(page.getByTestId('np-offline-library')).toBeVisible();
  await setOffline(page, backend, false);
  await expect(page.getByTestId('np-offline')).toHaveCount(0);
});

test('Clear cache takes only the recent songs: saved liked songs stay, offline too', async ({ page, backend }) => {
  await start(page);
  await openSettings(page);
  const body = 'The audio kept for recently played tracks goes. Recently played and saved liked tracks stay.';
  await page.getByTestId('cache-clear').click();
  const sheet = page.getByTestId('confirm-sheet');
  await expect(sheet).toContainText('Clear audio cache?');
  await expect(sheet).toContainText(body);
  await page.getByTestId('confirm-cancel').click();
  // Offline it no longer says nothing will play: the saved songs are untouched.
  await setOffline(page, backend, true);
  await page.getByTestId('cache-clear').click();
  await expect(sheet).toContainText(body);
  await expect(sheet).not.toContainText('No carrier');
});

test('Settings → Audio cache: 256 MB by default, three sizes sent to the player and kept, Clear cache, and Save liked tracks on mobile data', async ({
  page,
}) => {
  await page.goto('/');
  const sent = async () => (await playerCalls(page, 'setCacheLimit')).map((c) => c[1]);
  await expect.poll(sent).toEqual([{ mb: 256 }]);
  await openSettings(page);
  const setting = page.getByTestId('listening-cache');
  await expect(setting).toContainText('Audio cache');
  await expect(setting).toContainText('Keeps music playing when the signal drops.');
  // Saved liked songs are looked after by the app: no line about them here.
  await expect(setting).not.toContainText(/saved liked/i);
  // How much is in use is never shown.
  await expect(setting).not.toContainText(/in use/i);
  const group = page.getByRole('radiogroup', { name: 'Audio cache' });
  await expect(group.getByRole('radio')).toHaveText(['128 MB', '256 MB', '512 MB']);
  await expect(page.getByTestId('cache-256')).toHaveAttribute('aria-checked', 'true');
  // One Tab stop; the arrow keys move the choice.
  await page.getByTestId('cache-256').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('cache-512')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('cache-512')).toBeFocused();
  await page.getByTestId('cache-128').click();
  await expect(page.getByTestId('cache-128')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(sent).toEqual([{ mb: 256 }, { mb: 512 }, { mb: 128 }]);

  // Clear cache asks first. Cancel leaves it be.
  const clears = async () => (await playerCalls(page, 'clearCache')).length;
  await page.getByTestId('cache-clear').click();
  const sheet = page.getByTestId('confirm-sheet');
  await expect(sheet).toContainText('Clear audio cache?');
  await expect(page.getByTestId('confirm-ok')).toHaveText('Clear cache');
  await page.getByTestId('confirm-cancel').click();
  await expect(sheet).toBeHidden();
  expect(await clears()).toBe(0);
  await page.getByTestId('cache-clear').click();
  await page.getByTestId('confirm-ok').click();
  await expect(page.getByTestId('toast')).toHaveText('Audio cache cleared');
  expect(await clears()).toBe(1);

  await page.reload();
  await expect.poll(sent).toEqual([{ mb: 128 }]);
  await openSettings(page);
  await expect(page.getByTestId('cache-128')).toHaveAttribute('aria-checked', 'true');

  // Save liked tracks on mobile data: off by default (liked songs are saved on Wi-Fi only), sent to
  // the player, and kept.
  const mobileData = async () => (await playerCalls(page, 'setDownloadOnMobileData')).map((c) => c[1]);
  const toggle = page.getByTestId('mobile-data-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle).toHaveAccessibleName('Save liked tracks on mobile data');
  await expect(toggle).toHaveAccessibleDescription('Liked tracks save to play offline. Off: on Wi-Fi only.');
  await expect.poll(mobileData).toEqual([{ enabled: false }]);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect.poll(mobileData).toEqual([{ enabled: false }, { enabled: true }]);
  await page.reload();
  await expect.poll(mobileData).toEqual([{ enabled: true }]);
});

test('Liked says in its subtitle how many of its tracks play offline, and dims the rest, also online, where they still play', async ({ page, backend }) => {
  await seedStorage(page, { 'CapacitorStorage.liked': LIKED });
  await page.goto('/');
  await openLibrary(page, 'liked');
  const count = page.getByTestId('screen-liked').locator('.topbar-sub');
  const rows = page.getByTestId('liked-list').getByTestId('track-row');
  await expect(rows).toHaveCount(3);
  await expect(count).toHaveText('3 tracks (0 playable offline)');
  await saved(page, ['abcdefghij1', 'abcdefghij3']);
  await expect(count).toHaveText('3 tracks (2 playable offline)');
  // The subtitle says how many, and the list's fading shows which.
  // The one not saved yet is faded, as offline, but still plays: it isn't disabled.
  await expect(rows.nth(1)).toHaveClass(/\boff\b/);
  await expect(rows.nth(0)).not.toHaveClass(/\boff\b/);
  await expect(rows.nth(2)).not.toHaveClass(/\boff\b/);
  const unsaved = rows.nth(1).getByTestId('track-play');
  await expect(unsaved).not.toHaveAttribute('aria-disabled');
  await expect(unsaved).toHaveAccessibleName('Play Track l2 by A, not saved to play offline');
  await unsaved.click();
  await expect(page.getByTestId('mini-title')).toHaveText('Track l2');
  // Playing, it isn't faded.
  await expect(rows.nth(1)).not.toHaveClass(/\boff\b/);
  // Elsewhere (Recently played) nothing is faded online.
  await openLibrary(page, 'recent');
  await expect(page.getByTestId('recent-list').getByTestId('track-row').first()).toBeVisible();
  await expect(page.getByTestId('recent-list').locator('.row.off')).toHaveCount(0);

  // Offline, the same count; all saved, just the count.
  await openLibrary(page, 'liked');
  await setOffline(page, backend, true);
  await expect(count).toHaveText('3 tracks (2 playable offline)');
  await setOffline(page, backend, false);
  await saved(page, ['abcdefghij1', 'abcdefghij2', 'abcdefghij3']);
  await expect(count).toHaveText('3 tracks');
  await expect(page.getByTestId('liked-list').locator('.row.off')).toHaveCount(0);
});

test('offline, the playing song tapped in another list still opens Now Playing: no new list that could not load', async ({ page, backend }) => {
  await seedStorage(page, { 'CapacitorStorage.liked': LIKED });
  await page.goto('/');
  await openLibrary(page, 'liked');
  await saved(page, ['abcdefghij1']);
  await page.getByTestId('liked-list').getByTestId('track-play').nth(1).click();
  await expect(page.getByTestId('mini-title')).toHaveText('Track l2');
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Pause');
  await openLibrary(page, 'recent');
  await setOffline(page, backend, true);
  const before = (await queues(page)).length;
  await page.getByTestId('recent-list').getByTestId('track-play').first().click();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  expect(await queues(page)).toHaveLength(before);
  await expect(page.getByTestId('mini-title')).toHaveText('Track l2');
});
