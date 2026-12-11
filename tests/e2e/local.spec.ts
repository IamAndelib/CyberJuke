import { expect, musicFolder, test, type FakeLocalFolder } from '../fixtures';
import {
  androidBack,
  hold,
  nextFrame,
  openLibrary,
  openNowPlaying,
  openSearch,
  openSettings,
  queueState,
  saved,
  seedStorage,
  setOffline,
  pastOpenGuard,
} from '../helpers';

/**
 * Local music (Settings → Local music, Library → Local) on the fake JukeLocal: the folder
 * picker is a list of picks, a look through a folder takes `scanMs`, and the songs play as
 * silent MP3s from the page's own origin.
 */

const MUSIC = musicFolder();
const ALBUMS: FakeLocalFolder = {
  id: 'tree:albums',
  name: 'SD card › Albums',
  songs: [
    { hex: '00000000000000a1', title: 'Card one', artist: 'Ana Tape', album: 'Cellar' },
    { hex: '00000000000000a2', title: 'Card two', artist: 'Ana Tape', album: 'Cellar' },
  ],
};
/** Local's titles in the default order: by title, the untagged song last. */
const BY_TITLE = ['Music song A', 'Music song D', 'Music song G', 'Music song J', 'Music song M', 'voice memo 6'];

const localOn = (page: Parameters<typeof seedStorage>[0], more: Record<string, unknown> = {}) =>
  seedStorage(page, { 'CapacitorStorage.settings': { localMusic: true, version: 3 }, ...more });
const titles = (page: Parameters<typeof seedStorage>[0]) => page.getByTestId('local-list').getByTestId('track-title');
const fake = (page: Parameters<typeof seedStorage>[0]) => page.evaluate(() => window.__localFake);

