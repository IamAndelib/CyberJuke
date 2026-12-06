import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { openSearch, openSettings, seedStorage, start, touchTap, waitForTracks, openLibrary, queueState, fileKey, scrollTo, scrollTopOf } from '../helpers';

/** Library: Liked, Recently played by day, and the one-time move of history into a file. */

const HISTORY_FILE = fileKey('data/cyberjuke/history.json');

test('like from the track menu adds it to Library, and it survives a reload', async ({ page }) => {
  await start(page);
  const title = (await page.getByTestId('track-title').first().textContent())!.trim();
  await page.getByTestId('track-more').first().click();
  await expect(page.getByTestId('track-menu')).toBeVisible();
  await page.getByTestId('menu-like').click();
  await expect(page.getByTestId('toast').last()).toHaveText('Added to Liked');
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'liked');
  await expect(page.getByTestId('liked-list').getByTestId('track-title')).toHaveText([title]);
  await page.reload();
  await openLibrary(page, 'liked');
  await expect(page.getByTestId('liked-list').getByTestId('track-title')).toHaveText([title]);

  // Its ⋯ menu knows it is liked: Unlike (not Like), and that unlikes it.
  await page.getByTestId('liked-list').getByTestId('track-more').first().click();
  const like = page.getByTestId('menu-like');
  await expect(like).toHaveText('Unlike');
  // Another track's menu right after: Like.
  await page.getByTestId('track-menu').getByRole('button', { name: /cancel/i }).click();
  await page.getByTestId('tab-home').click();
  await page.getByTestId('track-more').nth(1).click();
  await expect(like).toHaveText('Like');
  await page.getByTestId('track-menu').getByRole('button', { name: /cancel/i }).click();
  await openLibrary(page, 'liked');
  await page.getByTestId('liked-list').getByTestId('track-more').first().click();
  await expect(like).toHaveText('Unlike');
  await like.click();
  await expect(page.getByTestId('liked-list').getByTestId('track-title')).toHaveCount(0);
  await expect(page.getByTestId('liked-list')).toContainText('No liked tracks yet');
});

const tr = (id: string, title: string) => ({
  id,
  ytId: 'abcdefghij' + id.slice(-1),
  title,
  artist: 'Seeded Artist',
  genre: 'test',
  by: 'someone',
  postTitle: '',
  postUrl: '',
  createdAt: '2026-01-01T00:00:00Z',
  nsfw: false,
  artworkUrl: '',
});

test('history saved by older versions moves into a file once, grouped by day; new plays land in Today', async ({ page }) => {
  const D = 86_400_000;
  const at = (daysAgo: number) => {
    const d = new Date(Date.now() - daysAgo * D);
    d.setHours(12, 0, 0, 0);
    return Math.min(Date.now(), d.getTime());
  };
  await seedStorage(page, {
    'CapacitorStorage.history': [
      { track: tr('s1', 'Seed Today'), playedAt: at(0) },
      { track: tr('s2', 'Seed Yesterday'), playedAt: at(1) },
      { track: tr('s1', 'Seed Today'), playedAt: at(1) - 1000 },
      { track: tr('s3', 'Seed Three Days'), playedAt: at(3) },
    ],
  });
  await page.goto('/');
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'recent');
  const labels = page.getByTestId('history-day-label');
  await expect(labels).toHaveCount(3);
  const texts = (await labels.allTextContents()).map((t) => t.replace(/\d+ tracks?$/, '').trim());
  expect(texts[0]).toMatch(/^today$/i);
  expect(texts[1]).toMatch(/^yesterday$/i);
  expect(texts[2]).toMatch(/^(mon|tue|wed|thu|fri|sat|sun) \d{1,2} [a-z]{3}/i);
  await expect(page.getByTestId('history-day').nth(1).getByTestId('track-row')).toHaveCount(2);
  await expect(page.getByTestId('lib-recent').locator('.count')).toHaveText('3');
  // Clear counts what the tab counts (tracks), not the 4 plays behind them.
  await page.getByTestId('lib-clear').click();
  await expect(page.getByTestId('confirm-ok')).toHaveText('Clear 3 tracks');
  await page.getByTestId('confirm-cancel').click();

  // Migrated: the old key is gone; the file holds each track once.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('CapacitorStorage.history'))).toBeNull();
  const saved = JSON.parse((await page.evaluate((k) => localStorage.getItem(k), HISTORY_FILE))!);
  expect(saved.v).toBe(2);
  expect(saved.plays).toHaveLength(4);
  expect(Object.keys(saved.tracks).sort()).toEqual(['s1', 's2', 's3']);

  // A new play lands at the top of Today, and is still there after a reload.
  await page.getByTestId('tab-home').click();
  await waitForTracks(page);
  const title = (await page.getByTestId('track-title').first().textContent())!.trim();
  await page.getByTestId('track-play').first().click();
  await page.getByTestId('tab-library').click();
  await expect(page.getByTestId('history-day').first().getByTestId('track-title').first()).toHaveText(title);
  await page.reload();
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'recent');
  await expect(page.getByTestId('history-day').first().getByTestId('track-title').first()).toHaveText(title);
});

