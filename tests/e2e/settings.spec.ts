import { expect, musicFolder, test } from '../fixtures';
import {
  cssVar,
  opened,
  openNowPlaying,
  openSettings,
  playerCalls,
  recordOpens,
  seedStorage,
  SETTINGS_KEY,
  start,
  textSize,
  waitForTracks,
  windowChrome,
} from '../helpers';

/** Settings: themes, NSFW, the new-tracks interval, the IPv4 setting and the card order. */

test('Settings opens from the icon at the top right of Home, not from the tab bar, and Back returns', async ({ page }) => {
  await start(page);
  await expect(page.getByTestId('tab-settings')).toHaveCount(0);
  const open = page.getByTestId('open-settings');
  await expect(open).toHaveAttribute('aria-label', 'Settings');
  await expect(open).toHaveText('');
  await open.click();
  await expect(page.getByTestId('screen-settings')).toBeVisible();
  // Its own screen: no tab is the current one, and there is no search button here.
  await expect(page.locator('.tabbar [aria-current]')).toHaveCount(0);
  await expect(page.locator('.tabbar .tab.on')).toHaveCount(0);
  await expect(page.getByTestId('search-fab')).toHaveCount(0);
  await page.getByTestId('settings-back').click();
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await expect(page.getByTestId('screen-settings')).toHaveCount(0);
  // Focus (TalkBack, a keyboard) is back on the button that opened it.
  await expect(open).toBeFocused();
  // Escape (Android back on the web) closes it too.
  await open.click();
  await expect(page.getByTestId('screen-settings')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('screen-home')).toBeVisible();
});

test('Settings and Home are separate: a tab leaves Settings, and Home shows Home, not Settings again', async ({ page }) => {
  await start(page);
  const settings = page.getByTestId('screen-settings');
  const home = page.getByTestId('tab-home');
  await page.getByTestId('open-settings').click();
  await expect(settings).toBeVisible();
  // Another tab, then Home: Home, with Home highlighted.
  await page.getByTestId('tab-genres').click();
  await expect(page.getByTestId('tab-genres')).toHaveAttribute('aria-current', 'page');
  await expect(settings).toHaveCount(0);
  await home.click();
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await expect(home).toHaveAttribute('aria-current', 'page');
  await expect(settings).toHaveCount(0);
  // The Home tab itself, tapped from Settings: Home.
  await page.getByTestId('open-settings').click();
  await expect(settings).toBeVisible();
  await home.click();
  await expect(page.getByTestId('screen-home')).toBeVisible();
  await expect(home).toHaveAttribute('aria-current', 'page');
  await expect(settings).toHaveCount(0);
});

test('switching theme changes the CSS variables and persists', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await cssVar(page, '--color-bg')).toBe('#000');
  expect(await cssVar(page, '--color-fg')).toBe('#efe5c0');
  await openSettings(page);
  await page.getByTestId('theme-light').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await cssVar(page, '--color-bg')).toBe('#efe5c0');
  expect(await cssVar(page, '--color-fg')).toBe('#000');
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(239, 229, 192)');
  await page.getByTestId('theme-c64').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'c64');
  expect(await cssVar(page, '--color-bg')).toBe('#2a2ab8');
  await page.getByTestId('theme-brutalist').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'brutalist');
  expect(await cssVar(page, '--color-bg')).toBe('#080810');
  expect(await cssVar(page, '--color-fg')).toBe('#c0d0e8');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'brutalist');
});

test('the window follows the theme: bar icons light on a dark theme and dark on a light one, and the theme and its background kept', async ({ page }) => {
  await start(page);
  expect(await windowChrome(page, 'bars')).toEqual(['dark']);
  expect(await windowChrome(page, 'theme')).toEqual(['dark #000']);
  await openSettings(page);
  await page.getByTestId('theme-light').click();
  await expect.poll(() => windowChrome(page, 'bars')).toEqual(['dark', 'light']);
  expect(await windowChrome(page, 'theme')).toEqual(['dark #000', 'light #efe5c0']);
  await page.getByTestId('theme-c64').click();
  await expect.poll(() => windowChrome(page, 'bars')).toEqual(['dark', 'light', 'dark']);
  expect(await windowChrome(page, 'theme')).toEqual(['dark #000', 'light #efe5c0', 'c64 #2a2ab8']);
});

