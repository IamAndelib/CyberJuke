import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { openNowPlaying, openSearch, openSettings, playAndOpen, start, openGenres, openLibrary, toListEnd, touchTap } from '../helpers';

// U3: press feedback the way Android's View shows it (ui/press.ts).

/** Now Playing on a track with a genre tag, credited to one artist. */
async function openNowPlayingOnTagged(page: Page): Promise<void> {
  const row = page
    .getByTestId('track-row')
    .filter({ has: page.locator('.tag') })
    .filter({ hasNotText: ',' })
    .first();
  await row.getByTestId('track-play').click();
  await openNowPlaying(page);
}

/** A quick touch tap (down, up, click in one task) on `el`; frames until `next` shows. */
function quickTapFrames(page: Page, testid: string, next: string) {
  return page
    .getByTestId(testid)
    .first()
    .evaluate(async (el, nextId) => {
      const shows = () => !!document.querySelector<HTMLElement>(`[data-testid="${nextId}"]`)?.checkVisibility();
      const t0 = performance.now();
      const ev = { pointerType: 'touch', isPrimary: true, bubbles: true } as const;
      el.dispatchEvent(new PointerEvent('pointerdown', ev));
      el.dispatchEvent(new PointerEvent('pointerup', ev));
      (el as HTMLElement).click();
      const frames: { t: number; pressed: boolean; next: boolean }[] = [];
      await new Promise<void>((r) => {
        const f = () => {
          const n = shows();
          frames.push({ t: performance.now() - t0, pressed: el.hasAttribute('data-pressed'), next: n });
          if (n || performance.now() - t0 > 3000) r();
          else requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      });
      return frames;
    }, next);
}

/**
 * A quick touch tap on `l` (up and click a frame after down). Whether its press was seen: in
 * the frame between down and up, or on the button itself while it is still in sight (Now
 * Playing sliding away); and how many frames until `next` shows (6 frames without one).
 */
function quickTap(l: Locator, next?: string) {
  return l.evaluate(async (el, nextId) => {
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const on = () => el.isConnected && el.checkVisibility() && el.hasAttribute('data-pressed');
    const shows = () => (nextId ? !!document.querySelector<HTMLElement>(`[data-testid="${nextId}"]`)?.checkVisibility() : false);
    const ev = { pointerType: 'touch', isPrimary: true, bubbles: true } as const;
    el.dispatchEvent(new PointerEvent('pointerdown', ev));
    await frame();
    let seen = on();
    el.dispatchEvent(new PointerEvent('pointerup', ev));
    (el as HTMLElement).click();
    let frames = 0;
    for (let shown = false; !shown && frames < (nextId ? 180 : 6); frames++) {
      await frame();
      seen ||= on();
      shown = shows();
    }
    // A few frames more: the button may still be in sight, leaving with the old screen.
    for (let i = 0; i < 3; i++) {
      await frame();
      seen ||= on();
    }
    return { seen, frames };
  }, next);
}

// These swap the screen they are on at once, which used to go before a quick tap's press
// painted: the screen now waits until the press has shown for a moment (HOLD_MS).
for (const { name, open, testid, next, music } of [
  { name: 'the Settings button', open: async (_page: Page) => undefined, testid: 'open-settings', next: 'screen-settings' },
  { name: "Settings' Back arrow", open: async (page: Page) => page.getByTestId('open-settings').click(), testid: 'settings-back', next: 'screen-home' },
  {
    name: "a genre page's Back arrow",
    open: async (page: Page) => {
      await page.getByTestId('tab-genres').click();
      await page.getByTestId('genre-grid').getByTestId('genre-tile').first().click();
    },
    testid: 'genre-back',
    next: 'genre-grid',
  },
  { name: "Search's close arrow", open: async (page: Page) => page.getByTestId('search-fab').click(), testid: 'search-close', next: 'search-fab' },
  // Pages open at once: the tile, card or result that opens one waits on its press too.
  { name: 'a genre tile', open: async (page: Page) => page.getByTestId('tab-genres').click(), testid: 'genre-tile', next: 'screen-genre' },
  { name: 'an artist tile', open: async (page: Page) => page.getByTestId('tab-artists').click(), testid: 'artist-tile', next: 'screen-artist' },
  {
    name: "a genre in Search's results",
    open: async (page: Page) => {
      await page.getByTestId('search-fab').click();
      await page.getByTestId('search-input').fill('electronik');
    },
    testid: 'search-genre',
    next: 'screen-genre',
  },
  {
    name: "an album on an artist page's Albums shelf",
    open: async (page: Page) => {
      await page.getByTestId('tab-artists').click();
      await page.getByTestId('artist-tile').first().click();
    },
    testid: 'album-card',
    next: 'screen-album',
    // The artist page falls back to the Jukebox, More by and this shelf.
    music: { noArtistPage: true },
  },
]) {
  test.describe(() => {
    if (music) test.use({ musicOptions: music });
    test(`a quick tap on ${name} shows its press for a moment, then the screen changes`, async ({ page }) => {
      await start(page);
      await open(page);
      await expect(page.getByTestId(testid).first()).toBeVisible();
      const run = await quickTapFrames(page, testid, next);
      const before = run.filter((f) => !f.next);
      expect(before.length).toBeGreaterThan(0);
      expect(before.every((f) => f.pressed)).toBe(true);
      // About HOLD_MS (80 ms) of press, then the change: seen, yet snappy. Counted in frames
      // past the hold, not ms, so a busy machine's longer frames don't fail it.
      expect(run.at(-1)!.next).toBe(true);
      expect(run.at(-1)!.t).toBeGreaterThanOrEqual(70);
      expect(run.length - 1 - run.findIndex((f) => f.t >= 80)).toBeLessThanOrEqual(2);
    });
  });
}

// These change the screen at once: their press shows anyway (from the finger going down,
// or on the button as Now Playing slides away).
for (const { name, open, testid, next } of [
  { name: 'the search button', open: async (_page: Page) => undefined, testid: 'search-fab', next: 'search-input' },
  { name: "Now Playing's genre", open: openNowPlayingOnTagged, testid: 'np-genre', next: 'screen-genre' },
  { name: "Now Playing's artist", open: openNowPlayingOnTagged, testid: 'np-artist', next: 'screen-artist' },
]) {
  test(`a quick tap on ${name} paints its press, and the screen changes at once`, async ({ page }) => {
    await start(page);
    await open(page);
    await expect(page.getByTestId(testid).first()).toBeVisible();
    const { seen, frames } = await quickTap(page.getByTestId(testid).first(), next);
    expect(seen).toBe(true);
    expect(frames).toBeLessThanOrEqual(4);
  });
}

test("Android back during Settings' press hold runs it first: nothing opens behind the back later", async ({ page }) => {
  await start(page);
  // Back comes as the document's backbutton event (Capacitor), not a key or a tap. Whatever
  // the page does with it, the screen it shows a frame later is the one it keeps.
  const [after, later] = await page.getByTestId('open-settings').evaluate(async (el) => {
    const settings = () => !!document.querySelector<HTMLElement>('[data-testid="screen-settings"]')?.checkVisibility();
    const ev = { pointerType: 'touch', isPrimary: true, bubbles: true } as const;
    el.dispatchEvent(new PointerEvent('pointerdown', ev));
    el.dispatchEvent(new PointerEvent('pointerup', ev));
    (el as HTMLElement).click();
    document.dispatchEvent(new Event('backbutton'));
    await new Promise((r) => requestAnimationFrame(r));
    const shown = settings();
    await new Promise((r) => setTimeout(r, 200));
    return [shown, settings()];
  });
  expect(later).toBe(after);
});

/** Two recent searches, and Search open on an empty field. */
async function withRecentSearches(page: Page): Promise<void> {
  await start(page);
  for (const q of ['neon', 'drive']) {
    await openSearch(page);
    await page.getByTestId('search-input').fill(q);
    await page.getByTestId('search-input').press('Enter');
    await page.getByTestId('search-close').click();
  }
  await openSearch(page);
  await page.getByTestId('search-input').fill('');
  await expect(page.getByTestId('recent-search')).toHaveCount(2);
}

const tagged = async (p: Page) => {
  await start(p);
  await openNowPlayingOnTagged(p);
};

/** Now Playing on a genre's songs, Autoplay's after them. */
const withAutoplay = async (p: Page) => {
  await start(p);
  await openGenres(p);
  await p.getByTestId('genre-tile').nth(5).click();
  await p.locator('[data-testid="genre-play-all"]:visible').click();
  await openNowPlaying(p);
};

// These restyle themselves when tapped (on, liked, chosen): the press survives that re-render.
for (const { name, open, target } of [
  { name: 'a Home genre chip', open: start, target: (p: Page) => p.getByTestId('genre-chip').first() },
  {
    name: "Search's Global mode",
    open: async (p: Page) => {
      await start(p);
      await openSearch(p);
    },
    target: (p: Page) => p.getByTestId('mode-global'),
  },
  { name: "Now Playing's shuffle", open: tagged, target: (p: Page) => p.getByTestId('np-shuffle') },
  { name: "Now Playing's repeat", open: tagged, target: (p: Page) => p.getByTestId('np-repeat') },
  { name: "Now Playing's ♥", open: tagged, target: (p: Page) => p.getByTestId('np-like') },
  {
    name: 'a theme in Settings',
    open: async (p: Page) => {
      await start(p);
      await p.getByTestId('open-settings').click();
    },
    target: (p: Page) => p.getByTestId('theme-light'),
  },
  {
    name: 'a switch in Settings',
    open: async (p: Page) => {
      await start(p);
      await p.getByTestId('open-settings').click();
    },
    target: (p: Page) => p.getByTestId('nsfw-toggle'),
  },
]) {
  test(`a quick tap on ${name} paints its press though the tap restyles it`, async ({ page }) => {
    await open(page);
    await expect(target(page)).toBeVisible();
    expect((await quickTap(target(page))).seen).toBe(true);
  });
}

// These are taken away by their own tap (a row that moves or goes, a panel that replaces
// them, a list that empties): the press shows for a moment first (afterPress).
const upNextRow = (p: Page, n: number) => p.getByTestId('upnext-row').nth(n);
for (const { name, open, target } of [
  { name: "Up next's ✕", open: tagged, target: (p: Page) => upNextRow(p, 1).getByTestId('upnext-remove') },
  { name: "Autoplay's [Turn off]", open: withAutoplay, target: (p: Page) => p.getByTestId('upnext-autoplay-off') },
  {
    name: "Autoplay's [Turn on]",
    open: async (p: Page) => {
      await withAutoplay(p);
      await p.getByTestId('upnext-autoplay-off').click();
      await toListEnd(p);
    },
    target: (p: Page) => p.getByTestId('upnext-autoplay-on'),
  },
  { name: 'an Up next row (plays it)', open: tagged, target: (p: Page) => upNextRow(p, 1).locator('.row-main') },
  { name: 'the art (opens the lyrics)', open: tagged, target: (p: Page) => p.getByTestId('np-art') },
  { name: 'a recent search', open: withRecentSearches, target: (p: Page) => p.getByTestId('recent-search').first() },
  { name: '[Clear all] in recent searches', open: withRecentSearches, target: (p: Page) => p.getByTestId('recent-clear') },
  { name: "a recent search's ✕", open: withRecentSearches, target: (p: Page) => p.getByTestId('recent-search-remove').first() },
  {
    name: "the search field's ✕",
    open: async (p: Page) => {
      await start(p);
      await openSearch(p);
      await p.getByTestId('search-input').fill('neon');
    },
    target: (p: Page) => p.getByTestId('search-clear'),
  },
  {
    name: '"Search Global" under no results',
    open: async (p: Page) => {
      await start(p);
      await openSearch(p);
      await p.getByTestId('search-input').fill('zzqqxx');
    },
    target: (p: Page) => p.getByTestId('search-bridge'),
  },
  {
    name: "empty Liked's Browse the Jukebox",
    open: async (p: Page) => {
      await start(p);
      await openLibrary(p, 'liked');
    },
    target: (p: Page) => p.getByRole('button', { name: 'Browse the Jukebox' }),
  },
]) {
  test(`a quick tap on ${name} paints its press before it goes`, async ({ page }) => {
    await open(page);
    await expect(target(page)).toBeVisible();
    expect((await quickTap(target(page))).seen).toBe(true);
  });
}

test('a quick tap on Retry loading more paints its press before the spinner takes its place', async ({ page, backend }) => {
  await start(page);
  backend.failPages = true;
  const home = page.getByTestId('screen-home');
  const retry = home.getByRole('button', { name: 'Retry loading more' });
  await expect
    .poll(async () => {
      await home.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      return retry.isVisible();
    })
    .toBe(true);
  expect((await quickTap(retry)).seen).toBe(true);
});

test('reduced motion keeps the press: it is a change of colour, not motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page);
  const run = await quickTapFrames(page, 'open-settings', 'screen-settings');
  const before = run.filter((f) => !f.next);
  expect(before.length).toBeGreaterThan(0);
  expect(before.every((f) => f.pressed)).toBe(true);
});

