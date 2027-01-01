import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import {
  androidBack,
  backCalls,
  dragHandle,
  hold,
  lineCount,
  nextRows,
  openLibrary,
  openNowPlaying,
  openSearch,
  playerCalls,
  saved as savedAudio,
  seedStorage,
  setOffline,
  SETTINGS_KEY,
  start,
  queueState,
  fileKey,
  pastOpenGuard,
  openGenres,
} from '../helpers';

/** Your own playlists: Library's Playlists section and a playlist's page (adding comes from the player, the menu and the queue). */

const FILE = fileKey('data/cyberjuke/playlists.json');

const tr = (n: number) => ({
  id: `post${n}`,
  ytId: `abcdefghij${n}`,
  title: `Song ${n}`,
  artist: 'Seeded Artist',
  genre: 'test',
  by: 'someone',
  postTitle: '',
  postUrl: '',
  createdAt: '2026-01-01T00:00:00Z',
  nsfw: false,
  artworkUrl: `https://i.ytimg.com/vi/abcdefghij${n}/hqdefault.jpg`,
});
const seeded = (playlists: unknown[]) => ({ [FILE]: { version: 1, playlists } });
const NIGHT = { id: 'pn', name: 'Night drive', created: 2, updated: 2, tracks: [tr(1), tr(2), tr(3)] };
const EMPTY = { id: 'pe', name: 'Road trip', created: 1, updated: 1, tracks: [] };

const titles = (page: Page) => page.getByTestId('screen-playlist').getByTestId('track-title');
const saved = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), FILE);

async function openPlaylist(page: Page, name: string) {
  await page.getByTestId('tab-library').click();
  await page.getByTestId('lib-playlist').filter({ hasText: name }).click();
  await expect(page.getByTestId('screen-playlist')).toBeVisible();
  // A tap where the row was, this soon, is the opening tap's double (nav.ts OPEN_GUARD_MS).
  await pastOpenGuard(page);
}

test('with no playlists Library says so; New playlist names one and opens it, empty, and it is there after a restart', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-library').click();
  await expect(page.getByTestId('lib-playlists-empty')).toContainText('No playlists yet');
  await page.getByTestId('lib-make-playlist').click();
  const sheet = page.getByTestId('name-sheet');
  await expect(sheet).toContainText('New playlist');
  // The field has focus, so the keyboard comes up for typing at once.
  await expect(page.getByTestId('name-input')).toBeFocused();
  // No label over it: a faded "Playlist name" inside until you type, and TalkBack still names it.
  await expect(page.getByTestId('name-input')).toHaveAttribute('placeholder', 'Playlist name');
  await expect(sheet.getByRole('textbox', { name: 'Playlist name' })).toBeVisible();
  await expect(sheet.getByText('Name', { exact: true })).toHaveCount(0);
  await expect(page.getByTestId('name-ok')).toBeDisabled();
  await page.getByTestId('name-input').fill('   ');
  await expect(page.getByTestId('name-ok')).toBeDisabled();
  await page.getByTestId('name-input').fill('  Road   trip ');
  await page.getByTestId('name-ok').click();
  await expect(page.getByTestId('screen-playlist')).toBeVisible();
  await expect(page.getByTestId('pl-title')).toHaveText('Road trip');
  await expect(page.getByTestId('pl-empty')).toContainText('No tracks yet');
  await expect(page.getByTestId('toast')).toHaveCount(0);
  await page.reload();
  await page.getByTestId('tab-library').click();
  await expect(page.getByTestId('lib-playlist-name')).toHaveText(['Road trip']);
  await expect(page.getByTestId('lib-playlist')).toContainText('0 tracks');
});

test('Cancel with a name typed makes no playlist', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-library').click();
  await page.getByTestId('lib-make-playlist').click();
  await page.getByTestId('name-input').fill('Not this one');
  await page.getByTestId('name-cancel').click();
  await expect(page.getByTestId('name-sheet')).toBeHidden();
  await expect(page.getByTestId('screen-playlist')).toHaveCount(0);
  await expect(page.getByTestId('lib-playlists-empty')).toBeVisible();
});

test('Cancel with a new name typed leaves the playlist its name', async ({ page }) => {
  await seedStorage(page, seeded([NIGHT]));
  await start(page);
  await openPlaylist(page, 'Night drive');
  await page.getByTestId('pl-more').click();
  await page.getByTestId('pl-rename').click();
  await page.getByTestId('name-input').fill('Not this one');
  await page.getByTestId('name-cancel').click();
  await expect(page.getByTestId('name-sheet')).toBeHidden();
  await expect(page.getByTestId('pl-title')).toHaveText('Night drive');
});

test('on a 320 px phone the count line stays on screen in every theme: it wraps at " · "', async ({ page }) => {
  // A video id is 11 characters (tr's are, up to 9).
  const many = { ...NIGHT, tracks: Array.from({ length: 1000 }, (_, k) => ({ ...tr(k + 1), ytId: `v${String(k).padStart(10, '0')}` })) };
  await page.setViewportSize({ width: 320, height: 760 });
  for (const theme of ['dark', 'c64', 'vt320']) {
    await seedStorage(page, { ...seeded([many]), [SETTINGS_KEY]: { theme } });
    await page.goto('/');
    await openPlaylist(page, 'Night drive');
    const count = page.getByTestId('pl-count');
    await expect(count).toHaveText('Playlist · 1000 tracks');
    const fits = await count.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth);
    expect(fits, theme).toBe(true);
  }
});