test.describe('turning it on', () => {
  test.use({ localOptions: { picks: [MUSIC], scanMs: 400 } });

  test('opens the picker; the folder is looked through, its songs show under Library → Local, and the sort is remembered', async ({ page }) => {
    await page.goto('/');
    await openSettings(page);
    const card = page.getByTestId('local-card');
    await expect(card.getByTestId('local-folder')).toHaveCount(0);
    await card.getByTestId('local-toggle').click();
    await expect(card.getByTestId('local-toggle')).toHaveAttribute('aria-checked', 'true');
    const state = card.getByTestId('local-folder').getByTestId('local-folder-state');
    await expect(state).toHaveText(/^Looking… \d+ tracks? so far$/);
    await expect(state).toHaveText('6 tracks');
    await expect(card.getByTestId('local-folder')).toContainText('Music');

    await page.getByTestId('tab-library').click();
    await expect(page.getByTestId('lib-local')).toContainText('6 tracks');
    await expect(page.getByTestId('lib-local')).not.toContainText('·');
    await openLibrary(page, 'local');
    await expect(titles(page)).toHaveText(BY_TITLE);
    await expect(page.getByTestId('screen-local').locator('.list-foot.end')).toHaveText('— end of tape —');
    // In Local itself no "On this phone" tag; the album is on the meta line.
    await expect(page.getByTestId('local-list').getByTestId('local-tag')).toHaveCount(0);
    await expect(page.getByTestId('local-list').getByTestId('track-row').first()).toContainText('Attic');
    // Tracks | Albums | Artists is the filter rail Search's Global kinds use: one switch for which kind to list.
    const views = page.getByTestId('local-view');
    await expect(views).toHaveClass(/\brail rail-filter\b/);
    await expect(views).toHaveAttribute('role', 'radiogroup');
    await expect(page.locator('.segmented')).toHaveCount(0);
    // Albums: a grid of covers, A–Z; an album plays in track order; its artist opens the artist.
    await page.getByTestId('local-view-albums').click();
    await expect(page.getByTestId('local-albums').getByTestId('local-album')).toHaveText([
      'AtticAna Tape · 2001',
      'BasementZed Loop · 2009',
      'Unknown album1 track',
    ]);
    // Read aloud whole: an album's artist, and none for the Unknown album.
    await expect(page.getByTestId('local-album').first()).toHaveAttribute('aria-label', 'Open album Attic by Ana Tape');
    await expect(page.getByTestId('local-album').last()).toHaveAttribute('aria-label', 'Open album Unknown album');
    await page.getByTestId('local-album').first().click();
    await expect(page.getByTestId('screen-local-album')).toBeVisible();
    // A tap right where the card was, this soon, is a double tap's second half (nav.ts OPEN_GUARD_MS).
    await pastOpenGuard(page);
    const albumTitles = page.getByTestId('local-album-list').getByTestId('track-title');
    await expect(albumTitles).toHaveText(['Music song M', 'Music song G', 'Music song A']);
    // The album's own page doesn't repeat its name on every row.
    await expect(page.getByTestId('local-album-list').locator('.row-meta')).toHaveText(['', '', '']);
    await page.getByTestId('album-play').click();
    await expect(page.getByTestId('mini-title')).toHaveText('Music song M');
    await page.getByTestId('album-artist').click();
    await expect(page.getByTestId('screen-local-artist')).toContainText('Ana Tape');
    await expect(page.getByTestId('local-artist-albums').getByTestId('local-album-title')).toHaveText(['Attic']);
    await expect(page.getByTestId('local-artist-songs').getByTestId('track-title')).toHaveText(['Music song M', 'Music song G', 'Music song A']);
    await page.getByTestId('local-artist-back').click();
    await page.getByTestId('local-album-back').click();
    // Artists: A–Z with what they have, Unknown artist last; the choice is remembered.
    await page.getByTestId('local-view-artists').click();
    await expect(page.getByTestId('local-artist')).toHaveText([/^Ana Tape1 album · 3 tracks$/, /^Zed Loop1 album · 2 tracks$/, /^Unknown artist1 track$/]);
    await page.reload();
    await openLibrary(page, 'local');
    await expect(page.getByTestId('local-view-artists')).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('local-artist').nth(1).click();
    await expect(page.getByTestId('screen-local-artist')).toContainText('Zed Loop');
    await expect(page.getByTestId('local-artist-songs').getByTestId('track-title')).toHaveText(['Music song J', 'Music song D']);
  });
});

test.describe('never turned on', () => {
  test.use({ localOptions: { picks: [MUSIC] } });

  test('Library shows Local anyway; its [Add folder] turns local music on and its songs show', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('tab-library').click();
    await expect(page.getByTestId('lib-local')).toContainText('0 tracks');
    await openLibrary(page, 'local');
    await expect(page.getByTestId('local-empty')).toContainText('No folders yet');
    await page.getByTestId('local-add').click();
    await expect(titles(page)).toHaveText(BY_TITLE);
    await openSettings(page);
    await expect(page.getByTestId('local-toggle')).toHaveAttribute('aria-checked', 'true');
  });
});

test.describe('with no folder yet', () => {
  test.use({ localOptions: { picks: ['cancel', MUSIC] } });

  test('backing out of the picker leaves it on with no folder; Local says so, and its [Add folder] opens the picker again', async ({ page }) => {
    await page.goto('/');
    await openSettings(page);
    await page.getByTestId('local-toggle').click();
    await expect(page.getByTestId('local-toggle')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('local-folder')).toHaveCount(0);
    await openLibrary(page, 'local');
    await expect(page.getByTestId('local-empty')).toContainText('No folders yet');
    await page.getByTestId('local-add').click();
    await expect(titles(page)).toHaveText(BY_TITLE);
  });
});