/** Touch down and up on `testid` (no click); the press (`data-pressed`) timeline in ms. */
function pressTimeline(page: Page, testid: string, holdMs: number, scroll = false) {
  return page
    .getByTestId(testid)
    .first()
    .evaluate(
      async (el, [hold, scrollIt]) => {
        const ev = { pointerType: 'touch', isPrimary: true, bubbles: true } as const;
        const seen: { t: number; on: boolean }[] = [];
        const t0 = performance.now();
        const watch = () => seen.push({ t: performance.now() - t0, on: el.hasAttribute('data-pressed') });
        el.dispatchEvent(new PointerEvent('pointerdown', ev));
        watch();
        if (scrollIt) el.closest('.screen')!.dispatchEvent(new Event('scroll'));
        await new Promise((r) => setTimeout(r, hold as number));
        watch();
        el.dispatchEvent(new PointerEvent('pointerup', ev));
        watch();
        const until = performance.now() + 400;
        while (performance.now() < until) {
          await new Promise((r) => requestAnimationFrame(r));
          watch();
        }
        return seen;
      },
      [holdMs, scroll] as const,
    );
}

test('a control outside a list shows its press at once, and keeps it about 100 ms after a quick tap', async ({ page }) => {
  await start(page);
  const seen = await pressTimeline(page, 'search-fab', 10);
  expect(seen[0].on).toBe(true);
  const off = seen.findIndex((s, i) => i > 2 && !s.on);
  expect(seen[off].t).toBeGreaterThanOrEqual(90);
  // Then it goes within a frame or two (frames, not ms: a busy machine's are longer).
  expect(off - seen.findIndex((s, i) => i > 2 && s.t >= 100)).toBeLessThanOrEqual(2);
});