test('the app icon follows the theme only when asked, and the choice is kept', async ({ page }) => {
  await start(page);
  expect(await windowChrome(page, 'icon')).toEqual(['dark']);
  await openSettings(page);
  const toggle = page.getByTestId('icon-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByTestId('icon-desc')).toHaveText('Changes when you leave the app with nothing playing.');
  // The first setting is set off from the swatches by the dashed line every card puts between its settings, as far
  // below them as that line is below a setting's text (a setting's 10px padding).
  const line = (testid: string) =>
    page
      .getByTestId(testid)
      .locator('xpath=ancestor::div[contains(@class,"setting")][1]')
      .evaluate((row) => {
        const cs = getComputedStyle(row);
        const prev = row.previousElementSibling!;
        const content = prev.classList.contains('setting') ? prev.querySelector('.setting-text')! : prev;
        return {
          style: cs.borderTopStyle,
          width: cs.borderTopWidth,
          room: Math.round(row.getBoundingClientRect().top - content.getBoundingClientRect().bottom),
        };
      });
  const other = await line('gapless-toggle');
  expect(other.style).toBe('dashed');
  expect(await line('soft-toggle')).toEqual(other);
  await page.getByTestId('theme-c64').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'c64');
  expect(await windowChrome(page, 'icon')).toEqual(['dark']);
  await toggle.click();
  await expect.poll(() => windowChrome(page, 'icon')).toEqual(['dark', 'c64']);
  await page.getByTestId('theme-light').click();
  await expect.poll(() => windowChrome(page, 'icon')).toEqual(['dark', 'c64', 'light']);
  await toggle.click();
  await expect.poll(() => windowChrome(page, 'icon')).toEqual(['dark', 'c64', 'light', 'dark']);
  await page.reload();
  await openSettings(page);
  await expect(page.getByTestId('icon-toggle')).toHaveAttribute('aria-checked', 'false');
  expect(await windowChrome(page, 'icon')).toEqual(['dark']);
});

test('Soft colours: the same theme, calmer, for the page, the previews, the window and the icon, and off again as before', async ({ page }) => {
  await start(page);
  await openSettings(page);
  const toggle = page.getByTestId('soft-toggle');
  const html = page.locator('html');
  const look = () =>
    page.evaluate(() => {
      const c = (el: Element, p: string) => getComputedStyle(el).getPropertyValue(p).trim();
      const dark = document.querySelector('[data-testid="theme-light"] .swatch-preview')!;
      return [c(document.documentElement, '--color-bg'), c(document.documentElement, '--color-fill'), c(dark, '--color-bg')];
    });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  const plain = await look();
  expect(plain[0]).toBe('#000');
  await page.getByTestId('icon-toggle').click();
  await toggle.click();
  await expect(html).toHaveAttribute('data-soft', '');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  expect(await look()).toEqual(['#1f1d19', '#e5c580', '#f3eede']);
  await expect.poll(() => windowChrome(page, 'theme')).toEqual(['dark #000', 'darksoft #1f1d19']);
  await expect.poll(() => windowChrome(page, 'icon')).toEqual(['dark', 'darksoft']);
  await page.getByTestId('theme-light').click();
  await expect.poll(() => windowChrome(page, 'theme')).toEqual(['dark #000', 'darksoft #1f1d19', 'lightsoft #f3eede']);
  await page.getByTestId('theme-dark').click();
  // Kept, and there from the first picture of the next start.
  await page.reload();
  await expect(html).toHaveAttribute('data-soft', '');
  await openSettings(page);
  await toggle.click();
  await expect(html).not.toHaveAttribute('data-soft');
  expect(await look()).toEqual(plain);
});

test('changing a setting other than the theme leaves the theme alone (no restyle)', async ({ page }) => {
  await start(page);
  await openSettings(page);
  await page.evaluate(() => {
    const w = window as unknown as { __themeWrites: number };
    w.__themeWrites = 0;
    new MutationObserver((rs) => (w.__themeWrites += rs.length)).observe(document.documentElement, { attributes: true });
  });
  await page.getByTestId('check-every-5').click();
  await expect(page.getByTestId('check-every-5')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('cache-512').click();
  await expect(page.getByTestId('cache-512')).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => (window as unknown as { __themeWrites: number }).__themeWrites)).toBe(0);
});

test('NSFW is hidden by default and the toggle persists', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  const toggle = page.getByTestId('nsfw-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await openSettings(page);
  await expect(page.getByTestId('nsfw-toggle')).toHaveAttribute('aria-checked', 'true');
});