test.describe('a playlist', () => {
  test.beforeEach(async ({ page }) => {
    await seedStorage(page, seeded([NIGHT, EMPTY]));
    await page.goto('/');
  });

  test('Library lists them newest first, under its lists; a row opens the page, whose songs play as "Playing from" it', async ({ page }) => {
    await page.getByTestId('tab-library').click();
    await expect(page.getByTestId('lib-playlist-name')).toHaveText(['Night drive', 'Road trip']);
    await expect(page.getByTestId('lib-playlist').first()).toContainText('3 tracks');
    await expect(page.getByTestId('lib-new-playlist')).toBeVisible();
    await openPlaylist(page, 'Night drive');
    await expect(page.getByTestId('pl-count')).toHaveText('Playlist · 3 tracks');
    await expect(titles(page)).toHaveText(['Song 1', 'Song 2', 'Song 3']);
    await page.getByTestId('pl-list').getByTestId('track-play').nth(1).click();
    await expect(page.getByTestId('mini-title')).toHaveText('Song 2');
    await openNowPlaying(page);
    await expect(page.getByTestId('now-playing')).toContainText('Playing from Night drive');
    const q = await queueState(page);
    expect(q.list.map((t) => t.title)).toEqual(['Song 3']);
  });

  test('"Playing from Night drive" opens the playlist in Library, from another tab too, as "Created"\'s [Open] does: Back returns there; once it is deleted, it is text', async ({
    page,
  }) => {
    await openPlaylist(page, 'Night drive');
    await page.getByTestId('pl-list').getByTestId('track-play').first().click();
    await page.getByTestId('tab-home').click();
    await openNowPlaying(page);
    const open = page.getByTestId('np-from-open');
    await expect(open).toHaveAccessibleName('Playing from Night drive: open it');
    await open.click();
    await expect(page.getByTestId('now-playing')).toBeHidden();
    // On Library's tab, where your playlists live; Back goes back to Home.
    const shown = page.locator('[data-testid="screen-playlist"]:visible');
    await expect(shown.getByTestId('pl-count')).toHaveText('Playlist · 3 tracks');
    await expect(page.getByTestId('tab-library')).toHaveAttribute('aria-current', 'page');
    await androidBack(page);
    await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');
    await openNowPlaying(page);
    await page.getByTestId('np-from-open').click();
    // Deleted, it has no page: the line stays, as text.
    await shown.getByTestId('pl-more').click();
    await page.getByTestId('pl-delete').click();
    await page.getByTestId('confirm-ok').click();
    await openNowPlaying(page);
    await expect(page.getByTestId('np-from')).toHaveText('Playing from Night drive');
    await expect(page.getByTestId('np-from-open')).toHaveCount(0);
  });

  test('a cover is the first four covers, a note in each square without one; an empty playlist is its icon', async ({ page }) => {
    await page.getByTestId('tab-library').click();
    const night = page.getByTestId('lib-playlist').filter({ hasText: 'Night drive' });
    await expect(night.locator('.mosaic .art')).toHaveCount(3);
    await expect(night.getByTestId('mosaic-note')).toHaveCount(1);
    await expect(page.getByTestId('lib-playlist').filter({ hasText: 'Road trip' }).locator('.mosaic-empty')).toHaveCount(1);
    await openPlaylist(page, 'Night drive');
    await expect(page.getByTestId('screen-playlist').locator('.album-cover').getByTestId('mosaic-note')).toHaveCount(1);
  });

  test('the grid button shows Library as tiles, three to a row, and it stays so after a restart; a tile opens its page', async ({ page }) => {
    await page.getByTestId('tab-library').click();
    await expect(page.getByTestId('lib-layout')).toHaveAccessibleName('Show as a grid');
    await page.getByTestId('lib-layout').click();
    await expect(page.getByTestId('lib-layout')).toHaveAccessibleName('Show as a list');
    const tops = async (id: string) => await page.getByTestId(id).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    const lists = [...(await tops('lib-liked')), ...(await tops('lib-recent'))];
    expect(new Set(lists).size).toBe(1);
    const covers = await tops('lib-playlist');
    expect(covers).toHaveLength(2);
    expect(covers[0]).toBe(covers[1]);
    await expect(page.getByTestId('lib-playlist-name')).toHaveText(['Night drive', 'Road trip']);
    // Every tile is one framed card with its shadow, as cover cards are elsewhere; a cover's own
    // squares have none (it would draw a line inside the cover).
    const shadow = (sel: string) =>
      page
        .locator(sel)
        .first()
        .evaluate((el) => getComputedStyle(el).boxShadow);
    expect(await shadow('.lib-grid .lib-cell > .lib-tile')).not.toBe('none');
    expect(await shadow('.lib-grid .lib-cell > .mosaic')).not.toBe('none');
    expect(await shadow('.lib-grid .mosaic > .art')).toBe('none');
    await page.reload();
    await page.getByTestId('tab-library').click();
    await expect(page.getByTestId('screen-library').locator('.lib-grid')).toHaveCount(2);
    await page.getByTestId('lib-liked').click();
    await expect(page.getByTestId('screen-liked')).toBeVisible();
  });

  test("Edit tracks moves them with Up next's handle (a drag, ↑ ↓ on it, or its menu's Move up and Move down) and takes one out with ✕ (Undo puts it back); Done ends it, and it is kept", async ({
    page,
  }) => {
    await openPlaylist(page, 'Night drive');
    await page.getByTestId('pl-more').click();
    await expect(page.getByTestId('pl-edit')).toHaveText('Edit tracks');
    await page.getByTestId('pl-edit').click();
    const rows = page.getByTestId('pl-edit-row');
    // No ↑ ↓ buttons: each row has ✕ and then the handle, at its edge.
    await expect(rows.first().locator('button')).toHaveCount(2);
    await expect(rows.first().getByTestId('pl-drag')).toHaveAccessibleName('Move Song 1');
    const h = (await rows.first().boundingBox())!.height;
    // Held, then dragged down past the next row's middle: it lands there, with a touch cue as it lifts and lands.
    await dragHandle(rows.first(), 1 * h);
    await expect(titles(page)).toHaveText(['Song 2', 'Song 1', 'Song 3']);
    expect(await page.evaluate(() => window.__cyberjukeHaptics)).toEqual(['pickUp', 'drop']);
    // The rows sit at their places at once, not left shifted by the drag.
    expect(await rows.evaluateAll((els) => els.map((e) => (e as HTMLElement).style.transform))).toEqual(['', '', '']);
    // A quick swipe from the handle scrolls, and moves nothing.
    await dragHandle(rows.nth(2), -2 * h, false);
    await expect(titles(page)).toHaveText(['Song 2', 'Song 1', 'Song 3']);
    // From a keyboard, ↑ ↓ on the handle; focus stays on it.
    await rows.nth(2).getByTestId('pl-drag').focus();
    await page.keyboard.press('ArrowUp');
    await expect(titles(page)).toHaveText(['Song 2', 'Song 3', 'Song 1']);
    await expect(rows.nth(1).getByTestId('pl-drag')).toBeFocused();
    // A tap on the handle opens the track's menu (TalkBack): Move up and Move down, only where it can go.
    await rows.first().getByTestId('pl-drag').click();
    const menu = page.getByTestId('track-menu');
    await expect(menu.getByTestId('menu-move-up')).toHaveCount(0);
    await menu.getByTestId('menu-move-down').click();
    await expect(titles(page)).toHaveText(['Song 3', 'Song 2', 'Song 1']);
    await rows.last().getByTestId('pl-drag').click();
    await expect(menu.getByTestId('menu-move-down')).toHaveCount(0);
    await menu.getByTestId('menu-move-up').click();
    await expect(titles(page)).toHaveText(['Song 3', 'Song 1', 'Song 2']);
    await rows.nth(1).getByTestId('pl-remove').click();
    await expect(titles(page)).toHaveText(['Song 3', 'Song 2']);
    await expect(page.getByTestId('toast').last()).toContainText('Removed from Night drive');
    await page.getByTestId('toast').last().getByRole('button', { name: 'Undo' }).click();
    await expect(titles(page)).toHaveText(['Song 3', 'Song 1', 'Song 2']);
    await rows.nth(2).getByTestId('pl-remove').click();
    await page.getByTestId('pl-done').click();
    await expect(page.getByTestId('pl-edit-row')).toHaveCount(0);
    await expect(titles(page)).toHaveText(['Song 3', 'Song 1']);
    await expect
      .poll(async () => (await saved(page))?.playlists?.find((p: { id: string }) => p.id === 'pn')?.tracks.map((t: { title: string }) => t.title))
      .toEqual(['Song 3', 'Song 1']);
  });

  test('a track held on the playlist, or its ⋯, offers "Remove from Night drive", with Undo; elsewhere it does not', async ({ page }) => {
    await openPlaylist(page, 'Night drive');
    const menu = page.getByTestId('track-menu');
    const remove = menu.getByTestId('menu-remove-playlist');
    await hold(page.getByTestId('pl-list').getByTestId('track-play').nth(1), menu);
    await expect(menu.locator('.sheet-head .row-title')).toHaveText('Song 2');
    await expect(remove).toHaveText('Remove from Night drive');
    await remove.click();
    await expect(menu).toBeHidden();
    await expect(titles(page)).toHaveText(['Song 1', 'Song 3']);
    const toast = page.getByTestId('toast').last();
    await expect(toast).toContainText('Removed from Night drive');
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(titles(page)).toHaveText(['Song 1', 'Song 2', 'Song 3']);
    // Its ⋯ too.
    await page.getByTestId('pl-list').getByTestId('track-more').first().click();
    await expect(remove).toHaveText('Remove from Night drive');
    await remove.click();
    await expect(titles(page)).toHaveText(['Song 2', 'Song 3']);
    await expect
      .poll(async () => (await saved(page))?.playlists?.find((p: { id: string }) => p.id === 'pn')?.tracks.map((t: { title: string }) => t.title))
      .toEqual(['Song 2', 'Song 3']);
    // The same track held anywhere else has no Remove from a playlist.
    await page.getByTestId('pl-list').getByTestId('track-play').first().click();
    await openNowPlaying(page);
    await page.getByTestId('np-more').click();
    await expect(menu).toBeVisible();
    await expect(remove).toHaveCount(0);
  });

  test('after Remove from the playlist, focus (TalkBack, a keyboard) goes to the next row, or the one before at the end', async ({ page }) => {
    await openPlaylist(page, 'Night drive');
    const list = page.getByTestId('pl-list');
    const removeVia = async (n: number) => {
      await list.getByTestId('track-more').nth(n).focus();
      await page.keyboard.press('Enter');
      // The menu has taken focus (its first item), as it does a frame after it opens.
      await expect(page.getByTestId('menu-start-radio')).toBeFocused();
      await page.getByTestId('menu-remove-playlist').focus();
      await page.keyboard.press('Enter');
    };
    await removeVia(1);
    await expect(titles(page)).toHaveText(['Song 1', 'Song 3']);
    await expect(list.getByTestId('track-play').nth(1)).toBeFocused();
    await expect(list.getByTestId('track-play').nth(1)).toHaveAccessibleName(/Song 3/);
    await removeVia(1);
    await expect(titles(page)).toHaveText(['Song 1']);
    await expect(list.getByTestId('track-play').first()).toBeFocused();
  });

  test('holding a playlist in Library, a row or a tile, opens its ⋯ menu; a tap still opens it, and Edit tracks opens it to edit', async ({ page }) => {
    await page.getByTestId('tab-library').click();
    const night = page.getByTestId('lib-playlist').filter({ hasText: 'Night drive' });
    const menu = page.getByTestId('pl-menu');
    await hold(night, menu);
    await expect(menu.locator('.sheet-head .row-title')).toHaveText('Night drive');
    await expect(menu.locator('.sheet-item')).toHaveText([/Add to queue$/, /Add to playlist$/, /Edit tracks$/, /Rename playlist$/, /Delete playlist$/]);
    // Releasing the finger taps nothing in the menu, nor opens the playlist under it.
    await expect(menu).toBeVisible();
    await expect(page.getByTestId('screen-playlist')).toHaveCount(0);
    await page.getByTestId('pl-edit').click();
    await expect(page.getByTestId('pl-title')).toHaveText('Night drive');
    await expect(page.getByTestId('pl-edit-row')).toHaveCount(3);
    await page.getByTestId('pl-done').click();
    await page.getByTestId('playlist-back').click();
    // As tiles too.
    await page.getByTestId('lib-layout').click();
    await hold(page.getByTestId('lib-playlist').filter({ hasText: 'Road trip' }), menu);
    await expect(menu.locator('.sheet-head .row-title')).toHaveText('Road trip');
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await page.waitForTimeout(350);
    await page.getByTestId('lib-playlist').filter({ hasText: 'Night drive' }).click();
    await expect(page.getByTestId('pl-title')).toHaveText('Night drive');
  });

  test('Rename takes a new name (not an empty one); Delete asks first, then the playlist goes with Undo, which brings it back with its songs', async ({
    page,
  }) => {
    await openPlaylist(page, 'Night drive');
    await page.getByTestId('pl-more').click();
    await page.getByTestId('pl-rename').click();
    await expect(page.getByTestId('name-input')).toHaveValue('Night drive');
    await expect(page.getByTestId('name-input')).toBeFocused();
    await page.getByTestId('name-input').fill('');
    await expect(page.getByTestId('name-ok')).toBeDisabled();
    await page.getByTestId('name-input').fill('Late night drive');
    await page.getByTestId('name-input').press('Enter');
    await expect(page.getByTestId('pl-title')).toHaveText('Late night drive');
    await page.getByTestId('pl-more').click();
    await page.getByTestId('pl-delete').click();
    const confirm = page.getByTestId('confirm-sheet');
    await expect(confirm).toContainText('Delete Late night drive?');
    await expect(confirm).toContainText('Only the playlist goes. Its 3 tracks stay everywhere else.');
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('screen-library')).toBeVisible();
    await expect(page.getByTestId('lib-playlist-name')).toHaveText(['Road trip']);
    const toast = page.getByTestId('toast').filter({ hasText: 'Deleted Late night drive' });
    await toast.getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('lib-playlist-name')).toHaveText(['Late night drive', 'Road trip']);
    await page.getByTestId('lib-playlist').filter({ hasText: 'Late night drive' }).click();
    await expect(titles(page)).toHaveCount(3);
  });

  test('⋯ adds the whole playlist to the queue, in order, or to another playlist (not to itself, and with no Undo), before Edit, Rename and Delete', async ({
    page,
  }) => {
    // Something plays, so Add to queue queues rather than starts.
    await page.getByTestId('tab-home').click();
    await page.getByTestId('track-play').first().click();
    await expect(page.getByTestId('mini-player')).toBeVisible();
    await openPlaylist(page, 'Night drive');
    await page.getByTestId('pl-more').click();
    const menu = page.getByTestId('pl-menu');
    await expect(menu.locator('.sheet-item')).toHaveText([/Add to queue$/, /Add to playlist$/, /Edit tracks$/, /Rename playlist$/, /Delete playlist$/]);
    await page.getByTestId('list-add-queue').click();
    await expect(page.getByTestId('toast')).toHaveText('Added 3 tracks to queue');
    await expect.poll(async () => (await queueState(page)).queued.map((t) => t.title)).toEqual(['Song 1', 'Song 2', 'Song 3']);

    await page.getByTestId('pl-more').click();
    await page.getByTestId('list-add-playlist').click();
    const sheet = page.getByTestId('add-to-playlist');
    await expect(sheet).toContainText('Night drive · 3 tracks');
    // Not into itself.
    const itself = sheet.getByTestId('pl-pick').filter({ hasText: 'Night drive' });
    await expect(itself).toBeDisabled();
    await expect(itself).toContainText('This playlist');
    await sheet.getByTestId('pl-pick').filter({ hasText: 'Road trip' }).click();
    const toast = page.getByTestId('toast');
    await expect(toast).toHaveText('Added to Road trip');
    // An add has no Undo: only a removal does.
    await expect(toast.getByRole('button')).toHaveCount(0);
    const tracksOf = async (id: string) =>
      (await saved(page))?.playlists?.find((p: { id: string }) => p.id === id)?.tracks.map((t: { title: string }) => t.title);
    await expect.poll(() => tracksOf('pe')).toEqual(['Song 1', 'Song 2', 'Song 3']);
  });

  test('offline, ⋯ → Add to queue adds the saved tracks only, and says how many', async ({ page, backend }) => {
    await page.getByTestId('tab-home').click();
    await page.getByTestId('track-play').first().click();
    await expect(page.getByTestId('mini-player')).toBeVisible();
    await openPlaylist(page, 'Night drive');
    await savedAudio(page, ['abcdefghij2']);
    await setOffline(page, backend, true);
    await page.getByTestId('pl-more').click();
    await page.getByTestId('list-add-queue').click();
    await expect(page.getByTestId('toast')).toHaveText('Added 1 track to queue');
    await expect.poll(async () => (await queueState(page)).queued.map((t) => t.title)).toEqual(['Song 2']);
  });

  test('a drag under way ends where it started when the tracks change under it (an Undo), and the lift moves nothing', async ({ page }) => {
    await openPlaylist(page, 'Night drive');
    await page.getByTestId('pl-more').click();
    await page.getByTestId('pl-edit').click();
    const rows = page.getByTestId('pl-edit-row');
    await rows.nth(2).getByTestId('pl-remove').click();
    await expect(titles(page)).toHaveText(['Song 1', 'Song 2']);
    const h = (await rows.first().boundingBox())!.height;
    const b = (await rows.first().getByTestId('pl-drag').boundingBox())!;
    const x = b.x + b.width / 2;
    const y = b.y + b.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await expect(page.locator('.row.dragging')).toHaveCount(1);
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (1.6 * h * i) / 6, id: 1 }] });
    // The finger is still down: Undo puts Song 3 back (its button pressed by the page, not the finger).
    await page
      .getByTestId('toast')
      .last()
      .getByTestId('toast-action')
      .evaluate((el) => (el as HTMLElement).click());
    await expect(titles(page)).toHaveText(['Song 1', 'Song 2', 'Song 3']);
    await expect(page.locator('.row.dragging')).toHaveCount(0);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + 2.2 * h, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await expect(titles(page)).toHaveText(['Song 1', 'Song 2', 'Song 3']);
    expect(await rows.evaluateAll((els) => els.map((e) => (e as HTMLElement).style.transform))).toEqual(['', '', '']);
  });

  test('Undo after ✕ in Edit songs: the song comes back in its place and glows for a moment', async ({ page }) => {
    await openPlaylist(page, 'Night drive');
    await page.getByTestId('pl-more').click();
    await page.getByTestId('pl-edit').click();
    const rows = page.getByTestId('pl-edit-row');
    await rows.nth(1).getByTestId('pl-remove').click();
    await expect(titles(page)).toHaveText(['Song 1', 'Song 3']);
    await page.getByTestId('toast').last().getByRole('button', { name: 'Undo' }).click();
    await expect(titles(page)).toHaveText(['Song 1', 'Song 2', 'Song 3']);
    await expect(page.locator('[data-testid="pl-edit-row"].moved')).toHaveCount(1);
    await expect(rows.nth(1)).toHaveClass(/\bmoved\b/);
    await expect(page.locator('[data-testid="pl-edit-row"].moved')).toHaveCount(0, { timeout: 3000 });
  });

  test('Android back while editing ends the editing first, then leaves the playlist', async ({ page }) => {
    await openPlaylist(page, 'Night drive');
    await page.getByTestId('pl-more').click();
    await page.getByTestId('pl-edit').click();
    await expect(page.getByTestId('pl-edit-row')).toHaveCount(3);
    // Focus on a song's handle, moved down with ↓ (its row goes when editing ends).
    await page.getByTestId('pl-edit-row').first().getByTestId('pl-drag').focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('pl-edit-row').nth(1).getByTestId('pl-drag')).toBeFocused();
    await androidBack(page);
    await expect(page.getByTestId('pl-edit-row')).toHaveCount(0);
    // Focus (TalkBack, a keyboard) lands on the playlist's ⋯, where editing began.
    await expect(page.getByTestId('pl-more')).toBeFocused();
    await expect(page.getByTestId('screen-playlist')).toBeVisible();
    await androidBack(page);
    await expect(page.getByTestId('screen-library')).toBeVisible();
  });

  test('an empty playlist offers Browse the Jukebox, which opens Home; Android back returns to the playlist', async ({ page }) => {
    await openPlaylist(page, 'Road trip');
    await page.getByTestId('pl-empty').getByTestId('browse-jukebox').click();
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');
    // Native hands back to the page (it doesn't close the app), and back is where you were.
    await expect.poll(async () => (await backCalls(page)).at(-1)).toBe(true);
    await androidBack(page);
    await expect(page.getByTestId('screen-playlist')).toBeVisible();
    await expect(page.getByTestId('screen-playlist')).toContainText('Road trip');
    await expect(page.getByTestId('tab-library')).toHaveAttribute('aria-current', 'page');
    // Then on as usual: Library's list, then Home.
    await androidBack(page);
    await expect(page.getByTestId('screen-library')).toBeVisible();
    await androidBack(page);
    await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');
    // A tab-bar tap keeps today's rule: Home is Home's root, and back leaves the app.
    await openPlaylist(page, 'Road trip');
    await page.getByTestId('pl-empty').getByTestId('browse-jukebox').click();
    await page.getByTestId('tab-home').click();
    await expect.poll(async () => (await backCalls(page)).at(-1)).toBe(false);
  });

  test('Here searches the playlist; an empty one says how to add songs', async ({ page }) => {
    await openPlaylist(page, 'Road trip');
    await expect(page.getByTestId('pl-empty')).toContainText('Add tracks with');
    await page.getByTestId('playlist-back').click();
    await openLibrary(page, 'liked');
    await page.getByTestId('liked-back').click();
    await openPlaylist(page, 'Night drive');
    await page.getByTestId('search-fab').click();
    await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Search in Night drive');
  });
});