test.describe('folders', () => {
  test.use({ localOptions: { folders: [MUSIC], picks: [{ inside: 'Music' }] } });

  test('Local’s + opens the picker too', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await page.getByTestId('local-add-top').click();
    await expect(page.getByTestId('toast').last()).toHaveText('Already in Music');
  });

  test('a folder inside a chosen one isn’t added; ✕ hides one at once with Undo, and its access goes only once the toast does', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openSettings(page);
    const card = page.getByTestId('local-card');
    await expect(card.getByTestId('local-folder-state')).toHaveText('6 tracks');
    await card.getByTestId('local-add-folder').click();
    await expect(page.getByTestId('toast').last()).toHaveText('Already in Music');
    await expect(card.getByTestId('local-folder')).toHaveCount(1);

    await card.getByTestId('local-remove').click();
    await expect(card.getByTestId('local-folder')).toHaveCount(0);
    await expect(page.getByTestId('toast').last()).toContainText('Removed Music');
    await page.getByTestId('toast').last().getByRole('button', { name: 'Undo' }).click();
    await expect(card.getByTestId('local-folder')).toHaveCount(1);
    expect((await fake(page)).removed).toEqual([]);

    await card.getByTestId('local-remove').click();
    await expect(page.getByTestId('toast')).toHaveCount(0, { timeout: 8000 });
    expect((await fake(page)).removed).toEqual([MUSIC.id]);
    await page.getByTestId('tab-library').click();
    await expect(page.getByTestId('lib-local')).toContainText('0 tracks');
  });

  test('"Playing from" a local album is text once its folder is gone, as a deleted playlist\u2019s is', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await page.getByTestId('local-view-albums').click();
    await page.getByTestId('local-album').first().click();
    await pastOpenGuard(page);
    await page.getByTestId('album-play').click();
    await expect(page.getByTestId('mini-title')).toHaveText('Music song M');
    await openNowPlaying(page);
    await expect(page.getByTestId('np-from-open')).toHaveAccessibleName('Playing from Attic: open it');
    await page.getByTestId('np-close').click();
    await openSettings(page);
    await page.getByTestId('local-card').getByTestId('local-remove').click();
    await expect(page.getByTestId('toast')).toHaveCount(0, { timeout: 8000 });
    await openNowPlaying(page);
    await expect(page.getByTestId('np-from')).toHaveText('Playing from Attic');
    await expect(page.getByTestId('np-from-open')).toHaveCount(0);
  });
});

test.describe('a folder with no music', () => {
  test.use({ localOptions: { folders: [musicFolder(0)] } });

  test('[Local music settings] opens Settings, and its Back, or Android back, comes back to Local', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await expect(page.getByTestId('local-none')).toBeVisible();
    // Its main next step a primary button, as every empty state's; Settings a [link] under it.
    await expect(page.getByTestId('local-none-add')).toHaveText('Add folder');
    await expect(page.getByTestId('local-none-add')).toHaveClass(/\bbtn primary\b/);
    await expect(page.getByTestId('local-none-folders')).toHaveClass(/\blink-btn\b/);
    await page.getByTestId('local-none-folders').click();
    await expect(page.getByTestId('screen-settings')).toBeVisible();
    await page.getByTestId('settings-back').click();
    await expect(page.getByTestId('screen-local')).toBeVisible();
    await expect(page.getByTestId('tab-library')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('local-none-folders')).toBeFocused();
    await pastOpenGuard(page);
    await page.getByTestId('local-none-folders').click();
    await expect(page.getByTestId('screen-settings')).toBeVisible();
    await androidBack(page);
    await expect(page.getByTestId('screen-local')).toBeVisible();
    await expect(page.getByTestId('local-none-folders')).toBeFocused();
  });
});