test('in a list, a touch waits the tap timeout before pressing, a quick tap shows as it lifts, and a scroll cancels it', async ({ page }) => {
  await start(page);
  // Down, and not yet pressed: it may be the start of a scroll.
  const quick = await pressTimeline(page, 'track-play', 20);
  expect(quick[0].on).toBe(false);
  // Lifted quickly: pressed then, for about 100 ms.
  expect(quick[2].on).toBe(true);
  expect(quick.at(-1)!.on).toBe(false);
  // Held: pressed after the timeout.
  const held = await pressTimeline(page, 'track-play', 160);
  expect(held[1].on).toBe(true);
  // A scroll before the timeout: never pressed.
  const scrolled = await pressTimeline(page, 'track-play', 160, true);
  expect(scrolled.every((s) => !s.on)).toBe(true);
});

test("a pressed See all keeps its text visible (it inverted to the text's own colour)", async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-artists').click();
  await page.getByTestId('artist-tile').first().click();
  const all = page.getByTestId('artist-albums').getByTestId('see-all');
  await expect(all).toBeVisible();
  // Held down (:active), as a slow press shows it.
  const cdp = await page.context().newCDPSession(page);
  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-testid="artist-albums"] [data-testid="see-all"]' });
  await cdp.send('CSS.enable');
  await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] });
  const [fg, bg] = await all.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
  expect(fg).not.toBe(bg);
});