test('"Check for new tracks" interval is a setting that persists', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  const group = page.getByTestId('check-every');
  await expect(page.getByTestId('check-every-15')).toHaveAttribute('aria-checked', 'true');
  await expect(group.getByRole('radio')).toHaveText(['5 min', '15 min', '30 min', '1 hour', 'Only when you refresh']);
  await page.getByTestId('check-every-0').click();
  await expect(page.getByTestId('check-every-0')).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await openSettings(page);
  await expect(page.getByTestId('check-every-0')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('check-every-0').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('check-every-5')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('check-every-5')).toBeFocused();
});

test('IPv4: Auto by default, sent to the player at start and on change, and kept', async ({ page }) => {
  await page.goto('/');
  const prefs = async () => (await playerCalls(page, 'setNetworkPrefs')).map((c) => c[1]);
  await expect.poll(prefs).toEqual([{ ipv4: 'auto' }]);
  await openSettings(page);
  await expect(page.getByTestId('ipv4-auto')).toHaveAttribute('aria-checked', 'true');
  // Plain words: what to do and when, no IPv6 jargon.
  const network = page
    .getByTestId('screen-settings')
    .locator('section.card')
    .filter({ has: page.locator('.card-title', { hasText: /^Network$/ }) });
  // Each choice says what it does, as Audio quality's do.
  const desc = network.locator('.setting-desc').first();
  await expect(desc).toHaveText('Switches to IPv4 by itself when tracks fail to play.');
  await expect(network).not.toContainText('IPv6');
  await page.getByTestId('ipv4-off').click();
  await expect(desc).toHaveText('Never switches to IPv4, even when tracks fail.');
  await page.getByTestId('ipv4-always').click();
  await expect(desc).toHaveText('Always uses IPv4. Try it if tracks often fail to play.');
  await expect(page.getByTestId('ipv4-always')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('ipv4-auto')).toHaveAttribute('aria-checked', 'false');
  await expect.poll(prefs).toEqual([{ ipv4: 'auto' }, { ipv4: 'off' }, { ipv4: 'always' }]);
  await page.reload();
  await expect.poll(prefs).toEqual([{ ipv4: 'always' }]);
  await openSettings(page);
  await expect(page.getByTestId('ipv4-always')).toHaveAttribute('aria-checked', 'true');
  // No native side, no status line.
  await expect(page.getByTestId('net-status')).toHaveCount(0);
});

test('Audio quality: Auto by default, three choices that say what they do, sent to the player and kept', async ({ page }) => {
  await page.goto('/');
  const sent = async () => (await playerCalls(page, 'setQuality')).map((c) => c[1]);
  await expect.poll(sent).toEqual([{ quality: 'auto' }]);
  await openSettings(page);
  const group = page.getByRole('radiogroup', { name: 'Audio quality' });
  await expect(group.getByRole('radio')).toHaveText(['Auto', 'High', 'Low']);
  await expect(page.getByTestId('quality-auto')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('quality-desc')).toHaveText('Adapts to your connection.');
  await page.getByTestId('quality-high').click();
  await expect(page.getByTestId('quality-desc')).toHaveText('Always the best audio.');
  await page.getByTestId('quality-low').click();
  await expect(page.getByTestId('quality-low')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('quality-desc')).toHaveText('Uses the least data.');
  await expect.poll(sent).toEqual([{ quality: 'auto' }, { quality: 'high' }, { quality: 'low' }]);
  await page.reload();
  await expect.poll(sent).toEqual([{ quality: 'low' }]);
  await openSettings(page);
  await expect(page.getByTestId('quality-low')).toHaveAttribute('aria-checked', 'true');
});

