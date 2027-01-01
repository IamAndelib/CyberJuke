import { AUTH_USER, expect, MEMBERS_POSTS, musicFolder, test, POSTS_URL, apiJson, postsQuery } from '../fixtures';
import type { Page } from '@playwright/test';
import { settle, THEMES } from './shared';
import {
  openNowPlaying,
  openSettings,
  seedStorage,
  setLyricsMode,
  SETTINGS_KEY,
  shot,
  toastsGone,
  openLibrary,
  isFreshnessQuery,
  newerPosts,
  fileKey,
  pastOpenGuard,
} from '../helpers';

/**
 * Phone-size screenshots of every screen, written to test-results/screenshots/ (a CI
 * artifact, never committed). Run with: npm run screenshots. The data is the fixture's
 * synthetic Jukebox; YouTube thumbnails and the player are synthetic stand-ins.
 */

async function open(page: Page, theme = 'dark', width = 412) {
  await page.setViewportSize({ width, height: 915 });
  await seedStorage(page, { [SETTINGS_KEY]: { theme, showNsfw: false, quality: 'high' } });
  await page.goto('/');
  await expect(page.getByTestId('track-row').first()).toBeVisible();
  await settle(page);
}

async function scrollToTestId(page: Page, screen: string, id: string) {
  await page.getByTestId(screen).evaluate((el, target) => {
    const sec = el.querySelector(`[data-testid="${target}"]`) as HTMLElement;
    el.scrollTo(0, sec.offsetTop - (el.querySelector('.topbar') as HTMLElement).offsetHeight);
  }, id);
  await settle(page);
}

/** Hold the fast-scroll thumb part-way down so the A–Z letter popup shows. */
async function holdThumb(page: Page, screen: string) {
  const s = page.getByTestId(screen);
  await s.evaluate((el) => el.scrollTo(0, el.scrollHeight * 0.45));
  const thumb = s.getByTestId('scroll-thumb');
  // The thumb moves to the new scroll position (and the grid may still be growing): grab it
  // once it has settled, and again if the grab missed. It only takes a press while the bar shows,
  // which a slow settle (a busy machine) outlasts: a 1px scroll shows it again just before.
  await expect(async () => {
    await page.mouse.up();
    await settle(page);
    await s.evaluate((el) => el.scrollBy(0, el.scrollTop > 0 ? -1 : 1));
    await expect(s.locator('.sb.on')).toHaveCount(1, { timeout: 1000 });
    const b = (await thumb.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + 40, { steps: 4 });
    await expect(s.getByTestId('az-popup')).toHaveClass(/\bon\b/, { timeout: 1000 });
    // On a busy machine one step can take a second, and the bar may fade before the press lands.
  }).toPass({ timeout: 30_000 });
  await settle(page);
}