test('pressed text buttons keep the rounded corners of the rest of the UI', async ({ page }) => {
  await start(page);
  const radius = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--radius').trim());
  expect(radius).not.toBe('');
  const pressedRadius = (l: Locator) =>
    l.evaluate((el) => {
      el.setAttribute('data-pressed', '');
      return getComputedStyle(el).borderTopLeftRadius;
    });
  // A text button (See all), and signed out, [Show] beside the password.
  await page.getByTestId('tab-artists').click();
  await page.getByTestId('artist-tile').first().click();
  const all = page.getByTestId('artist-albums').getByTestId('see-all');
  await expect(all).toBeVisible();
  expect(await pressedRadius(all)).toBe(radius);
  await page.getByTestId('tab-home').click();
  await page.getByTestId('open-settings').click();
  await page.getByTestId('signout').click();
  await page.getByTestId('confirm-ok').click();
  await page.getByTestId('signin-open').click();
  expect(await pressedRadius(page.getByTestId('signin-reveal'))).toBe(radius);
});

test('the tab bar shows no press, the current tab included: it stays as it always was', async ({ page }) => {
  await start(page);
  const look = (testid: string) =>
    page.getByTestId(testid).evaluate((el) => {
      const read = () => ['backgroundColor', 'color', 'opacity'].map((k) => getComputedStyle(el)[k as 'color']).join('|');
      const before = read();
      el.setAttribute('data-pressed', '');
      const pressed = read();
      el.removeAttribute('data-pressed');
      return [before, pressed];
    });
  for (const testid of ['tab-home', 'tab-genres']) {
    const [before, pressed] = await look(testid);
    expect(pressed, testid).toBe(before);
  }
});