test('Crossfade: Off by default, four choices, sent to the player and kept', async ({ page }) => {
  await page.goto('/');
  const sent = async () => (await playerCalls(page, 'setCrossfade')).map((c) => c[1]);
  await expect.poll(sent).toEqual([{ ms: 0 }]);
  await openSettings(page);
  const group = page.getByRole('radiogroup', { name: 'Crossfade' });
  await expect(group.getByRole('radio')).toHaveText(['Off', '3 s', '6 s', '10 s']);
  await expect(group).toHaveAccessibleDescription('Blends the end of a track into the next.');
  await expect(page.getByTestId('crossfade-0')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('crossfade-6000').click();
  await expect(page.getByTestId('crossfade-6000')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('crossfade-0')).toHaveAttribute('aria-checked', 'false');
  // Arrow keys move the choice, as in the other radio groups.
  await page.getByTestId('crossfade-6000').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('crossfade-10000')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(sent).toEqual([{ ms: 0 }, { ms: 6000 }, { ms: 10000 }]);
  await page.reload();
  await expect.poll(sent).toEqual([{ ms: 10000 }]);
  await openSettings(page);
  await expect(page.getByTestId('crossfade-10000')).toHaveAttribute('aria-checked', 'true');
});

test('Gapless playback: on by default, sent to the player, kept when turned off', async ({ page }) => {
  await page.goto('/');
  const sent = async () => (await playerCalls(page, 'setGapless')).map((c) => c[1]);
  await expect.poll(sent).toEqual([{ enabled: true }]);
  await openSettings(page);
  const toggle = page.getByTestId('gapless-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(toggle).toHaveAccessibleDescription('Tracks follow each other without a pause.');
  // With a crossfade set, it says what it changes then: an album's tracks aren't faded.
  await page.getByTestId('crossfade-6000').click();
  await expect(toggle).toHaveAccessibleDescription("An album's tracks run on, without a crossfade.");
  await page.getByTestId('crossfade-0').click();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  // Off says what you get instead.
  await expect(toggle).toHaveAccessibleDescription('A short pause while the next track loads.');
  await expect.poll(sent).toEqual([{ enabled: true }, { enabled: false }]);
  // With a crossfade there is no pause: an album's tracks are faded like the others.
  await page.getByTestId('crossfade-6000').click();
  await expect(toggle).toHaveAccessibleDescription("An album's tracks crossfade too.");
  await page.reload();
  await expect.poll(sent).toEqual([{ enabled: false }]);
  await openSettings(page);
  await expect(page.getByTestId('gapless-toggle')).toHaveAttribute('aria-checked', 'false');
});

test('Normalise volume: off by default, says what it does, sent to the player, kept when on', async ({ page }) => {
  await page.goto('/');
  const sent = async () => (await playerCalls(page, 'setNormalise')).map((c) => c[1]);
  await expect.poll(sent).toEqual([{ enabled: false }]);
  await openSettings(page);
  const toggle = page.getByTestId('normalise-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle).toHaveAccessibleDescription('Tracks play at an even volume. MP3s stay as they are.');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect.poll(sent).toEqual([{ enabled: false }, { enabled: true }]);
  await page.reload();
  await expect.poll(sent).toEqual([{ enabled: true }]);
  await openSettings(page);
  await expect(page.getByTestId('normalise-toggle')).toHaveAttribute('aria-checked', 'true');
});

test('saved settings without the Gapless key keep it on', async ({ page }) => {
  await seedStorage(page, { [SETTINGS_KEY]: { theme: 'dark', showNsfw: false, quality: 'low', crossfadeMs: 6000, version: 2 } });
  await page.goto('/');
  await openSettings(page);
  await expect(page.getByTestId('gapless-toggle')).toHaveAttribute('aria-checked', 'true');
});

test('a saved unknown crossfade is Off', async ({ page }) => {
  await seedStorage(page, { [SETTINGS_KEY]: { theme: 'dark', crossfadeMs: 4000, version: 2 } });
  await page.goto('/');
  const sent = async () => (await playerCalls(page, 'setCrossfade')).map((c) => c[1]);
  await expect.poll(sent).toEqual([{ ms: 0 }]);
  await openSettings(page);
  await expect(page.getByTestId('crossfade-0')).toHaveAttribute('aria-checked', 'true');
});

test('a saved High (the old default) becomes Auto; a saved Low stays', async ({ page }) => {
  await seedStorage(page, { [SETTINGS_KEY]: { theme: 'dark', showNsfw: false, quality: 'high' } });
  await page.goto('/');
  await openSettings(page);
  await expect(page.getByTestId('quality-auto')).toHaveAttribute('aria-checked', 'true');
  await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ theme: 'dark', showNsfw: false, quality: 'low' })), SETTINGS_KEY);
  await page.reload();
  await openSettings(page);
  await expect(page.getByTestId('quality-low')).toHaveAttribute('aria-checked', 'true');
});

test('the connection line shows how YouTube is reached, for bug reports', async ({ page }) => {
  await page.addInitScript(() => {
    window.__cyberjukeNetStatus = {
      family: 'IPv4',
      ipv4: 'auto',
      autoIpv4: true,
      lastLimit: { at: Date.now() - 60_000, reason: 'BOT_CHECK', surface: 'playback' },
    };
  });
  await page.goto('/');
  await openSettings(page);
  const line = page.getByTestId('net-status');
  await expect(line).toContainText('Connection: IPv4 (switched by Auto) · last limit ');
  await expect(line).toContainText(', bot check');
  // Selectable, so it can be copied into an issue.
  expect(await line.evaluate((el) => getComputedStyle(el).userSelect)).toBe('text');
});