test('every screen (dark)', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page);
  await shot(page, '01-home');
  await page.getByTestId('sort-saved').click();
  await page.getByTestId('range-all').click();
  await expect(page.getByTestId('track-saves').first()).toBeVisible();
  await settle(page);
  await shot(page, '01b-home-most-saved');
  await page.getByTestId('sort-latest').click();

  await page.getByTestId('track-play').nth(1).click();
  for (const i of [1, 3, 5]) {
    await page.getByTestId('track-more').nth(i).click();
    await page.getByTestId('menu-like').click();
  }
  await toastsGone(page);
  await settle(page);
  await shot(page, '02-home-playing');
  await page.getByTestId('track-more').nth(2).click();
  await expect(page.getByTestId('track-menu')).toBeVisible();
  await settle(page);
  await shot(page, '03-track-menu');
  await page.getByTestId('menu-add-queue').click();
  await toastsGone(page);

  await openNowPlaying(page);
  await settle(page);
  await shot(page, '04-now-playing');
  await page.getByTestId('np-toggle').click();
  await expect(page.getByTestId('np-toggle')).toHaveAttribute('aria-label', 'Play');
  await shot(page, '04b-now-playing-paused');
  await page.getByTestId('np-toggle').click();
  await page.getByTestId('up-next').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await settle(page);
  await shot(page, '05-now-playing-up-next');
  await setLyricsMode(page, 'greek');
  await page
    .getByTestId('now-playing')
    .locator('.np-scroll')
    .evaluate((el) => el.scrollTo(0, 0));
  await page.getByTestId('np-lyrics-toggle').click();
  await expect(page.getByTestId('np-lyrics')).not.toHaveAttribute('data-kind', 'loading');
  await settle(page);
  await shot(page, '05b-now-playing-lyrics');
  await page.getByTestId('np-lyrics-toggle').click();
  await page.getByTestId('np-close').click();

  await page.getByTestId('tab-genres').click();
  for (const i of [3, 1]) {
    await page.getByTestId('genre-grid').getByTestId('genre-fav').nth(i).click();
    // A second star at the spot a starred tile just left is ignored for a moment (FavTile).
    await page.waitForTimeout(700);
  }
  await expect(page.getByTestId('fav-genres').getByTestId('genre-tile')).toHaveCount(2);
  // The "added" toasts gone before the shot.
  await expect(page.getByTestId('toast')).toHaveCount(0, { timeout: 5000 });
  await settle(page);
  await shot(page, '06-genres');
  await page.getByTestId('genre-tile').first().click();
  await expect(page.getByTestId('screen-genre').getByTestId('track-row').first()).toBeVisible();
  await settle(page);
  await shot(page, '07-genre-list');

  await page.getByTestId('search-fab').click();
  await page.getByTestId('search-input').blur();
  await expect(page.getByTestId('here-list')).toBeVisible();
  await settle(page);
  await shot(page, '07a-search-here');
  await page.getByTestId('mode-jukebox').click();
  await page.getByTestId('search-input').fill('neon');
  await expect(page.getByTestId('search-results')).toBeVisible();
  await page.getByTestId('search-input').blur();
  await settle(page);
  await shot(page, '07b-search');
  await page.getByTestId('search-input').fill('qzxv nebulon');
  await expect(page.getByTestId('search-bridge')).toBeVisible();
  await page.getByTestId('search-input').blur();
  await shot(page, '07c-search-bridge');
  await page.getByTestId('search-bridge').click();
  await expect(page.getByTestId('global-results')).toBeVisible();
  await settle(page);
  await shot(page, '07d-search-global-songs');
  await page.getByTestId('filter-albums').click();
  await expect(page.getByTestId('music-row').first()).toBeVisible();
  await settle(page);
  await shot(page, '07e-search-global-albums');
  await page.getByTestId('search-close').click();

  await page.getByTestId('tab-artists').click();
  for (const i of [4, 0]) {
    await page.getByTestId('artist-grid').getByTestId('artist-fav').nth(i).click();
    // A second star at the spot a starred tile just left is ignored for a moment (FavTile).
    await page.waitForTimeout(700);
  }
  await page.getByTestId('tab-home').click();
  await page.getByTestId('tab-artists').click();
  await expect(page.getByTestId('fav-artists').getByTestId('artist-tile')).toHaveCount(2);
  await settle(page);
  await shot(page, '11-artists');
  await page.getByTestId('fav-artists').getByTestId('artist-tile').last().click();
  await expect(page.getByTestId('artist-singles').getByTestId('release-card').first()).toBeVisible();
  await settle(page);
  await shot(page, '12-artist');
  await scrollToTestId(page, 'screen-artist', 'artist-albums');
  await shot(page, '12b-artist-shelves');
  await page.getByTestId('artist-albums').getByTestId('see-all').click();
  await expect(page.getByTestId('screen-releases').getByTestId('release-card').first()).toBeVisible();
  await settle(page);
  await shot(page, '12c-see-all');
  await page.getByTestId('releases-back').click();
  await page.getByTestId('artist-albums').getByTestId('release-card').first().click();
  await expect(page.getByTestId('screen-album').getByTestId('track-row').first()).toBeVisible();
  await settle(page);
  await shot(page, '13-album');
  await page.getByTestId('album-back').click();
  await page.getByTestId('artist-back').click();
  await page.getByTestId('screen-artists').getByTestId('grid-sort-az').click();
  await holdThumb(page, 'screen-artists');
  await shot(page, '11b-artists-az-drag');
  await page.mouse.up();

  await page.getByTestId('tab-home').click();
  await page.getByTestId('screen-home').evaluate((el) => el.scrollTo(0, el.clientHeight * 3));
  await expect(page.getByTestId('screen-home').locator('.totop.on')).toBeVisible();
  await settle(page);
  await shot(page, '14-back-to-top');

  await page.getByTestId('tab-library').click();
  await settle(page);
  await shot(page, '08-library');
  await openSettings(page);
  await settle(page);
  await shot(page, '09-settings');
  await page.getByTestId('about').scrollIntoViewIfNeeded();
  await settle(page);
  await shot(page, '10-settings-about');
});