test('with NSFW hidden, Liked and Recently played hide NSFW tracks too, and show them again once it is on', async ({ page }) => {
  const nsfw = { ...tr('n1', 'Seed NSFW'), nsfw: true };
  await seedStorage(page, {
    'CapacitorStorage.liked': [tr('s1', 'Seed Liked'), nsfw],
    'CapacitorStorage.history': [{ track: nsfw, playedAt: Date.now() - 1000 }, { track: tr('s2', 'Seed Played'), playedAt: Date.now() - 2000 }],
  });
  await page.goto('/');
  await openLibrary(page, 'liked');
  const titles = (list: string) => page.getByTestId(list).getByTestId('track-title');
  await expect(titles('liked-list')).toHaveText(['Seed Liked']);
  await expect(page.getByTestId('lib-liked').locator('.count')).toHaveText('1');
  await openLibrary(page, 'recent');
  await expect(titles('recent-list')).toHaveText(['Seed Played']);
  await expect(page.getByTestId('lib-recent').locator('.count')).toHaveText('1');
  // Kept, not dropped: on again, they're back.
  await openSettings(page);
  await page.getByTestId('nsfw-toggle').click();
  await page.getByTestId('tab-library').click();
  await expect(titles('recent-list')).toHaveText(['Seed NSFW', 'Seed Played']);
  await openLibrary(page, 'liked');
  await expect(titles('liked-list')).toHaveCount(2);
});

test('old untimed history is kept on upgrade', async ({ page }) => {
  await seedStorage(page, { 'CapacitorStorage.recent': [tr('o1', 'Old o1'), tr('o2', 'Old o2'), tr('o3', 'Old o3')] });
  await page.goto('/');
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'recent');
  await expect(page.getByTestId('recent-list').getByTestId('track-title')).toHaveText(['Old o1', 'Old o2', 'Old o3']);
  await expect(page.getByTestId('history-day-label')).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('CapacitorStorage.recent'))).toBeNull();
});

test('Here: search from Library is scoped to Liked', async ({ page }) => {
  await start(page);
  const title = (await page.getByTestId('track-title').nth(2).textContent())!.trim();
  await page.getByTestId('track-more').nth(2).click();
  await page.getByTestId('menu-like').click();
  await openLibrary(page, 'liked');
  await expect(page.getByTestId('liked-list').getByTestId('track-row')).toHaveCount(1);
  await openSearch(page);
  await expect(page.getByTestId('mode-here')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('search-input')).toHaveAttribute('placeholder', 'Search in Liked');
  await expect(page.getByTestId('here-list').getByTestId('track-title')).toHaveText([title]);
  await page.getByTestId('search-input').fill('qzxv nebulon');
  await expect(page.getByTestId('here-empty')).toBeVisible();
  await page.getByTestId('here-bridge').click();
  await expect(page.getByTestId('mode-jukebox')).toHaveAttribute('aria-selected', 'true');
});