test("a pressed Undo shows its press inside the toast's frame, not to its edge", async ({ page }) => {
  await start(page);
  await page.evaluate(() => window.__cyberjukeToast('Removed', 10_000, { label: 'Undo', run: () => {} }));
  const undo = page.getByTestId('toast-action');
  await expect(undo).toBeVisible();
  const r = await undo.evaluate((el) => {
    el.setAttribute('data-pressed', '');
    const cs = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    const t = el.closest('.toast')!.getBoundingClientRect();
    // The area the press colour paints: the button, less its border where the background stops there.
    const inset = cs.backgroundClip === 'border-box' ? 0 : parseFloat(cs.borderTopWidth);
    return {
      top: b.top + inset - t.top,
      right: t.right - (b.right - inset),
      bottom: t.bottom - (b.bottom - inset),
      height: b.height,
      round: parseFloat(cs.borderTopRightRadius) - inset,
    };
  });
  expect(r.top).toBeGreaterThanOrEqual(3);
  expect(r.right).toBeGreaterThanOrEqual(3);
  expect(r.bottom).toBeGreaterThanOrEqual(3);
  expect(r.round).toBeGreaterThan(0);
  // Still a full-size target.
  expect(r.height).toBeGreaterThanOrEqual(48);
});

test('Search starts a new query at the top, not where the last list was scrolled to', async ({ page }) => {
  await start(page);
  await page.getByTestId('search-fab').click();
  const top = page.locator('.tab-pane.on .page.top');
  const screen = top.locator('.screen');
  await expect(top.getByTestId('track-row').first()).toBeVisible();
  await screen.evaluate((el) => (el.scrollTop = 1200));
  await page.getByTestId('search-input').fill('the');
  await expect(page.getByTestId('search-results')).toBeVisible();
  await expect.poll(() => screen.evaluate((el) => el.scrollTop)).toBe(0);
});

test('a quick tap right after another lets the first one go back up', async ({ page }) => {
  await start(page);
  const still = await page.evaluate(async () => {
    const [a, b] = [document.querySelector('[data-testid="tab-genres"]')!, document.querySelector('[data-testid="tab-artists"]')!];
    const ev = { pointerType: 'mouse', button: 0, isPrimary: true, bubbles: true } as const;
    for (const el of [a, b]) {
      el.dispatchEvent(new PointerEvent('pointerdown', ev));
      el.dispatchEvent(new PointerEvent('pointerup', ev));
    }
    await new Promise((r) => setTimeout(r, 300));
    return [a, b].filter((el) => el.hasAttribute('data-pressed')).length;
  });
  expect(still).toBe(0);
});

/** The background of `held` while it is pressed, of the chosen option beside it, and of `held` at rest. */
async function heldVsChosen(held: Locator, chosen: Locator) {
  const bg = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
  const rest = await bg(held);
  await held.evaluate((el) => el.setAttribute('data-pressed', ''));
  const pressed = await bg(held);
  await held.evaluate((el) => el.removeAttribute('data-pressed'));
  return { pressed, chosen: await bg(chosen), rest };
}