test.describe('a long playlist being edited', () => {
  // YouTube ids are 11 characters: tr(n)'s are only up to tr(9).
  const song = (n: number) => ({ ...tr(n), ytId: `abcdefg${String(n).padStart(4, '0')}`, title: `Track ${n}` });
  const LONG = { id: 'pl40', name: 'Forty', created: 3, updated: 3, tracks: Array.from({ length: 40 }, (_, n) => song(n)) };
  test.beforeEach(async ({ page }) => {
    await seedStorage(page, seeded([LONG]));
    await page.goto('/');
  });

  test('a row held and taken up to just under the top bar scrolls the list up (the edge is under the bar)', async ({ page }) => {
    await openPlaylist(page, 'Forty');
    await page.getByTestId('pl-more').click();
    await page.getByTestId('pl-edit').click();
    const screen = page.getByTestId('screen-playlist');
    await screen.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const end = await screen.evaluate((el) => el.scrollTop);
    expect(end).toBeGreaterThan(500);
    const bar = (await screen.locator('.topbar').boundingBox())!;
    const handle = (await page.getByTestId('pl-edit-row').last().getByTestId('pl-drag').boundingBox())!;
    const x = handle.x + handle.width / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: handle.y + handle.height / 2, id: 1 }] });
    await expect(page.locator('.row.dragging')).toHaveCount(1);
    const target = bar.y + bar.height + 12;
    for (let i = 1; i <= 12; i++)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: handle.y + ((target - handle.y) * i) / 12, id: 1 }] });
    await expect.poll(() => screen.evaluate((el) => el.scrollTop)).toBeLessThan(end - 200);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  });
});