test('a Recently played row plays the history with each track once', async ({ page }) => {
  const D = 24 * 60 * 60 * 1000;
  const noon = (daysAgo: number) => {
    const d = new Date(Date.now() - daysAgo * D);
    d.setHours(12, 0, 0, 0);
    return Math.min(Date.now() - 1000, d.getTime());
  };
  await seedStorage(page, {
    'CapacitorStorage.history': [
      { track: tr('s1', 'Seed One'), playedAt: noon(0) },
      { track: tr('s2', 'Seed Two'), playedAt: noon(1) },
      { track: tr('s1', 'Seed One'), playedAt: noon(1) - 1000 },
      { track: tr('s3', 'Seed Three'), playedAt: noon(1) - 2000 },
    ],
  });
  await page.goto('/');
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'recent');
  await page.getByTestId('recent-list').getByTestId('track-play').first().click();
  const q = await queueState(page);
  expect([q.current!.title, ...q.list.map((t) => t.title)]).toEqual(['Seed One', 'Seed Two', 'Seed Three']);
});

/** The glides useFlip starts from now on: each row's song, how far below its place it starts and ends (px). */
async function recordGlides(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { glides: { id: string; dy: number; end: number }[] };
    w.glides = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, frames, opts) {
      if (typeof opts === 'object' && opts.id === 'flip' && this instanceof HTMLElement && this.dataset.trackId) {
        const y = (k: Keyframe) => parseFloat(/translateY\((-?[\d.]+)px\)/.exec(String(k.transform))?.[1] ?? '0');
        const f = frames as Keyframe[];
        w.glides.push({ id: this.dataset.trackId, dy: y(f[0]), end: y(f[f.length - 1]) });
      }
      return animate.call(this, frames, opts);
    };
  });
  return () => page.evaluate(() => (window as unknown as { glides: { id: string; dy: number; end: number }[] }).glides);
}

test('Recently played: a song played again glides up to the top, the rows above make way; from an earlier day a copy glides up', async ({ page }) => {
  await seedStorage(page, {
    'CapacitorStorage.history': [
      ...['a', 'b', 'c', 'd', 'e'].map((x, i) => ({ track: tr('s' + x, 'Seed ' + x), playedAt: Date.now() - (i + 1) * 1000 })),
      { track: tr('sy', 'Seed y'), playedAt: new Date().setHours(0, 0, 0, 0) - 43_200_000 },
    ],
  });
  await page.goto('/');
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'recent');
  const rows = page.getByTestId('history-day').first().getByTestId('track-title');
  await expect(rows).toHaveText(['Seed a', 'Seed b', 'Seed c', 'Seed d', 'Seed e']);
  const glides = await recordGlides(page);
  await page.getByTestId('recent-list').getByTestId('track-play').nth(4).click();
  await expect(rows).toHaveText(['Seed e', 'Seed a', 'Seed b', 'Seed c', 'Seed d']);
  const g = await glides();
  expect(g.find((x) => x.id === 'se')!.dy).toBeGreaterThan(0);
  expect(g.filter((x) => x.dy < 0).map((x) => x.id).sort()).toEqual(['sa', 'sb', 'sc', 'sd']);

  // Yesterday's song: its row stays, and the new one in Today comes up from it.
  const yRow = page.getByTestId('history-day').nth(1).getByTestId('track-row');
  await page.waitForFunction(() => document.getAnimations().every((a) => a.id !== 'flip' || a.playState === 'finished'));
  await yRow.scrollIntoViewIfNeeded();
  const before = (await yRow.boundingBox())!.y;
  await page.evaluate(() => ((window as unknown as { glides: unknown[] }).glides.length = 0));
  await page.getByTestId('history-day').nth(1).getByTestId('track-play').click();
  await expect(rows.first()).toHaveText('Seed y');
  await expect(page.getByTestId('history-day').nth(1).getByTestId('track-title')).toHaveText(['Seed y']);
  await page.waitForFunction(() => document.getAnimations().every((a) => a.id !== 'flip' || a.playState === 'finished'));
  const top = (await page.getByTestId('history-day').first().getByTestId('track-row').first().boundingBox())!.y;
  const y = (await glides()).find((x) => x.id === 'sy')!;
  expect(y.dy).toBeCloseTo(before - top, 0);
});