test('the connection line is fresh each time Settings is shown (Auto may switch without a block)', async ({ page }) => {
  await page.addInitScript(() => {
    window.__cyberjukeNetStatus = { ipv4: 'auto', autoIpv4: false };
  });
  await page.goto('/');
  await openSettings(page);
  await expect(page.getByTestId('net-status')).toHaveText('Connection: not used yet · no limits so far');
  await page.getByTestId('tab-home').click();
  await page.evaluate(() => {
    window.__cyberjukeNetStatus = { family: 'IPv6', ipv4: 'auto', autoIpv4: true };
  });
  await openSettings(page);
  await expect(page.getByTestId('net-status')).toHaveText('Connection: IPv4 (switched by Auto) · no limits so far');
});

test('Account is the first card; How it works says what is read', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  const settings = page.getByTestId('screen-settings');
  // Small groups, each about one thing.
  await expect(settings.locator('.card-title')).toHaveText([
    'Account',
    'Theme',
    'Playback',
    'Content',
    'Storage',
    'Network',
    'Updates',
    'About',
    'Support',
    'Licenses',
    'Source code',
  ]);
  const card = (title: string) => settings.locator('section.card').filter({ has: page.locator('.card-title', { hasText: new RegExp(`^${title}$`) }) });
  await expect(card('Playback').locator('.setting-name')).toHaveText(['Audio quality', 'Autoplay', 'Gapless playback', 'Crossfade', 'Normalise volume']);
  await expect(card('Content').locator('.setting-name')).toHaveText(['Show NSFW tracks', 'Check for new tracks']);
  await expect(card('Storage').locator('.setting-name')).toHaveText(['Audio cache', 'Save liked tracks on mobile data']);
  await expect(card('Network').locator('.setting-name')).toHaveText(['IPv4']);
  const account = page.getByTestId('account');
  expect((await account.boundingBox())!.y).toBeLessThan((await page.getByTestId('theme-picker').boundingBox())!.y);
  await expect(account).toContainText('Plays the Jukebox, members-only tracks included.');
  // About is one line, with How it works and Credits folded away until opened.
  const about = page.getByTestId('about');
  await expect(about).toContainText('unofficial player for the Cyberspace Jukebox');
  await expect(about.getByText('read from Cyberspace with your account')).toBeHidden();
  await expect(about.getByTestId('about-signal')).toBeHidden();
  // Their [+] and [-] are for the eye; a screen reader hears whether they are open.
  await expect(about.getByTestId('about-how').locator('summary')).toHaveAccessibleName('How it works');
  await expect(about.getByTestId('about-credits').locator('summary')).toHaveAccessibleName('Credits');
  await about.getByTestId('about-how').locator('summary').click();
  await expect(about.getByText('read from Cyberspace with your account')).toBeVisible();
  await about.getByTestId('about-credits').locator('summary').click();
  await expect(about.getByTestId('about-signal')).toContainText('SIGNAL by hyphen8d');
  await expect(about.getByTestId('about-musicbrainz')).toContainText('MusicBrainz, ListenBrainz');
});

test('About credits everyone the app builds on, with a link that opens', async ({ page }) => {
  await recordOpens(page);
  await page.goto('/');
  await openSettings(page);
  const credits = page.getByTestId('about-credits');
  await credits.locator('summary').click();
  await expect(credits.getByRole('link')).toHaveText([
    '@genghis_khan',
    'NewPipeExtractor',
    'Metrolist',
    'InnerTune',
    'SIGNAL by hyphen8d',
    'LRCLIB',
    'latex.gg',
    'MusicBrainz',
    'ListenBrainz',
  ]);
  await expect(credits).toContainText('Lyrics: LRCLIB, LyricFind');
  // Each opens: a link whose site links.ts doesn't know does nothing.
  const links = await credits.getByRole('link').all();
  for (const link of links) await link.click();
  expect(await opened(page)).toEqual(await Promise.all(links.map((l) => l.getAttribute('href'))));
});

test('Source code: the last card links to the repository and its latest release', async ({ page }) => {
  await recordOpens(page);
  await page.goto('/');
  await openSettings(page);
  const card = page.getByTestId('source-code');
  await card.scrollIntoViewIfNeeded();
  // The very last card on the page.
  expect(await page.getByTestId('screen-settings').locator('section.card').last().getAttribute('data-testid')).toBe('source-code');
  await card.getByTestId('source-repo').getByRole('link').click();
  await card.getByTestId('source-releases').getByRole('link').click();
  expect(await opened(page)).toEqual(['https://github.com/IamAndelib/CyberJuke', 'https://github.com/IamAndelib/CyberJuke/releases/latest']);
});