test.describe('Search in Library', () => {
  test.beforeEach(async ({ page }) => {
    await seedStorage(page, seeded([NIGHT, EMPTY]));
  });

  test('the playing song found there opens Now Playing: it neither restarts nor starts its list again', async ({ page }) => {
    await page.goto('/');
    await openPlaylist(page, 'Night drive');
    await page.getByTestId('pl-list').getByTestId('track-play').nth(1).click();
    await expect(page.getByTestId('mini-title')).toHaveText('Song 2');
    const setQueues = async () => (await playerCalls(page, 'setQueue')).length;
    const before = await setQueues();
    await page.getByTestId('tab-library').click();
    await page.getByTestId('tab-library').click();
    await page.getByTestId('search-fab').click();
    await page.getByTestId('search-input').fill('Song 2');
    await page.waitForTimeout(550);
    await page.getByTestId('here-results').getByTestId('track-title').getByText('Song 2', { exact: true }).click();
    await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
    expect(await setQueues()).toBe(before);
  });

  test('finds the songs in your playlists too', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('tab-library').click();
    await page.getByTestId('search-fab').click();
    await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Search in Library');
    await page.getByTestId('search-input').fill('Song 2');
    await expect(page.getByTestId('here-results').getByTestId('track-title').getByText('Song 2', { exact: true })).toHaveCount(1);
  });
});