test('Recently played: a song played from far down glides up out of view, and the list stays where it was', async ({ page }) => {
  const ids = Array.from({ length: 30 }, (_, i) => 's' + String(i).padStart(2, '0'));
  await seedStorage(page, {
    'CapacitorStorage.history': ids.map((id, i) => ({ track: tr(id, 'Seed ' + id), playedAt: Date.now() - (i + 1) * 1000 })),
  });
  await page.goto('/');
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'recent');
  await scrollTo(page, 'screen-recent', 1200);
  const row = (id: string) => page.locator(`[data-testid="recent-list"] [data-track-id="${id}"]`);
  const pick = (await page.getByTestId('recent-list').getByTestId('track-row').evaluateAll((els) => els.find((el) => el.getBoundingClientRect().top > innerHeight / 3)?.getAttribute('data-track-id')))!;
  const next = ids[ids.indexOf(pick) + 1];
  const nextBefore = (await row(next).boundingBox())!;
  const glides = await recordGlides(page);
  await row(pick).getByTestId('track-play').click();
  await expect(page.getByTestId('recent-list').getByTestId('track-title').first()).toHaveText('Seed ' + pick);
  // Bound for the top, far out of view: it goes up under the top bar only (a long flight would flash by).
  const up = (await glides()).find((x) => x.id === pick)!;
  expect(up.dy).toBeGreaterThan(1000);
  expect(up.end).toBeGreaterThan(0);
  expect(up.dy - up.end).toBeLessThan(page.viewportSize()!.height);
  // No scroll back up: the song after it is where it was, or one row up (filling its place).
  const nextAfter = (await row(next).boundingBox())!;
  expect(Math.abs(nextAfter.y - nextBefore.y)).toBeLessThanOrEqual(nextBefore.height + 1);
  expect(await scrollTopOf(page, 'screen-recent')).toBeGreaterThan(1000);
});

test('Recently played: no glide with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedStorage(page, {
    'CapacitorStorage.history': ['a', 'b'].map((x, i) => ({ track: tr('s' + x, 'Seed ' + x), playedAt: Date.now() - (i + 1) * 1000 })),
  });
  await page.goto('/');
  await page.getByTestId('tab-library').click();
  await openLibrary(page, 'recent');
  const glides = await recordGlides(page);
  await page.getByTestId('recent-list').getByTestId('track-play').nth(1).click();
  await expect(page.getByTestId('recent-list').getByTestId('track-title')).toHaveText(['Seed b', 'Seed a']);
  expect(await glides()).toEqual([]);
});

test('Library is a list of its lists: Liked and Recently played open on their own pages, and Back returns', async ({ page }) => {
  await seedStorage(page, {
    'CapacitorStorage.liked': [tr('s1', 'Seed Liked')],
    'CapacitorStorage.history': [{ track: tr('s2', 'Seed Played'), playedAt: Date.now() - 1000 }],
  });
  await page.goto('/');
  await page.getByTestId('tab-library').click();
  await expect(page.getByTestId('screen-library').locator('.topbar-sub')).toHaveText('Your music');
  // Each row: its icon in an outlined tile, its name and count, a chevron.
  await expect(page.getByTestId('lib-liked')).toContainText('Liked');
  await expect(page.getByTestId('lib-liked')).toContainText('1 track');
  await expect(page.getByTestId('lib-recent')).toContainText('Recently played');
  await expect(page.getByTestId('liked-list')).toHaveCount(0);
  await page.getByTestId('lib-liked').click();
  await expect(page.getByTestId('screen-liked')).toBeVisible();
  await expect(page.getByTestId('liked-list').getByTestId('track-title')).toHaveText(['Seed Liked']);
  // Each list's subtitle is its count.
  await expect(page.getByTestId('screen-liked').locator('.topbar-sub')).toHaveText('1 track (0 playable offline)');
  await page.getByTestId('liked-back').click();
  await expect(page.getByTestId('screen-library')).toBeVisible();
  await openLibrary(page, 'recent');
  await expect(page.getByTestId('recent-list').getByTestId('track-title')).toHaveText(['Seed Played']);
  await expect(page.getByTestId('screen-recent').locator('.topbar-sub')).toHaveText('1 track');
  await expect(page.getByTestId('lib-clear')).toBeVisible();
  // The Library tab again: back to its list.
  await page.getByTestId('tab-library').click();
  await expect(page.getByTestId('screen-library')).toBeVisible();
});