test('history days, the new-tracks pill, the block toast (dark)', async ({ page }) => {
  const now = Date.now();
  const D = 86_400_000;
  const titles = ['Midnight Drive', 'Neon Rain', 'Paper Moons', 'Static Hearts', 'Low Tide', 'Glass Garden', 'Afterglow', 'Echo Park'];
  const at = (d: number, h: number) => {
    const x = new Date(now - d * D);
    x.setHours(h, 0, 0, 0);
    return Math.min(now, x.getTime());
  };
  await seedStorage(page, {
    'CapacitorStorage.history': titles.map((t, i) => ({
      track: {
        id: 'seed' + i,
        ytId: ('seedvideo' + i).padEnd(11, 'x'),
        title: t,
        artist: ['The Midnight', 'Tycho', 'Khruangbin'][i % 3],
        genre: ['synthwave', 'ambient', 'funk'][i % 3],
        by: 'cyberpunk',
        postTitle: '',
        postUrl: '',
        createdAt: '2026-10-01T00:00:00Z',
        nsfw: false,
        artworkUrl: `https://i.ytimg.com/vi/${('seedvideo' + i).padEnd(11, 'x')}/hqdefault.jpg`,
      },
      playedAt: at(i < 3 ? 0 : i < 5 ? 1 : 3, 20 - i),
    })),
  });
  await page.route(POSTS_URL, async (route) => {
    const q = postsQuery(route);
    if (isFreshnessQuery(q)) return route.fulfill(apiJson(200, newerPosts(3)));
    return route.fallback();
  });
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto('/');
  await expect(page.getByTestId('track-row').first()).toBeVisible();
  await page.evaluate(() => window.__cyberjukeFreshness.check());
  await expect(page.getByTestId('new-tracks-pill')).toBeVisible();
  await settle(page);
  await shot(page, 'pill');
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'recent');
  await expect(page.getByTestId('history-day-label')).toHaveCount(3);
  await settle(page);
  await shot(page, 'history-days');
  await page.getByTestId('tab-home').click();
  await page.getByTestId('track-play').first().click();
  await page.evaluate(() => window.__cyberjukeBlock.blocked({ until: Date.now() + 15 * 60_000, reason: 'BOT_CHECK' }));
  await expect(page.getByTestId('block-toast')).toBeVisible();
  await settle(page);
  await shot(page, 'block-toast');
  await page.getByTestId('mini-open').click();
  await expect(page.getByTestId('block-toast')).toBeInViewport({ ratio: 1 });
  await settle(page);
  await shot(page, 'np-block-toast');
  await page.setViewportSize({ width: 360, height: 640 });
  await settle(page);
  await shot(page, 'np-block-toast-short');
});

test.describe('signed out', () => {
  test.use({ signedIn: false });
  test('account: sign-in, an error, signed in, members-only rows (dark)', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto('/');
    await openSettings(page);
    await scrollToTestId(page, 'screen-settings', 'account');
    await shot(page, 'account-signin');
    await page.getByTestId('signin-open').click();
    await shot(page, 'account-signin-form');
    await page.getByTestId('signin-email').fill(AUTH_USER.email);
    await page.getByTestId('signin-password').fill('wrong');
    await page.getByTestId('signin-submit').click();
    await expect(page.getByTestId('signin-error')).toBeVisible();
    await page.getByTestId('signin-password').blur();
    await shot(page, 'account-signin-error');
    await page.getByTestId('signin-password').fill(AUTH_USER.password);
    await page.getByTestId('signin-submit').click();
    await expect(page.getByTestId('signed-in')).toBeVisible();
    await toastsGone(page);
    await shot(page, 'account-signed-in');
    await page.getByTestId('tab-home').click();
    await expect(page.getByTestId('screen-home').getByTestId('track-title').first()).toHaveText(MEMBERS_POSTS[0].title);
    await scrollToTestId(page, 'screen-home', 'home-rail');
    await shot(page, 'home-members');
  });
});