test.describe('a song found with Search in Library', () => {
  test('plays the first list that holds it, from that song: Liked, else a playlist', async ({ page }) => {
    await seedStorage(page, { ...seeded([NIGHT, EMPTY]), 'CapacitorStorage.liked': [tr(2), tr(1)] });
    await page.goto('/');
    await page.getByTestId('tab-library').click();
    await page.getByTestId('search-fab').click();
    // Song 1 is liked (and in Night drive): Liked plays, from it.
    await page.getByTestId('search-input').fill('Song 1');
    await page.getByTestId('here-results').getByTestId('track-title').getByText('Song 1', { exact: true }).click();
    await openNowPlaying(page);
    await expect(page.getByTestId('np-title')).toHaveText('Song 1');
    await expect(page.getByTestId('np-from')).toHaveText('Playing from Liked');
    await expect(nextRows(page, 'list').locator('.row-title')).toHaveText([]);
    await page.keyboard.press('Escape');
    // Song 3 is only in Night drive: the playlist plays, from it. (A click first: it waits until Search takes input again.)
    await page.getByTestId('search-input').click();
    await page.getByTestId('search-input').fill('Song 3');
    await page.getByTestId('here-results').getByTestId('track-title').getByText('Song 3', { exact: true }).click();
    await openNowPlaying(page);
    await expect(page.getByTestId('np-title')).toHaveText('Song 3');
    await expect(page.getByTestId('np-from')).toHaveText('Playing from Night drive');
  });

  test('with nothing typed too: a tapped song plays the list it comes from', async ({ page }) => {
    await seedStorage(page, { ...seeded([NIGHT, EMPTY]), 'CapacitorStorage.liked': [tr(2), tr(1)] });
    await page.goto('/');
    await page.getByTestId('tab-library').click();
    await page.getByTestId('search-fab').click();
    await page.getByTestId('here-list').getByTestId('track-title').getByText('Song 3', { exact: true }).click();
    await openNowPlaying(page);
    await expect(page.getByTestId('np-title')).toHaveText('Song 3');
    await expect(page.getByTestId('np-from')).toHaveText('Playing from Night drive');
  });
});