test('empty, Liked and Recently played say how they fill, and lead to the Jukebox with a primary button', async ({ page }) => {
  await page.goto('/');
  for (const which of ['liked', 'recent'] as const) {
    await openLibrary(page, which);
    const browse = page.getByTestId(`screen-${which}`).getByTestId('browse-jukebox');
    // The main next step of an empty state is a primary button, as Local's Add folder.
    await expect(browse).toHaveText('Browse the Jukebox');
    await expect(browse).toHaveClass(/\bbtn primary\b/);
    await browse.click();
    await expect(page.getByTestId('screen-home')).toBeVisible();
  }
});

test('Recently played heads each day like any section, "// " and all; its count stays on one line', async ({ page }) => {
  await seedStorage(page, { 'CapacitorStorage.history': [{ track: tr('s2', 'Seed Played'), playedAt: Date.now() - 1000 }] });
  await page.goto('/');
  await openLibrary(page, 'recent');
  const day = page.getByTestId('history-day-label');
  await expect(day).toHaveText(/^today$/i);
  expect(await day.evaluate((el) => getComputedStyle(el, '::before').content)).toContain('//');
  await expect(page.getByTestId('history-day').locator('.section-head > .dim.small')).toHaveText('1 track');
});

// A row that moves as it becomes current (Preact 11 moves keyed rows with moveBefore()) kept its
// title's old colour in Chromium: the bar and badge showed, the accent title didn't.
test('a song played from Recently played moves to the top with its title in the accent colour', async ({ page }) => {
  await start(page);
  for (const i of [2, 1, 0]) {
    await page.getByTestId('track-play').nth(i).click();
    await expect(page.getByTestId('track-row').nth(i)).toHaveClass(/is-current/);
  }
  await openLibrary(page, 'recent');
  const rows = page.getByTestId('recent-list').getByTestId('track-row');
  await expect(rows).toHaveCount(3);
  const accent = await page.evaluate(() => {
    const el = document.body.appendChild(document.createElement('div'));
    el.style.color = 'var(--color-accent)';
    const c = getComputedStyle(el).color;
    el.remove();
    return c;
  });
  const title = (await rows.nth(2).getByTestId('track-title').textContent())!;
  await touchTap(page, rows.nth(2).getByTestId('track-play'));
  await expect(rows.first().getByTestId('track-title')).toHaveText(title);
  await expect(rows.first()).toHaveClass(/is-current/);
  await expect(rows.first().getByTestId('track-title')).toHaveCSS('color', accent);
  await expect(rows.nth(1).getByTestId('track-title')).not.toHaveCSS('color', accent);
});