for (const theme of ['dark', 'c64', 'crypt'] as const) {
  test(`offline: Home, Library, Global search (${theme})`, async ({ page, backend }) => {
    await open(page, theme);
    // Played once (so Recently played has it), then paused.
    await page.getByTestId('track-play').first().click();
    await expect(page.getByTestId('mini-toggle')).toHaveAttribute('aria-label', 'Pause');
    await page.getByTestId('mini-toggle').click();
    backend.offline = true;
    await page.context().setOffline(true);
    await expect(page.getByTestId('offline-banner')).toBeVisible();
    await settle(page);
    await shot(page, `offline-home-${theme}`);
    await page.getByTestId('tab-library').click();
    await openLibrary(page, 'recent');
    await settle(page);
    await shot(page, `offline-library-${theme}`);
    await page.getByTestId('search-fab').click();
    await page.getByTestId('mode-global').click();
    await page.getByTestId('search-input').fill('Lumen');
    await expect(page.getByTestId('search').getByTestId('offline')).toBeVisible();
    await page.getByTestId('search-input').blur();
    await settle(page);
    await shot(page, `offline-search-global-${theme}`);
  });

  test(`offline: Liked with saved songs (${theme})`, async ({ page, backend }) => {
    const track = (n: number) => ({
      id: `l${n}`,
      ytId: `abcdefghij${n}`,
      title: `Liked track ${n}`,
      artist: 'An Artist',
      genre: 'Synthwave',
      by: 'someone',
      postTitle: '',
      postUrl: '',
      createdAt: '2026-01-01T00:00:00Z',
      nsfw: false,
      artworkUrl: '',
    });
    await page.setViewportSize({ width: 412, height: 915 });
    await seedStorage(page, { [SETTINGS_KEY]: { theme, showNsfw: false, quality: 'high' }, 'CapacitorStorage.liked': [1, 2, 3, 4].map(track) });
    await page.goto('/');
    await expect(page.getByTestId('track-row').first()).toBeVisible();
    // What native would report as saved for offline.
    await page.evaluate(() => window.__cyberjukeCache.saved(['abcdefghij1', 'abcdefghij3']));
    backend.offline = true;
    await page.context().setOffline(true);
    await page.getByTestId('offline-banner-library').click();
    await page.getByTestId('lib-liked').click();
    await expect(page.getByTestId('liked-list').getByTestId('track-row')).toHaveCount(4);
    await settle(page);
    await shot(page, `offline-liked-${theme}`);
    // Now Playing covers the bar, so its header says so.
    await page.getByTestId('liked-list').getByTestId('track-play').first().click();
    await openNowPlaying(page);
    await expect(page.getByTestId('np-offline-library')).toBeVisible();
    await settle(page);
    await shot(page, `offline-now-playing-${theme}`);
  });
}

for (const theme of THEMES) {
  test(`home and Now Playing (${theme})`, async ({ page }) => {
    await open(page, theme);
    await page.getByTestId('track-play').first().click();
    await settle(page);
    await shot(page, `home-${theme}`);
    await openNowPlaying(page);
    await settle(page);
    await shot(page, `now-playing-${theme}`);
  });
}