test.describe('a folder out of reach', () => {
  test.use({ localOptions: { folders: [MUSIC, { ...ALBUMS, gone: true }], picks: [ALBUMS] } });

  test('its songs are hidden and both screens say so; choosing it again brings them back', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await expect(page.getByTestId('local-gone')).toContainText("Can't reach “SD card › Albums”: 2 tracks hidden.");
    await expect(titles(page)).toHaveText(BY_TITLE);
    await openSettings(page);
    await expect(page.getByTestId('local-folder').nth(1)).toContainText("Can't reach this folder");
    expect((await page.getByTestId('local-again').first().boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.getByTestId('tab-library').click();
    await page.getByTestId('local-gone-again').click();
    await expect(page.getByTestId('local-gone')).toHaveCount(0);
    await expect(titles(page)).toHaveText(['Card one', 'Card two', ...BY_TITLE]);
  });
});

test.describe('order', () => {
  // Zoo's 4 songs make it the biggest album, and Zed Loop the artist with the most songs.
  const ZOO: FakeLocalFolder = {
    id: 'tree:zoo',
    name: 'Zoo',
    songs: [1, 2, 3, 4].map((n) => ({ hex: `00000000000000c${n}`, title: `Zoo ${n}`, artist: 'Zed Loop', album: 'Zoo', track: n })),
  };
  test.use({ localOptions: { folders: [MUSIC, ZOO] } });
  const heads = (page: Parameters<typeof seedStorage>[0], id: string) => page.getByTestId(id).getByTestId('az-head');

  test('songs are A–Z under letters; Newest puts the latest files first, plays in that order, and stays after a restart', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await expect(page.getByTestId('local-count')).toHaveText('10 tracks');
    await expect(heads(page, 'local-list')).toHaveText(['M', 'V', 'Z']);
    await page.getByTestId('local-order-newest').click();
    await expect(heads(page, 'local-list')).toHaveCount(0);
    await expect(titles(page)).toHaveText([
      'Zoo 4',
      'Zoo 3',
      'Zoo 2',
      'Zoo 1',
      'voice memo 6',
      'Music song M',
      'Music song J',
      'Music song G',
      'Music song D',
      'Music song A',
    ]);
    await page.getByTestId('local-play').click();
    await expect(page.getByTestId('mini-title')).toHaveText('Zoo 4');
    await page.reload();
    await openLibrary(page, 'local');
    await expect(titles(page).first()).toHaveText('Zoo 4');
  });

  test('albums and artists: Most songs puts the biggest first and A–Z puts them under letters, Unknown last either way', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await expect(page.getByTestId('local-view-songs')).toHaveText('Tracks');
    await page.getByTestId('local-view-albums').click();
    await expect(page.getByTestId('local-count')).toHaveText('4 albums');
    await expect(page.getByTestId('local-order-songs')).toHaveText('Most tracks');
    const albums = page.getByTestId('local-album-title');
    await expect(albums).toHaveText(['Attic', 'Basement', 'Zoo', 'Unknown album']);
    await expect(heads(page, 'local-albums')).toHaveText(['A', 'B', 'Z', '?']);
    await page.getByTestId('local-order-songs').click();
    await expect(albums).toHaveText(['Zoo', 'Attic', 'Basement', 'Unknown album']);
    await page.getByTestId('local-view-artists').click();
    const artists = page.getByTestId('local-artist-name');
    await expect(artists).toHaveText(['Ana Tape', 'Zed Loop', 'Unknown artist']);
    await page.getByTestId('local-order-songs').click();
    await expect(artists).toHaveText(['Zed Loop', 'Ana Tape', 'Unknown artist']);
  });
});