test('Liked keeps the newest likes first, or A–Z under letters; A–Z plays in its order and stays after a restart', async ({ page }) => {
  // Kept newest first, as the file holds them.
  const likes = [tr('l1', 'Zebra Crossing'), tr('l2', 'Apple Tree'), tr('l3', 'Moon River'), tr('l4', 'Avalanche')];
  await seedStorage(page, { [fileKey('data/cyberjuke/liked.json')]: likes });
  await page.goto('/');
  await openLibrary(page, 'liked');
  const titles = page.getByTestId('liked-list').getByTestId('track-title');
  // The count once, as the subtitle: the order row beside it doesn't repeat it.
  await expect(page.getByTestId('screen-liked').locator('.topbar-sub')).toHaveText('4 tracks (0 playable offline)');
  await expect(page.getByTestId('liked-count')).toHaveCount(0);
  await expect(titles).toHaveText(['Zebra Crossing', 'Apple Tree', 'Moon River', 'Avalanche']);
  // The order row's last choice lines up with the Shuffle button's right edge, as rows of controls do.
  const textRight = await page.getByTestId('liked-order-az').evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return Math.round(r.getBoundingClientRect().right);
  });
  const shuffleRight = await page.getByTestId('lib-shuffle').evaluate((el) => Math.round(el.getBoundingClientRect().right));
  expect(Math.abs(textRight - shuffleRight)).toBeLessThanOrEqual(2);
  // Like every list, it ends with the tape's end, in either order.
  const end = page.getByTestId('screen-liked').locator('.list-foot.end');
  await expect(end).toHaveText('— end of tape —');
  // An order is a choice, not a tab: a screen reader hears a radio group.
  await expect(page.getByTestId('liked-order')).toHaveAttribute('role', 'radiogroup');
  await page.getByTestId('liked-order-az').click();
  await expect(page.getByTestId('liked-order-az')).toHaveAttribute('aria-checked', 'true');
  await expect(titles).toHaveText(['Apple Tree', 'Avalanche', 'Moon River', 'Zebra Crossing']);
  await expect(end).toHaveText('— end of tape —');
  await expect(page.getByTestId('liked-list').getByTestId('az-head')).toHaveText(['A', 'M', 'Z']);
  await page.getByTestId('lib-play-all').click();
  await expect(page.getByTestId('mini-title')).toHaveText('Apple Tree');
  await page.reload();
  await openLibrary(page, 'liked');
  await expect(titles.first()).toHaveText('Apple Tree');
  await page.getByTestId('liked-order-newest').click();
  await expect(titles.first()).toHaveText('Zebra Crossing');
});

test('a top bar title too long for its line is a little smaller and shows whole; a short one keeps its size', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await start(page);
  // A song played: Recently played has its [Clear] beside the title.
  await page.getByTestId('track-play').first().click();
  await page.getByTestId('tab-library').click();
  const title = () => page.locator('.screen:visible .topbar-title').first();
  const size = () => title().evaluate((el) => getComputedStyle(el).fontSize);
  await expect(title()).toHaveText('Library');
  expect(await size()).toBe('22px');
  await openLibrary(page, 'recent');
  await expect(title()).toHaveText('Recently played');
  await expect(page.locator('.screen:visible .topbar-right').first()).toContainText('Clear');
  // Whole, not cut with "…", and smaller.
  await expect.poll(() => title().evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await size()).toBe('17px');
});

test('Undo after unliking a song in Liked: it comes back in its place and glows for a moment', async ({ page }) => {
  await seedStorage(page, { 'CapacitorStorage.liked': [tr('s1', 'Seed One'), tr('s2', 'Seed Two'), tr('s3', 'Seed Three')] });
  await page.goto('/');
  await openLibrary(page, 'liked');
  const list = page.getByTestId('screen-liked');
  const rows = list.getByTestId('track-row');
  await expect(rows).toHaveCount(3);
  const id = (await rows.nth(1).getAttribute('data-track-id'))!;
  await rows.nth(1).getByTestId('track-more').click();
  await page.getByTestId('menu-like').click();
  await expect(rows).toHaveCount(2);
  await expect(list.locator('.row.moved')).toHaveCount(0);
  await page.getByTestId('toast').filter({ hasText: 'Removed from Liked' }).getByTestId('toast-action').click();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toHaveAttribute('data-track-id', id);
  await expect(list.locator('.row.moved')).toHaveCount(1);
  await expect(rows.nth(1)).toHaveClass(/\bmoved\b/);
  await expect(list.locator('.row.moved')).toHaveCount(0, { timeout: 3000 });
});