test.describe('adding songs', () => {
  test('with no playlists, ≡+ opens New playlist with the song; you stay in Now Playing, and "Created" offers [Open], which opens it on the Library tab', async ({
    page,
  }) => {
    await start(page);
    const title = (await page.getByTestId('track-title').first().textContent())!.trim();
    await page.getByTestId('track-play').first().click();
    await openNowPlaying(page);
    await page.getByTestId('np-add-playlist').click();
    const sheet = page.getByTestId('name-sheet');
    await expect(sheet).toContainText('New playlist');
    await expect(sheet).toContainText(`With ${title}`);
    await page.getByTestId('name-input').fill('Road trip');
    await page.getByTestId('name-ok').click();
    const toast = page.getByTestId('toast').last();
    await expect(toast).toContainText('Created Road trip');
    await expect(toast.getByRole('button')).toHaveText(['[Open]']);
    await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
    await toast.getByRole('button', { name: 'Open' }).click();
    await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
    await expect(page.getByTestId('tab-library')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('pl-title')).toHaveText('Road trip');
    await expect(titles(page)).toHaveText([title]);
    // Edit tracks, then ←: back where you were, and Library is back at its list, the editing over.
    await page.getByTestId('pl-more').click();
    await page.getByTestId('pl-edit').click();
    await expect(page.getByTestId('pl-edit-row')).toHaveCount(1);
    await page.getByTestId('playlist-back').click();
    await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');
    await page.getByTestId('tab-library').click();
    await expect(page.getByTestId('screen-library')).toBeVisible();
    await expect(page.getByTestId('screen-playlist')).toHaveCount(0);
    await page.getByTestId('lib-playlist').filter({ hasText: 'Road trip' }).click();
    await expect(page.getByTestId('pl-title')).toHaveText('Road trip');
    await expect(page.getByTestId('pl-edit-row')).toHaveCount(0);
  });

  test('[Open] from a page on the Library tab opens the playlist over it, and Back returns there', async ({ page }) => {
    await seedStorage(page, { ...seeded([]), 'CapacitorStorage.liked': [tr(1), tr(2)] });
    await page.goto('/');
    await openLibrary(page, 'liked');
    await page.getByTestId('screen-liked').getByTestId('track-more').first().click();
    await page.getByTestId('menu-add-playlist').click();
    await page.getByTestId('name-input').fill('From Liked');
    await page.getByTestId('name-ok').click();
    await page.getByTestId('toast').last().getByRole('button', { name: 'Open' }).click();
    await expect(page.getByTestId('pl-title')).toHaveText('From Liked');
    await page.getByTestId('playlist-back').click();
    await expect(page.getByTestId('screen-liked')).toBeVisible();
    await page.getByTestId('liked-back').click();
    await expect(page.getByTestId('screen-library')).toBeVisible();
  });

  test('⋯ → Add to playlist → New playlist leaves you where you were, with "Created" and [Open]', async ({ page }) => {
    await seedStorage(page, seeded([NIGHT]));
    await start(page);
    const title = (await page.getByTestId('track-title').first().textContent())!.trim();
    await page.getByTestId('track-more').first().click();
    await page.getByTestId('menu-add-playlist').click();
    await page.getByTestId('add-to-playlist').getByTestId('pl-pick-new').click();
    await page.getByTestId('name-input').fill('Fresh');
    await page.getByTestId('name-ok').click();
    const toast = page.getByTestId('toast').last();
    await expect(toast).toContainText('Created Fresh');
    await expect(page.getByTestId('screen-home')).toBeVisible();
    await toast.getByRole('button', { name: 'Open' }).click();
    await expect(page.getByTestId('pl-title')).toHaveText('Fresh');
    await expect(titles(page)).toHaveText([title]);
  });

  test('a song’s ⋯ has Add to playlist: the sheet adds it, and then reads "Already in it" for that playlist', async ({ page }) => {
    await seedStorage(page, seeded([NIGHT, EMPTY]));
    await start(page);
    const title = (await page.getByTestId('track-title').first().textContent())!.trim();
    await page.getByTestId('track-more').first().click();
    await page.getByTestId('menu-add-playlist').click();
    const sheet = page.getByTestId('add-to-playlist');
    await expect(sheet).toContainText(`${title} ·`);
    await expect(sheet.getByTestId('pl-pick-new')).toBeVisible();
    await sheet.getByTestId('pl-pick').filter({ hasText: 'Road trip' }).click();
    await expect(page.getByTestId('toast').last()).toHaveText('Added to Road trip');
    await expect(page.getByTestId('toast').last().getByRole('button')).toHaveCount(0);
    await page.getByTestId('track-more').first().click();
    await page.getByTestId('menu-add-playlist').click();
    // The one just added to comes first, and has it.
    const first = sheet.getByTestId('pl-pick').first();
    await expect(first).toContainText('Road trip');
    await expect(first).toContainText('Already in it');
    await expect(first).toBeDisabled();
    await expect(sheet.getByTestId('pl-pick').nth(1)).toBeEnabled();
  });

  test('a name typed the moment the name sheet opens stays: the sheet starts empty before it shows', async ({ page }) => {
    await seedStorage(page, seeded([]));
    await start(page);
    await page.getByTestId('track-play').nth(2).click();
    await openNowPlaying(page);
    // Type as soon as the field is in the page, before the browser paints it (a quick typist, a busy phone).
    await page.evaluate(() => {
      new MutationObserver((_, mo) => {
        const input = document.querySelector<HTMLInputElement>('[data-testid="name-input"]');
        if (!input) return;
        mo.disconnect();
        input.value = 'Typed fast';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.getByTestId('upnext-save').click();
    await page.waitForTimeout(300);
    await expect(page.getByTestId('name-input')).toHaveValue('Typed fast');
    await expect(page.getByTestId('name-ok')).toBeEnabled();
  });

  test('Save as playlist saves Up next, the playing song first, with shuffle and repeat on', async ({ page }) => {
    await seedStorage(page, seeded([]));
    await start(page);
    // A list: Repeat all keeps its songs (a radio's suggestions would go, R2).
    await openGenres(page);
    await page.getByTestId('genre-tile').nth(5).click();
    await page.locator('[data-testid="genre-play-all"]:visible').click();
    await openNowPlaying(page);
    await page.getByTestId('np-shuffle').click();
    await page.getByTestId('np-repeat').click();
    await expect(page.getByTestId('upnext-list-label').locator('.upnext-title')).toHaveText(/ · Shuffled · Repeat all$/);
    await expect(page.getByTestId('upnext-save')).toHaveText('[Save as playlist]');
    const q = await queueState(page);
    expect((await page.getByTestId('upnext-save').boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.getByTestId('upnext-save').click();
    await expect(page.getByTestId('name-sheet')).toContainText(/With \d+ tracks/);
    await page.getByTestId('name-input').fill('Saved queue');
    await page.getByTestId('name-ok').click();
    await expect(page.getByTestId('toast').last()).toContainText('Created Saved queue');
    // You stay in Now Playing; [Open] is there to go to it.
    await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
    await expect(page.getByTestId('toast').last().getByRole('button')).toHaveText(['[Open]']);
    const file = await saved(page);
    const ids = (file.playlists[0].tracks as { id: string }[]).map((t) => t.id);
    expect(ids[0]).toBe(q.current!.id);
    expect(ids.length).toBeGreaterThan(1);
  });

  for (const theme of ['dark', 'c64']) {
    test(`at 320 px [Save as playlist] sits at the left above Up next's first heading, which shows whole (${theme})`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 760 });
      await seedStorage(page, { [SETTINGS_KEY]: { theme } });
      await start(page);
      await openGenres(page);
      await page.getByTestId('genre-tile').nth(5).click();
      await page.locator('[data-testid="genre-play-all"]:visible').click();
      await openNowPlaying(page);
      await page.getByTestId('np-shuffle').click();
      await page.getByTestId('np-repeat').click();
      const label = page.getByTestId('upnext-list-label');
      await expect(label).toHaveText(/ · Shuffled · Repeat all$/);
      // Never cut off: it wraps, with no "…".
      expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && getComputedStyle(el).textOverflow !== 'ellipsis')).toBe(true);
      // The button is on its own row above it, at the left with the heading's text, clear of it.
      const [l, b] = [(await label.boundingBox())!, (await page.getByTestId('upnext-save').boundingBox())!];
      expect(b.height).toBeGreaterThanOrEqual(44);
      expect(b.y + b.height).toBeLessThanOrEqual(l.y + 1);
      const gutter = await label.evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));
      expect(Math.abs(b.x + 4 - (l.x + gutter))).toBeLessThanOrEqual(2);
    });
  }

  test('Save queue as playlist saves the whole queue in play order: the songs before the playing one too, and a queued one right after it', async ({
    page,
  }) => {
    // YouTube ids are 11 characters: tr(n)'s are only up to tr(9).
    const song = (n: number) => ({ ...tr(n), ytId: `abcdefg${String(n).padStart(4, '0')}` });
    const big = { id: 'pb', name: 'Big', created: 3, updated: 3, tracks: Array.from({ length: 200 }, (_, n) => song(n)) };
    // Autoplay off: the queue is the playlist alone (A3).
    await seedStorage(page, { ...seeded([big]), [SETTINGS_KEY]: { autoplay: false } });
    await start(page);
    await openPlaylist(page, 'Big');
    await page.locator('[data-testid="track-play"]:visible').nth(2).click();
    await openNowPlaying(page);
    // Song 10, queued from its handle's menu: it plays right after the playing song (QB1, QB2).
    await page.locator('[data-testid="upnext-row"][data-track-id="post10"]').getByTestId('upnext-drag').click();
    await page.getByTestId('menu-add-queue').click();
    await expect(page.getByTestId('upnext-queued-label')).toBeVisible();
    await page.getByTestId('upnext-save').click();
    await expect(page.getByTestId('name-sheet')).toContainText('With 200 tracks');
    await page.getByTestId('name-input').fill('Everything');
    await page.getByTestId('name-ok').click();
    await expect(page.getByTestId('toast').last()).toContainText('Created Everything');
    const made = ((await saved(page)).playlists as { name: string; tracks: { id: string }[] }[]).find((p) => p.name === 'Everything')!;
    // In play order from the top: the two songs above the playing one, it, the queued one, then the rest.
    const ids = big.tracks.map((t) => t.id).filter((id) => id !== 'post10');
    expect(made.tracks.map((t) => t.id)).toEqual([...ids.slice(0, 3), 'post10', ...ids.slice(3)]);
  });

  test('Save as playlist with more songs than a playlist takes says how many went in, and why', async ({ page }) => {
    const likes = Array.from({ length: 1200 }, (_, n) => ({ ...tr(n), ytId: `abcdefg${String(n).padStart(4, '0')}` }));
    await seedStorage(page, { [fileKey('data/cyberjuke/liked.json')]: likes, [SETTINGS_KEY]: { autoplay: false } });
    await start(page);
    await openLibrary(page, 'liked');
    await page.locator('[data-testid="track-play"]:visible').first().click();
    await openNowPlaying(page);
    await page.getByTestId('upnext-save').click();
    await expect(page.getByTestId('name-sheet')).toContainText('With 1200 tracks');
    await page.getByTestId('name-input').fill('Everything');
    await page.getByTestId('name-ok').click();
    await expect(page.getByTestId('toast').last()).toContainText("Created Everything with 1,000 of 1,200 tracks: it's full");
    expect((await saved(page)).playlists[0].tracks).toHaveLength(1000);
  });

  test('Save as playlist keeps a shuffled Up next, 50 songs in: the whole queue in play order', async ({ page }) => {
    // YouTube ids are 11 characters: tr(n)'s are only up to tr(9).
    const song = (n: number) => ({ ...tr(n), ytId: `abcdefg${String(n).padStart(4, '0')}` });
    const big = { id: 'pb', name: 'Big', created: 3, updated: 3, tracks: Array.from({ length: 200 }, (_, n) => song(n)) };
    // Autoplay off: the queue is the playlist alone, no suggestions after it (A1, A3).
    await seedStorage(page, { ...seeded([big]), [SETTINGS_KEY]: { autoplay: false } });
    await start(page);
    await openPlaylist(page, 'Big');
    await page.getByTestId('pl-shuffle').click();
    await openNowPlaying(page);
    // 50 songs on.
    const rows = page.locator('[data-testid="upnext-row"][data-section="list"] .row-main');
    const fiftieth = (await rows.nth(49).locator('.row-title').textContent())!.trim();
    await rows.nth(49).click();
    await expect(page.getByTestId('np-title')).toHaveText(fiftieth);
    const q = await queueState(page);
    expect(q.queue).toHaveLength(200);
    expect(q.queue.indexOf(q.current!.id)).toBe(50);
    await page.getByTestId('upnext-save').click();
    await page.getByTestId('name-input').fill('Shuffled');
    await page.getByTestId('name-ok').click();
    await expect(page.getByTestId('toast').last()).toContainText('Created Shuffled');
    const file = await saved(page);
    const made = (file.playlists as { name: string; tracks: { id: string }[] }[]).find((p) => p.name === 'Shuffled')!;
    // Every song in its shuffled play order, the 50 above the playing one too, past the rows Up next shows.
    expect(made.tracks.map((t) => t.id)).toEqual(q.queue);
  });

  test('≡+ and ♥ are drawn on the same rows: their tops and bottoms line up', async ({ page }) => {
    await start(page);
    await page.getByTestId('track-play').first().click();
    await openNowPlaying(page);
    const box = (id: string) =>
      page
        .getByTestId(id)
        .locator('svg path')
        .first()
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { top: Math.round(r.top), bottom: Math.round(r.bottom) };
        });
    expect(await box('np-add-playlist')).toEqual(await box('np-like'));
  });

  test('≡+ and ♥ sit on the artist’s line, below the title, so a long title has room', async ({ page }) => {
    await start(page);
    await page.getByTestId('track-play').first().click();
    await openNowPlaying(page);
    const box = (id: string) =>
      page
        .getByTestId(id)
        .locator('svg')
        .first()
        .evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    const artist = await page.getByTestId('np-artist').evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    const title = await page.getByTestId('np-title').evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    for (const id of ['np-add-playlist', 'np-like']) {
      // Clear of the title's line (beside it they crowded a long, scrolling title), within the artist's.
      const b = await box(id);
      expect(b.top).toBeGreaterThanOrEqual(title.bottom);
      expect(b.bottom).toBeLessThanOrEqual(artist.bottom);
    }
  });
});