test.describe("an artist's albums", () => {
  // Pro Lific has 12 albums (2001 to 2012), one song each: more than the row's 10, as on Global.
  const PRO: FakeLocalFolder = {
    id: 'tree:pro',
    name: 'Pro',
    songs: Array.from({ length: 12 }, (_, i) => ({
      hex: `00000000000000d${i.toString(16)}`,
      title: `Pro song ${i + 1}`,
      artist: 'Pro Lific',
      album: `Record ${i + 1}`,
      year: 2001 + i,
    })),
  };
  test.use({ localOptions: { folders: [MUSIC, PRO] } });
  const newestFirst = Array.from({ length: 12 }, (_, i) => `Record ${12 - i}`);

  test('the row shows the 10 newest; Show all opens every album as a grid, newest first, and a cover opens its album', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await page.getByTestId('local-view-artists').click();
    await page.getByTestId('local-artist').filter({ hasText: 'Pro Lific' }).click();
    const row = page.getByTestId('local-artist-albums');
    await expect(row.getByTestId('local-album-title')).toHaveText(newestFirst.slice(0, 10));
    await row.getByTestId('local-show-all').click();
    const grid = page.getByTestId('screen-local-albums');
    await expect(grid).toContainText('Pro Lific · 12 albums');
    await expect(grid.getByTestId('local-album-title')).toHaveText(newestFirst);
    await grid.getByTestId('local-album').last().click();
    await expect(page.getByTestId('screen-local-album')).toContainText('Record 1');
    await page.getByTestId('local-album-back').click();
    await page.getByTestId('local-albums-back').click();
    await expect(page.getByTestId('screen-local-artist')).toContainText('Pro Lific');
  });

  test('an artist with 10 albums or fewer has no Show all', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await page.getByTestId('local-view-artists').click();
    await page.getByTestId('local-artist').filter({ hasText: 'Ana Tape' }).click();
    await expect(page.getByTestId('local-artist-albums').getByTestId('local-album-title')).toHaveText(['Attic']);
    await expect(page.getByTestId('local-show-all')).toHaveCount(0);
  });
});

test.describe('the A–Z scroller', () => {
  const MANY: FakeLocalFolder = {
    id: 'tree:many',
    name: 'Many',
    songs: Array.from({ length: 90 }, (_, i) => ({
      hex: (0x200 + i).toString(16).padStart(16, '0'),
      title: `${String.fromCharCode(65 + (i % 26))} track ${i}`,
      artist: 'Ana Tape',
    })),
  };
  test.use({ localOptions: { folders: [MANY] } });

  test('a drag of the thumb shows a small letter beside it, clear of the songs, not the big one in the middle', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    const screen = page.getByTestId('screen-local');
    await expect(screen.getByTestId('track-row')).toHaveCount(90);
    await page.mouse.move(200, 400);
    await page.mouse.wheel(0, 600);
    await expect(screen.getByTestId('scrollbar')).toHaveClass(/draggable/);
    const tb = (await screen.getByTestId('scroll-thumb').boundingBox())!;
    await page.mouse.move(tb.x + tb.width / 2, tb.y + 10);
    await page.mouse.down();
    await page.mouse.move(tb.x + tb.width / 2, tb.y + 200, { steps: 6 });
    const popup = screen.getByTestId('az-popup');
    await expect(popup).toHaveClass(/\bon\b/);
    await nextFrame(page);
    const pb = (await popup.locator('.az-pop-letter').boundingBox())!;
    const th = (await screen.getByTestId('scroll-thumb').boundingBox())!;
    expect(pb.width).toBeLessThan(60);
    expect(pb.x + pb.width).toBeLessThanOrEqual(th.x);
    expect(Math.abs(pb.y + pb.height / 2 - (th.y + th.height / 2))).toBeLessThanOrEqual(4);
    // It names the songs it sits next to: the section whose heading is the last above it.
    const level = pb.y + pb.height / 2;
    const beside = await screen.locator('.az-section').evaluateAll(
      (els, y) =>
        els
          .filter((e) => e.getBoundingClientRect().top <= y)
          .at(-1)
          ?.getAttribute('data-letter') ?? '',
      level,
    );
    const top = await screen.locator('.az-section').evaluateAll(
      (els) =>
        els
          .filter((e) => e.getBoundingClientRect().top <= 140)
          .at(-1)
          ?.getAttribute('data-letter') ?? '',
    );
    expect(beside).not.toBe(top);
    await expect(popup).toHaveText(beside);
    await page.mouse.up();
  });
});