test('a held choice is tinted, never filled like the chosen one: chips and the Settings switches', async ({ page }) => {
  await start(page);
  const chips = page.locator('.chips').first();
  const chip = await heldVsChosen(chips.locator('.chip:not(.on)').first(), chips.locator('.chip.on'));
  expect(chip.pressed).not.toBe(chip.chosen);
  expect(chip.pressed).not.toBe(chip.rest);
  await openSettings(page);
  const quality = page.getByTestId('quality-low').locator('xpath=..');
  const seg = await heldVsChosen(quality.locator('button:not(.on)').first(), quality.locator('button.on'));
  expect(seg.pressed).not.toBe(seg.chosen);
  expect(seg.pressed).not.toBe(seg.rest);
});

test('a held Shuffle is tinted like a held choice and keeps its push; Play keeps just its push', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('tab-artists').click();
  await page.getByTestId('artist-grid').getByTestId('artist-tile').first().click();
  const shuffle = page.getByTestId('artist-jukebox-shuffle');
  await expect(shuffle).toBeVisible();
  const style = (l: Locator) => l.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, t: getComputedStyle(el).transform }));
  const tint = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.background = 'var(--press-choice)';
    document.body.append(probe);
    const c = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return c;
  });
  const rest = await style(shuffle);
  await shuffle.evaluate((el) => el.setAttribute('data-pressed', ''));
  const held = await style(shuffle);
  expect(held.bg).toBe(tint);
  expect(held.bg).not.toBe(rest.bg);
  expect(held.t).toBe('matrix(1, 0, 0, 1, 2, 2)');
  // Play, already filled, keeps its colour and its push.
  const play = page.getByTestId('artist-jukebox-play');
  const playRest = await style(play);
  await play.evaluate((el) => el.setAttribute('data-pressed', ''));
  const playHeld = await style(play);
  expect(playHeld.bg).toBe(playRest.bg);
  expect(playHeld.t).toBe('matrix(1, 0, 0, 1, 2, 2)');
});

test("a fold's heading lights up and glows under the finger: a list's in Up next, and Settings' own", async ({ page }) => {
  await start(page);
  const lights = async (fold: Locator) => {
    await expect(fold).toHaveCSS('text-shadow', 'none');
    expect((await quickTap(fold)).seen).toBe(true);
    // Held, to read it.
    const [color, title] = await fold.evaluate((el) => {
      el.setAttribute('data-pressed', '');
      const probe = el.appendChild(document.createElement('i'));
      probe.style.color = 'var(--color-title)';
      const colours = [getComputedStyle(el).color, getComputedStyle(probe).color];
      probe.remove();
      return colours;
    });
    expect(color).toBe(title);
    await expect(fold).toHaveCSS('text-shadow', /8px/);
  };
  await openSettings(page);
  await lights(page.locator('.prose summary').first());
  await page.getByTestId('settings-back').click();
  await playAndOpen(page);
  await lights(page.getByTestId('upnext-fold').first());
});

test("a quick tap on a list's heading lights it before the list folds, for as long as any other press, without a fade", async ({ page }) => {
  await start(page);
  await playAndOpen(page);
  const fold = page.getByTestId('upnext-fold').first();
  await fold.scrollIntoViewIfNeeded();
  await fold.evaluate((el) => {
    const w = window as unknown as { __seen: { t: number; look: string; open: boolean }[] };
    w.__seen = [];
    const t0 = performance.now();
    const look = () => {
      const c = getComputedStyle(el);
      w.__seen.push({ t: performance.now() - t0, look: `${c.color} ${c.textShadow}`, open: el.getAttribute('aria-expanded') === 'true' });
      if (performance.now() - t0 < 1500) requestAnimationFrame(look);
    };
    look();
  });
  await touchTap(page, fold);
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await page.waitForTimeout(1200);
  const seen = await page.evaluate(() => (window as unknown as { __seen: { t: number; look: string; open: boolean }[] }).__seen);
  const lit = seen.filter((s) => s.look !== seen[0].look);
  // Lit while the list still stands, as [Clear] and the rows are: not in the same moment as everything moves.
  expect(lit.filter((s) => s.open).length).toBeGreaterThanOrEqual(2);
  // One look, then back: no fade, and no longer than the others (100 ms; more on a busy machine).
  expect(new Set(lit.map((s) => s.look)).size).toBe(1);
  expect(lit.at(-1)!.t - lit[0].t).toBeLessThanOrEqual(250);
});