test('Support: Buy me a coffee, right after About, opens the Ko-fi page in the browser', async ({ page }) => {
  await recordOpens(page);
  await page.goto('/');
  await openSettings(page);
  const cards = await page
    .getByTestId('screen-settings')
    .locator('section.card')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  expect(cards[cards.indexOf('about') + 1]).toBe('support');
  const button = page.getByTestId('support').getByRole('button', { name: 'Buy me a coffee' });
  await button.scrollIntoViewIfNeeded();
  await button.click();
  expect(await opened(page)).toEqual(['https://ko-fi.com/iamandelib']);
});

test('Licenses: every bundled library is listed and the full texts open in the app', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  await page.getByText('Libraries', { exact: true }).click();
  for (const name of [
    'NewPipeExtractor',
    'Media3',
    'OkHttp',
    'Kotlin',
    'kotlinx.coroutines',
    'Apache Cordova',
    'Rhino',
    'jsoup',
    'Protocol Buffers',
    'desugar_jdk_libs',
    'MusicBrainz and ListenBrainz data (CC0)',
  ]) {
    await expect(page.getByTestId('libraries')).toContainText(name);
  }
  await page.getByTestId('license-texts').locator('summary').click();
  const text = page.getByTestId('license-texts').locator('pre');
  for (const t of [
    'Apache License',
    'Mozilla Public License Version 2.0',
    'GNU GENERAL PUBLIC LICENSE',
    'Version 3, 29 June 2007',
    'CLASSPATH',
    'Copyright (c) 2015-present Jason Miller',
    'Copyright 2008 Google Inc.',
    'MusicBrainz and ListenBrainz  CC0-1.0',
  ]) {
    await expect(text).toContainText(t);
  }
});

test('Updates: Check now finds a newer release (banner, dot on the Settings button), or says it is up to date, or that it could not check', async ({
  page,
}) => {
  // JukePlayer.latestRelease's tag (github.com's /releases/latest redirect), or its failure.
  let answer: string | Error = 'v99.0.0';
  await page.exposeFunction('__cyberjukeLatestTag', () => {
    if (answer instanceof Error) throw answer;
    return answer;
  });
  await start(page);
  await openSettings(page);
  const card = page.getByTestId('updates');
  // Opt-in: off until turned on, so nothing has asked GitHub.
  await expect(card.getByTestId('updates-auto')).toHaveAttribute('aria-checked', 'false');
  await expect(card).toContainText('Checks once a day.');
  await expect(card.getByTestId('updates-status')).toHaveText('Not checked yet.');
  await expect(page.getByTestId('settings-update-dot')).toHaveCount(0);

  await card.getByTestId('updates-check').click();
  await expect(card.getByTestId('updates-status')).toHaveText('CyberJuke v99.0.0 is available.');
  // A heading: no period.
  await expect(page.getByTestId('update-banner').locator('.setting-name')).toHaveText('CyberJuke v99.0.0 is available');
  await expect(page.getByTestId('update-banner').locator('.setting-desc')).toHaveText(/^You have v\d+\.\d+\.\d+\.$/);
  await expect(page.getByTestId('update-download')).toBeVisible();
  // The dot is on Home's Settings button.
  await page.getByTestId('settings-back').click();
  await expect(page.getByTestId('settings-update-dot')).toBeVisible();
  await expect(page.getByTestId('open-settings')).toHaveAttribute('aria-label', 'Settings (update available)');
  // Remembered: still shown after a restart, without asking again.
  await page.reload();
  await waitForTracks(page);
  await expect(page.getByTestId('settings-update-dot')).toBeVisible();

  // The latest release is not newer than this version: up to date, no banner, no dot.
  // (While an update is shown, Download replaces Check now: start afresh.)
  answer = 'v0.0.1';
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitForTracks(page);
  await openSettings(page);
  await page.getByTestId('updates').getByTestId('updates-check').click();
  await expect(page.getByTestId('updates-status')).toHaveText(/^Up to date \(v\d+\.\d+\.\d+\)\. Checked \S+ \S+, \d{1,2}:\d{2}( [AP]M)?\.$/);
  await expect(page.getByTestId('update-banner')).toHaveCount(0);
  await expect(page.getByTestId('settings-update-dot')).toHaveCount(0);

  // GitHub unreachable: says so; nothing else changes.
  answer = new Error('HTTP 503, no release tag');
  await page.getByTestId('updates').getByTestId('updates-check').click();
  await expect(page.getByTestId('updates-status')).toHaveText("Couldn't check. Try again later.");
});