test('two playlists of the same name are two lists: the playing song tapped in the other one starts that one', async ({ page }) => {
  const A = { id: 'pa', name: 'Twins', created: 2, updated: 2, tracks: [tr(1), tr(2)] };
  const B = { id: 'pb', name: 'Twins', created: 1, updated: 1, tracks: [tr(1), tr(3)] };
  await seedStorage(page, seeded([A, B]));
  await page.goto('/');
  const setQueues = async () => (await playerCalls(page, 'setQueue')).length;
  await page.getByTestId('tab-library').click();
  await page.getByTestId('lib-playlist').nth(0).click();
  await pastOpenGuard(page);
  await page.getByTestId('pl-list').getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-title')).toHaveText('Song 1');
  expect(await setQueues()).toBe(1);
  await page.getByTestId('playlist-back').click();
  await page.getByTestId('lib-playlist').nth(1).click();
  await page.waitForTimeout(550);
  await page.getByTestId('pl-list').getByTestId('track-play').first().click();
  await expect.poll(setQueues).toBe(2);
  await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
  const next = await queueState(page).then((q) => q.list.map((t) => t.title));
  expect(next).toEqual(['Song 3']);
});

test("at 320 px, Library's [New playlist] stays on one line beside its heading", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await seedStorage(page, seeded([NIGHT]));
  await page.goto('/');
  await page.getByTestId('tab-library').click();
  const link = page.getByTestId('lib-new-playlist');
  await expect(link).toBeVisible();
  expect(await lineCount(link)).toBe(1);
});

test('the playing song found with Here on its own playlist opens Now Playing, as a tap on the page does, instead of starting it over', async ({ page }) => {
  await seedStorage(page, seeded([{ id: 'pa', name: 'Twins', created: 2, updated: 2, tracks: [tr(1), tr(2)] }]));
  await page.goto('/');
  const setQueues = async () => (await playerCalls(page, 'setQueue')).length;
  await openPlaylist(page, 'Twins');
  await page.getByTestId('pl-list').getByTestId('track-play').first().click();
  await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Pause');
  expect(await setQueues()).toBe(1);
  await openSearch(page);
  await page.getByTestId('search-input').fill('Song 1');
  await page.waitForTimeout(550);
  await page.getByTestId('here-results').getByTestId('track-title').getByText('Song 1', { exact: true }).click();
  await expect(page.getByTestId('now-playing')).toHaveClass(/open/);
  expect(await setQueues()).toBe(1);
});