test.describe('an artist found nowhere', () => {
  // A file downloaded from a video often names the uploader, who has no page anywhere.
  const UPLOADER = 'Montag Studios GmbH';
  test.use({
    localOptions: { folders: [{ id: 'tree:music', name: 'Music', songs: [{ hex: '00000000000000b1', title: 'Blue Monday', artist: UPLOADER }] }] },
    musicOptions: { unknownArtists: [UPLOADER] },
  });

  test('their page says 404, not empty sections: nothing on the Jukebox, no match on Global', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await page.getByTestId('local-play').click();
    await openNowPlaying(page);
    await page.getByTestId('np-artist').click();
    const nf = page.getByTestId('artist-404');
    await expect(nf).toContainText(`> locate "${UPLOADER}"`);
    await expect(nf).toContainText('ERR 404: ARTIST NOT FOUND');
    await expect(page.getByTestId('artist-jukebox')).toHaveCount(0);
    // Nobody to star; TalkBack reads one plain sentence, not the printout.
    await expect(page.getByTestId('artist-page-fav')).toHaveCount(0);
    await expect(nf.locator('.nf-term')).toHaveAttribute('aria-hidden', 'true');
    await expect(nf.locator('.sr-only')).toHaveText(`No artist named “${UPLOADER}” on the Jukebox or on Global.`);
  });
});