test('Updates: the automatic check is off until turned on, and stays as set', async ({ page }) => {
  await start(page);
  await openSettings(page);
  const auto = page.getByTestId('updates-auto');
  await expect(auto).toHaveAttribute('aria-checked', 'false');
  await auto.click();
  await expect(auto).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await waitForTracks(page);
  await openSettings(page);
  await expect(page.getByTestId('updates-auto')).toHaveAttribute('aria-checked', 'true');
});

test('radio groups and the Library tabs are one Tab stop each, worked with the arrow keys', async ({ page }) => {
  await start(page);
  await openSettings(page);
  await page.getByTestId('quality-auto').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('quality-high')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('quality-high')).toBeFocused();
  await expect(page.getByTestId('quality-auto')).toHaveAttribute('tabindex', '-1');
  await page.getByTestId('ipv4-auto').focus();
  await page.keyboard.press('End');
  await expect(page.locator('[data-testid^="ipv4-"]').last()).toHaveAttribute('aria-checked', 'true');
  // Library's lists are plain buttons, one per row: Enter opens one.
  await page.getByTestId('tab-library').click();
  await page.getByTestId('lib-recent').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('screen-recent')).toBeVisible();
});

// The waiting action runs before a tap that follows it, so it acts on the screen it was tapped on.
test('a quick Back and then at once a tab: the page is closed, on its own tab', async ({ page }) => {
  await start(page);
  await page.getByTestId('tab-genres').click();
  await page.getByTestId('genre-grid').getByTestId('genre-tile').first().click();
  await expect(page.getByTestId('genre-back')).toBeVisible();
  await page.getByTestId('genre-back').click();
  await page.getByTestId('tab-home').click();
  await page.getByTestId('tab-genres').click();
  await expect(page.getByTestId('genre-grid')).toBeVisible();
  await expect(page.getByTestId('genre-back')).toBeHidden();
});

test("a quick Back on Settings and then at once Radio: Radio stays, it doesn't jump to Home", async ({ page }) => {
  await start(page);
  await openSettings(page);
  await page.getByTestId('settings-back').click();
  await page.getByTestId('tab-radio').click();
  await page.waitForTimeout(300);
  await expect(page.getByTestId('screen-radio')).toBeVisible();
  await expect(page.getByTestId('tab-radio')).toHaveAttribute('aria-current', 'page');
});

test('a click with no press (keyboard, TalkBack) opens Settings at once', async ({ page }) => {
  await start(page);
  const frames = await page.getByTestId('open-settings').evaluate(async (el) => {
    (el as HTMLElement).click();
    let n = 0;
    await new Promise<void>((r) => {
      const f = () => {
        n++;
        if (document.querySelector('[data-testid="screen-settings"]') || n > 60) r();
        else requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
    return n;
  });
  expect(frames).toBe(1);
  await page.keyboard.press('Escape');
  await page.getByTestId('open-settings').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('screen-settings')).toBeVisible();
});

test.describe('signed out', () => {
  test.use({ signedIn: false });

  test('a focused switch segment shows its ring inside, where the frame does not clip it; text fields have a border you can see', async ({ page }) => {
    await page.goto('/');
    await openSettings(page);
    const seg = page.locator('.seg-grid button.on').first();
    // As with a keyboard: a key first, so the focus shows its ring.
    await page.keyboard.press('Shift');
    await seg.focus();
    expect(await seg.evaluate((el) => el.matches(':focus-visible') && parseFloat(getComputedStyle(el).outlineOffset) < 0)).toBe(true);
    // The field's border is the dim text colour (readable), not the faint border colour.
    await page.getByTestId('signin-open').click();
    // Unfocused: the form opens with focus in the email field, once it has, take it away.
    await expect(page.getByTestId('signin-email')).toBeFocused();
    await page.getByTestId('signin-email').blur();
    const [border, dim] = await page
      .locator('.field-input')
      .first()
      .evaluate((el) => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--color-fg-dim)';
        document.body.append(probe);
        const dim = getComputedStyle(probe).color;
        probe.remove();
        return [getComputedStyle(el).borderTopColor, dim];
      });
    expect(border).toBe(dim);
  });
});