for (const theme of THEMES) {
  test(`"Playing from" a list, the sleep timer's wheel, its chip and the mini player's zZ (${theme})`, async ({ page }) => {
    await open(page, theme);
    // A genre's list: "Playing from" is a link to it.
    await page.getByTestId('tab-genres').click();
    await page.getByTestId('genre-tile').first().click();
    await page.getByTestId('screen-genre').getByTestId('track-play').first().click();
    await openNowPlaying(page);
    await expect(page.getByTestId('np-from-open')).toBeVisible();
    await page.getByTestId('np-more').click();
    await page.getByTestId('menu-sleep').click();
    await settle(page);
    await shot(page, `sleep-wheel-${theme}`);
    await page.getByTestId('sleep-sheet').getByTestId('sleep-start').click();
    await settle(page, true);
    await shot(page, `now-playing-sleep-${theme}`);
    await page.getByTestId('np-close').click();
    await settle(page);
    await shot(page, `mini-sleep-${theme}`);
  });
}

test('narrow phone (360px): search, artist page, Now Playing, settings', async ({ page }) => {
  await open(page, 'dark', 360);
  await page.getByTestId('track-play').first().click();
  await page.getByTestId('search-fab').click();
  await page.getByTestId('search-input').fill('qzxv nebulon');
  await page.getByTestId('search-bridge').click();
  await expect(page.getByTestId('global-results')).toBeVisible();
  await page.getByTestId('search-input').blur();
  await settle(page);
  await shot(page, 'narrow-search-global');
  await page.getByTestId('search-close').click();
  await page.getByTestId('tab-artists').click();
  await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
  await expect(page.getByTestId('artist-singles').getByTestId('release-card').first()).toBeVisible();
  await settle(page);
  await shot(page, 'narrow-artist');
  await openNowPlaying(page);
  await settle(page);
  await shot(page, 'narrow-now-playing');
  await page.getByTestId('np-close').click();
  await openSettings(page);
  await page.getByTestId('check-every').scrollIntoViewIfNeeded();
  await settle(page);
  await shot(page, 'narrow-settings');
});

// Signal Radio, a station on air (the card on top; YM alone at 360), at the narrowest widths the five tabs must fit (and the usual one).
for (const theme of THEMES) {
  for (const width of [320, 360, 412]) {
    test(`Signal Radio (${theme}, ${width}px)`, async ({ page }) => {
      await open(page, theme, width);
      await page.getByTestId('tab-radio').click();
      await page.locator('[data-testid="station"][data-station="cold-wave"]').getByTestId('station-tune').click();
      await expect(page.getByTestId('mini-player')).toBeVisible();
      await page.getByTestId('screen-radio').evaluate((el) => el.scrollTo(0, 0));
      await settle(page);
      await shot(page, `radio-${theme}-${width}`);
      if (width !== 360) return;
      await page.getByTestId('radio-band-ym').click();
      await page.getByTestId('screen-radio').evaluate((el) => el.scrollTo(0, 0));
      await settle(page);
      await shot(page, `radio-ym-${theme}`);
      await page.getByTestId('radio-band-all').click();
      await page.locator('[data-testid="station"][data-station="cipher"]').getByTestId('station-info').click();
      await expect(page.getByTestId('confirm-sheet')).toBeVisible();
      await settle(page);
      await shot(page, `radio-info-${theme}`);
      await page.getByTestId('confirm-cancel').click();
      await openNowPlaying(page);
      await page.locator('.np-hop').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await settle(page);
      await shot(page, `radio-hop-${theme}`);
      await page.getByTestId('up-next').evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await settle(page);
      await shot(page, `radio-now-playing-${theme}`);
    });
  }
}

/** Show a message and wait for it to finish sliding in. */
async function showToast(page: Page, text: string, undo = false) {
  await page.evaluate(([t, u]) => window.__cyberjukeToast(t, 60_000, u ? { label: 'Undo', run: () => {} } : undefined), [text, undo] as const);
  await expect(page.getByTestId('toast').locator('.toast-text')).toHaveText(text);
  await expect.poll(() => page.getByTestId('toast').evaluate((el) => el.getAnimations().length)).toBe(0);
}