test.describe('playing', () => {
  test.use({ localOptions: { folders: [MUSIC] } });

  test('Local plays its list; Now Playing reads "On this phone · Music", the menu has only what applies, and the artist opens their artist page', async ({
    page,
  }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await page.getByTestId('local-play').click();
    await expect(page.getByTestId('mini-title')).toHaveText('Music song A');
    await openNowPlaying(page);
    await expect(page.getByTestId('np-local')).toHaveText('On this phone · Music');
    await expect(page.getByTestId('now-playing')).toContainText('Playing from Local');
    await page.getByTestId('np-more').click();
    const menu = page.getByTestId('track-menu');
    await expect(menu.getByTestId('menu-add-queue')).toHaveCount(0);
    await expect(menu.getByTestId('menu-like')).toBeVisible();
    for (const id of ['menu-share', 'menu-more-by', 'menu-open-post', 'menu-open-youtube']) await expect(menu.getByTestId(id)).toHaveCount(0);
    await menu.getByRole('button', { name: /cancel/i }).click();
    // The tag's artist, as any other song's: their artist page (the Jukebox's, then Global's).
    await page.getByTestId('np-artist').click();
    await expect(page.getByTestId('screen-artist')).toBeVisible();
    await expect(page.getByTestId('screen-artist')).toContainText('Ana Tape');
  });

  test("a local album's and artist's \u22ef, and holding their cover or row, add them to the queue or a playlist", async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await page.getByTestId('local-play').click();
    await expect(page.getByTestId('mini-player')).toBeVisible();
    const queued = () => queueState(page).then((q) => q.queued.map((t) => t.title));
    const menu = page.getByTestId('list-menu');
    // Held on a cover in Albums: the album's menu, its songs in track order.
    await page.getByTestId('local-view-albums').click();
    await hold(page.getByTestId('local-album').first(), menu);
    await expect(menu).toHaveAttribute('aria-label', 'Album options');
    await expect(menu).toContainText('Attic');
    await menu.getByTestId('list-add-queue').click();
    await expect.poll(queued).toEqual(['Music song M', 'Music song G', 'Music song A']);
    // The album's own page: its \u22ef, Add to playlist there.
    await page.getByTestId('local-album').first().click();
    await page.getByTestId('local-album-more').click();
    await expect(menu.getByTestId('list-add-playlist')).toBeVisible();
    await androidBack(page);
    await expect(menu).toBeHidden();
    // An artist: their page's \u22ef and their row in Artists, all their songs.
    await page.getByTestId('album-artist').click();
    await page.getByTestId('local-artist-more').click();
    await expect(menu).toHaveAttribute('aria-label', 'Artist options');
    await expect(menu).toContainText('Ana Tape');
    // Their songs, the same three, album by album: queued again, they move (as any song queued twice).
    await menu.getByTestId('list-add-queue').click();
    await expect(page.getByTestId('toast')).toHaveText('Added 3 tracks to queue');
    await expect.poll(queued).toEqual(['Music song M', 'Music song G', 'Music song A']);
    await page.getByTestId('local-artist-back').click();
    await page.getByTestId('local-album-back').click();
    await page.getByTestId('local-view-artists').click();
    await hold(page.getByTestId('local-artist').first(), menu);
    await expect(menu).toContainText('Ana Tape');
  });

  test("a playing song's \u22ef goes to its album and its artist, here on this phone", async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await page.getByTestId('local-play').click();
    await expect(page.getByTestId('mini-title')).toHaveText('Music song A');
    await openNowPlaying(page);
    await page.getByTestId('np-more').click();
    await page.getByTestId('track-menu').getByTestId('menu-go-album').click();
    await expect(page.getByTestId('now-playing')).toBeHidden();
    await expect(page.getByTestId('screen-local-album')).toContainText('Attic');
    await openNowPlaying(page);
    await page.getByTestId('np-more').click();
    await page.getByTestId('track-menu').getByTestId('menu-go-artist').click();
    await expect(page.getByTestId('screen-local-artist')).toContainText('Ana Tape');
    // A song without an album tag has its artist only.
    await page.getByTestId('local-artist-back').click();
    await page.getByTestId('local-album-back').click();
    await page.getByTestId('local-list').getByTestId('track-title').filter({ hasText: 'voice memo 6' }).click();
    await expect(page.getByTestId('mini-title')).toHaveText('voice memo 6');
    await openNowPlaying(page);
    await page.getByTestId('np-more').click();
    await expect(page.getByTestId('track-menu').getByTestId('menu-go-album')).toHaveCount(0);
    await expect(page.getByTestId('track-menu').getByTestId('menu-go-artist')).toBeVisible();
    // A song of the phone's own has no radio (a local list ends like an album).
    await expect(page.getByTestId('track-menu').getByTestId('menu-start-radio')).toHaveCount(0);
  });

  test('Now Playing\u2019s "On this phone" opens Library \u2192 Local, from any tab, without changing what plays', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await page.getByTestId('local-play').click();
    await expect(page.getByTestId('mini-title')).toHaveText('Music song A');
    await page.getByTestId('tab-home').click();
    await openNowPlaying(page);
    const box = page.getByRole('button', { name: 'On this phone · Music: open Local in Library' });
    await expect(box).toHaveAttribute('data-testid', 'np-local');
    await box.click();
    await expect(page.getByTestId('now-playing')).not.toHaveClass(/open/);
    await expect(page.getByTestId('screen-local')).toBeVisible();
    await expect(page.getByTestId('tab-library')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('mini-title')).toHaveText('Music song A');
    // One Back: where you were (Home), not Library's list in between.
    await androidBack(page);
    await expect(page.getByTestId('tab-home')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('screen-home')).toBeVisible();
    // Local closed with that Back: Library is at its list.
    await page.getByTestId('tab-library').click();
    await expect(page.getByTestId('screen-library')).toBeVisible();
    await expect(page.getByTestId('screen-local')).toHaveCount(0);
  });

  test('songs with no album tag are the Unknown album, last; an Unknown artist isn\u2019t a link', async ({ page }) => {
    await seedStorage(page, { 'CapacitorStorage.settings': { localMusic: true, localView: 'albums', version: 3 } });
    await page.goto('/');
    await openLibrary(page, 'local');
    await page.getByTestId('local-album').last().click();
    await expect(page.getByTestId('screen-local-album')).toContainText('Tracks with no album tag');
    await expect(page.getByTestId('album-artist')).toHaveCount(0);
    await pastOpenGuard(page);
    await page.getByTestId('album-play').click();
    await expect(page.getByTestId('mini-title')).toHaveText('voice memo 6');
    await openNowPlaying(page);
    await expect(page.getByTestId('np-artist')).toHaveCount(0);
  });

  test('a liked local song is tagged "On this phone" in Liked and plays offline; Here searches Local', async ({ page, backend }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await openSearch(page);
    await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Search in Local');
    await page.getByTestId('search-input').fill('memo');
    await expect(page.getByTestId('search').getByTestId('track-title')).toHaveText(['voice memo 6']);
    await page.keyboard.press('Escape');
    await page.getByTestId('local-list').getByTestId('track-more').first().click();
    await page.getByTestId('menu-like').click();
    await openLibrary(page, 'liked');
    const row = page.getByTestId('liked-list').getByTestId('track-row');
    await expect(row.getByTestId('track-title')).toHaveText(['Music song A']);
    await expect(row.getByTestId('local-tag')).toHaveText('On this phone');
    await setOffline(page, backend, true);
    await expect(row).not.toHaveClass(/\boff\b/);
    await row.getByTestId('track-play').click();
    await expect(page.getByTestId('mini-title')).toHaveText('Music song A');
  });

  test('offline, the line and a refused tap name what still plays, local songs or both, and lead to Library', async ({ page, backend }) => {
    const liked = {
      id: 'l1',
      ytId: 'abcdefghij1',
      title: 'Track l1',
      artist: 'A',
      genre: '',
      by: '',
      postTitle: '',
      postUrl: '',
      createdAt: '2026-01-01T00:00:00Z',
      nsfw: false,
      artworkUrl: '',
    };
    await localOn(page, { 'CapacitorStorage.liked': [liked] });
    await page.goto('/');
    await expect(page.getByTestId('track-row').first()).toBeVisible();
    await setOffline(page, backend, true);
    const line = page.getByTestId('offline-banner-library');
    await expect(line).toHaveText('[ offline ] no carrier · your local tracks still play');
    await page.getByTestId('screen-home').locator('.row.off').first().getByTestId('track-play').click({ force: true });
    await expect(page.getByTestId('toast').last()).toContainText('No carrier. Your local tracks still play.');
    await page.getByTestId('toast-action').click();
    await expect(page.getByTestId('screen-library')).toBeVisible();
    await expect(page.getByTestId('lib-local')).toBeVisible();
    // A Jukebox liked song saved on the phone too: both.
    await saved(page, [liked.ytId]);
    await expect(line).toHaveText('[ offline ] no carrier · your liked and local tracks still play');
    await openLibrary(page, 'local');
    await line.click();
    await expect(page.getByTestId('screen-library')).toBeVisible();
  });

  test('Search in Library finds local songs too', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await page.getByTestId('tab-library').click();
    await openSearch(page);
    await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Search in Library');
    await page.getByTestId('search-input').fill('Music song J');
    await expect(page.getByTestId('here-results').getByTestId('track-title').getByText('Music song J', { exact: true })).toHaveCount(1);
  });

  test('turning it off asks first, then Local’s songs, in the queue too, go; Local stays in Library, empty', async ({ page }) => {
    await localOn(page);
    await page.goto('/');
    await openLibrary(page, 'local');
    await page.getByTestId('local-play').click();
    await expect(page.getByTestId('mini-title')).toHaveText('Music song A');
    await openSettings(page);
    await page.getByTestId('local-toggle').click();
    await expect(page.getByTestId('confirm-sheet')).toContainText('Turn off local music?');
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('local-toggle')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('mini-player')).toHaveCount(0);
    expect((await fake(page)).disabled).toBe(1);
    await page.getByTestId('tab-library').click();
    await expect(page.getByTestId('lib-local')).toContainText('0 tracks');
  });
});