test('headings start with "//", not ">"; in Up next with [-] where they fold', async ({ page }) => {
  await start(page);
  const before = (sel: string) =>
    page
      .locator(sel)
      .first()
      .evaluate((el) => getComputedStyle(el, '::before').content);
  await page.getByTestId('tab-library').click();
  await expect(page.locator('.section-title').first()).toBeVisible();
  // Shown, but with empty alt text: a screen reader says "Playlists", not "slash slash Playlists".
  expect(await before('.section-title')).toBe('"// " / ""');
  await expect(page.locator('.section-title').first()).toHaveAccessibleName('Playlists');
  await openSettings(page);
  expect(await before('.card-title')).toBe('"// " / ""');
  await expect(page.locator('.card-title').first()).toHaveAccessibleName('Account');
  // Up next's labels in their type; the list's folds, so [-] is in its place there, as silent.
  await page.getByTestId('tab-home').click();
  await page.getByTestId('track-play').first().click();
  await openNowPlaying(page);
  await expect(page.locator('.upnext-label').first()).toBeVisible();
  expect(await before('.upnext-label .disclosure')).toBe('"[-]" / ""');
});

test.describe('with local music on', () => {
  test.use({ signedIn: false, localOptions: { folders: [musicFolder()] } });
  test('Settings buttons follow one width rule: a primary action fills its card, an outlined one keeps its own width at the left', async ({ page }) => {
    await seedStorage(page, { [SETTINGS_KEY]: { theme: 'dark', localMusic: true, version: 3 } });
    await page.goto('/');
    await openSettings(page);
    /** Whether the button is stretched to its card's content box (not just as wide as its label), and starts at its left. */
    const fit = (testid: string) =>
      page.getByTestId(testid).evaluate((el) => {
        const card = el.closest('.card')!;
        const c = getComputedStyle(card);
        const r = card.getBoundingClientRect();
        const left = r.left + parseFloat(c.paddingLeft) + parseFloat(c.borderLeftWidth);
        const width = r.width - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) - parseFloat(c.borderLeftWidth) - parseFloat(c.borderRightWidth);
        const b = el.getBoundingClientRect();
        (el as HTMLElement).style.width = 'max-content';
        const label = el.getBoundingClientRect().width;
        (el as HTMLElement).style.width = '';
        return { stretched: Math.abs(b.width - width) <= 1 && label < width - 1, atLeft: Math.abs(b.left - left) <= 1 };
      });
    for (const id of ['cache-clear', 'local-add-folder', 'signin-open']) expect(await fit(id), id).toEqual({ stretched: false, atLeft: true });
    expect(await fit('support-coffee')).toEqual({ stretched: true, atLeft: true });
    await page.getByTestId('signin-open').click();
    expect(await fit('signin-submit')).toEqual({ stretched: true, atLeft: true });
  });
});

test('a switch says On and Off in sentence case, as Crossfade’s Off does', async ({ page }) => {
  await start(page);
  await openSettings(page);
  const toggle = page.getByTestId('nsfw-toggle');
  await expect(toggle.locator('.toggle-opt.off')).toHaveText('Off');
  await expect(toggle.locator('.toggle-opt.on')).toHaveText('On');
  await expect(page.getByTestId('crossfade-0')).toHaveText('Off');
  // The words as written: no CSS turns them to capitals.
  expect(await toggle.evaluate((el) => getComputedStyle(el.querySelector('.toggle-opt')!).textTransform)).toBe('none');
});

for (const width of [320, 360, 412])
  test(`at ${width} px the theme names stay clear of each other at every text size, four to a row at the usual one`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await start(page);
    await openSettings(page);
    const names = page.getByTestId('theme-picker').locator('.swatch-name');
    for (const percent of [100, 115, 130, 150, 200]) {
      await textSize(page, percent);
      const seen = await names.evaluateAll((els) =>
        els.map((el) => {
          const r = document.createRange();
          r.selectNodeContents(el);
          const b = r.getBoundingClientRect();
          return { top: Math.round(b.top), left: b.left, right: b.right };
        }),
      );
      if (percent === 100) expect(seen.filter((n) => n.top === seen[0].top)).toHaveLength(4);
      const gaps = seen.flatMap((n, i) => (i && seen[i - 1].top === n.top ? [n.left - seen[i - 1].right] : []));
      expect(Math.min(...gaps), `at ${percent}%`).toBeGreaterThanOrEqual(2);
      expect(Math.max(...seen.map((n) => n.right)), `at ${percent}%`).toBeLessThanOrEqual(width);
    }
  });