for (const theme of THEMES) {
  for (const width of [360, 412]) {
    test(`messages, offline and Settings (${theme}, ${width}px)`, async ({ page, backend }) => {
      await open(page, theme, width);
      const tag = `${theme}-${width}`;
      await showToast(page, "Signal lost. “A Rather Long Track Title (Extended Club Mix)” picks up when you're back.");
      await settle(page);
      await shot(page, `msg-long-${tag}`);
      await showToast(page, 'Removed from Liked', true);
      await settle(page);
      await shot(page, `msg-undo-${tag}`);

      backend.offline = true;
      await page.context().setOffline(true);
      await expect(page.getByTestId('offline-banner')).toBeVisible();
      await expect(page.locator('.row.off').first()).toBeVisible();
      // The waiting line: playback stopped with the connection and waits for Play.
      await showToast(page, "Signal lost. Press play once you're back online.");
      await settle(page);
      await shot(page, `offline-home-${tag}`);
      await page.getByTestId('tab-genres').click();
      const state = page.getByTestId('screen-genres').getByTestId('offline');
      await expect.poll(() => state.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
      await settle(page);
      await shot(page, `offline-genres-${tag}`);

      await openSettings(page);
      await settle(page);
      await shot(page, `settings-${tag}`);
      await page.getByTestId('about').scrollIntoViewIfNeeded();
      await settle(page);
      await shot(page, `settings-about-${tag}`);
    });
  }
}

test.describe('local music', () => {
  test.use({
    localOptions: {
      folders: [musicFolder(14), { id: 'tree:albums', name: 'SD card › Albums', gone: true, songs: [{ hex: '00000000000000a1', title: 'Card one' }] }],
    },
  });
  for (const theme of THEMES) {
    for (const width of [320, 360]) {
      test(`Library, Local, its Settings card, Now Playing and offline (${theme}, ${width}px)`, async ({ page, backend }) => {
        await page.setViewportSize({ width, height: 915 });
        await seedStorage(page, { [SETTINGS_KEY]: { theme, showNsfw: false, quality: 'high', localMusic: true, version: 3 } });
        await page.goto('/');
        await expect(page.getByTestId('track-row').first()).toBeVisible();
        const tag = `${theme}-${width}`;
        await page.getByTestId('tab-library').click();
        await expect(page.getByTestId('lib-local')).toContainText('14 tracks');
        await settle(page);
        await shot(page, `local-library-${tag}`);
        await openLibrary(page, 'local');
        await expect(page.getByTestId('local-list').getByTestId('track-row').first()).toBeVisible();
        await settle(page);
        await shot(page, `local-page-${tag}`);
        await page.getByTestId('local-view-albums').click();
        await settle(page);
        await shot(page, `local-albums-${tag}`);
        await page.getByTestId('local-album').first().click();
        await expect(page.getByTestId('album-artist')).toBeVisible();
        await settle(page);
        await shot(page, `local-album-${tag}`);
        await page.getByTestId('album-artist').click();
        await settle(page);
        await shot(page, `local-artist-${tag}`);
        await page.getByTestId('local-artist-back').click();
        await page.getByTestId('local-album-back').click();
        await page.getByTestId('local-view-artists').click();
        await settle(page);
        await shot(page, `local-artists-${tag}`);
        await page.getByTestId('local-view-songs').click();
        await page.getByTestId('local-play').click();
        await openNowPlaying(page);
        await settle(page);
        await shot(page, `local-now-playing-${tag}`);
        await page.getByTestId('np-close').click();
        await openSettings(page);
        await page.getByTestId('local-card').scrollIntoViewIfNeeded();
        await settle(page);
        await shot(page, `local-settings-${tag}`);
        backend.offline = true;
        await page.context().setOffline(true);
        await page.getByTestId('tab-library').click();
        await expect(page.getByTestId('offline-banner-library')).toHaveText('[ offline ] no carrier · your local tracks still play');
        await settle(page);
        await shot(page, `local-offline-${tag}`);
      });
    }
  }
});

test.describe('playlists', () => {
  const tr = (n: number) => ({
    id: `post${n}`,
    ytId: `abcdefghij${n}`,
    title: `Song with a name ${n}`,
    artist: 'Seeded Artist',
    genre: 'test',
    by: 'someone',
    postTitle: '',
    postUrl: '',
    createdAt: '2026-01-01T00:00:00Z',
    nsfw: false,
    artworkUrl: `https://i.ytimg.com/vi/abcdefghij${n}/hqdefault.jpg`,
  });
  const lists = [
    { id: 'p1', name: 'Night drive', created: 3, updated: 3, tracks: [1, 2, 3, 4, 5, 6].map(tr) },
    { id: 'p2', name: 'Sunday morning', created: 2, updated: 2, tracks: [tr(7)] },
    { id: 'p3', name: 'Road trip', created: 1, updated: 1, tracks: [] },
  ];
  // Up next mid-list: a track queued, the playing one marked in its row, the tracks above it still there.
  for (const theme of ['dark', 'c64'] as const) {
    test(`Up next mid-playlist with a queued track (${theme}, 360px)`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 915 });
      await seedStorage(page, { [SETTINGS_KEY]: { theme, version: 3 }, [fileKey('data/cyberjuke/playlists.json')]: { version: 1, playlists: lists } });
      await page.goto('/');
      await expect(page.getByTestId('track-row').first()).toBeVisible();
      await page.getByTestId('tab-library').click();
      await page.getByTestId('lib-playlist').first().click();
      await page.getByTestId('pl-play').click();
      await openNowPlaying(page);
      for (let i = 0; i < 2; i++) await page.getByTestId('np-next').click();
      await page.getByTestId('np-close').click();
      await page.getByTestId('tab-home').click();
      await page.getByTestId('track-more').nth(2).click();
      await page.getByTestId('menu-add-queue').click();
      await openNowPlaying(page);
      await toastsGone(page);
      await page.getByTestId('up-next').evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await expect(page.getByTestId('upnext-row').first()).toBeVisible();
      await settle(page);
      await shot(page, `up-next-mid-list-${theme}`);
    });
  }
  for (const theme of THEMES) {
    for (const width of [320, 360]) {
      test(`Library's playlists and a playlist (${theme}, ${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height: 915 });
        await seedStorage(page, { [SETTINGS_KEY]: { theme, version: 3 }, [fileKey('data/cyberjuke/playlists.json')]: { version: 1, playlists: lists } });
        await page.goto('/');
        await expect(page.getByTestId('track-row').first()).toBeVisible();
        const tag = `${theme}-${width}`;
        await page.getByTestId('tab-library').click();
        await expect(page.getByTestId('lib-playlist')).toHaveCount(3);
        await settle(page);
        await shot(page, `playlists-library-${tag}`);
        await page.getByTestId('lib-playlist').first().click();
        await expect(page.getByTestId('pl-list')).toBeVisible();
        await settle(page);
        await shot(page, `playlist-page-${tag}`);
        await pastOpenGuard(page);
        await page.getByTestId('pl-more').click();
        await expect(page.getByTestId('pl-menu')).toBeVisible();
        await settle(page);
        await shot(page, `playlist-menu-${tag}`);
        await page.getByTestId('pl-edit').click();
        await settle(page);
        await shot(page, `playlist-edit-${tag}`);
        await page.getByTestId('pl-done').click();
        await page.getByTestId('pl-more').click();
        await page.getByTestId('pl-rename').click();
        await expect(page.getByTestId('name-sheet')).toBeVisible();
        await settle(page);
        await shot(page, `playlist-rename-${tag}`);
        await page.getByTestId('name-cancel').click();
        await page.getByTestId('pl-play').click();
        await openNowPlaying(page);
        await settle(page);
        await shot(page, `playlist-now-playing-${tag}`);
        await page.getByTestId('np-add-playlist').click();
        await expect(page.getByTestId('add-to-playlist')).toBeVisible();
        await settle(page);
        await shot(page, `playlist-add-${tag}`);
        await page
          .getByTestId('add-to-playlist')
          .getByRole('button', { name: /cancel/i })
          .click();
        // Repeat all: Up next ends with "↻ Then from the top", in each theme's font.
        const repeat = page.getByTestId('np-repeat');
        while ((await repeat.getAttribute('data-mode')) !== 'all') await repeat.click();
        await expect(page.getByTestId('upnext-wrap')).toBeVisible();
        await page.getByTestId('up-next').evaluate((el) => el.scrollIntoView({ block: 'start' }));
        await settle(page);
        await shot(page, `playlist-queue-${tag}`);
      });
    }
  }
});
