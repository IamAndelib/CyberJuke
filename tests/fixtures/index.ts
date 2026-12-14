/**
 * The shared Playwright fixture. Every test gets, by default:
 * - the fake Cyberspace API (a synthetic Jukebox, and the login): `backend`, configured with `test.use({ backendOptions })`;
 * - the fake JukeMusic plugin (Global search, artist pages, lyrics):
 *   `test.use({ musicOptions })`, or `musicOptions: false` for none;
 * - stand-ins for YouTube thumbnails and the IFrame player, and for Jukebox MP3s on
 *   latex.gg with their covers;
 * - with `test.use({ localOptions })`, a fake JukeLocal: folders, songs, the picker (./local);
 * - no handover grace: a lost connection counts as offline at once;
 * - `window.__cyberjukeVisibility(state)` to fake the page going to the background and back;
 * - checks after the test: no CSP violation and no uncaught page error.
 * Signed in as LISTENER from the start; `test.use({ signedIn: false })` starts signed out.
 */
import { test as base, expect } from '@playwright/test';
import { stubBackend, type Backend, type BackendOptions } from './backend';
import { LISTENER } from './data';
import { stubMusic, type MusicStubOptions } from './music';
import { stubLatex } from './latex';
import { stubLocal, type LocalStubOptions } from './local';
import { stubYouTube } from './youtube';

export { expect };
export { POSTS_URL, apiJson, fakeToken, postsQuery, type PostsQuery } from './backend';
export { ATTACHMENT_ONLY_GENRE, AUTH_USER, AUTH_USER_B, BANNED_POST, LISTENER, MEMBERS_POSTS, MP3_POSTS, coverUrl, newPost } from './data';
export { FAKE_MP3_SECONDS } from './latex';
export { musicFolder, type FakeLocalFolder } from './local';

interface Options {
  backendOptions: BackendOptions;
  musicOptions: MusicStubOptions | false;
  /** A fake JukeLocal (local music), off unless a test sets it. */
  localOptions: LocalStubOptions | false;
  /** Signed in as LISTENER when the app loads. */
  signedIn: boolean;
  /** Uncaught page errors matching these are tolerated (a test that causes one on purpose). */
  allowPageErrors: RegExp[];
}

interface Fixtures {
  backend: Backend;
  /** CSP violations seen so far (the test fails if any are left at the end). */
  csp: string[];
  pageErrors: string[];
  stubs: void;
}

export const test = base.extend<Options & Fixtures>({
  backendOptions: [{}, { option: true }],
  musicOptions: [{}, { option: true }],
  localOptions: [false, { option: true }],
  signedIn: [true, { option: true }],
  allowPageErrors: [[], { option: true }],

  csp: [
    async ({ page }, use) => {
      const seen: string[] = [];
      await page.exposeFunction('__cspReport', (v: string) => seen.push(v));
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (e) => {
          (window as unknown as { __cspReport?: (v: string) => void }).__cspReport?.(
            `${e.effectiveDirective} blocked ${e.blockedURI || e.sample || '(inline)'}`,
          );
        });
      });
      page.on('console', (m) => {
        if (/Content Security Policy/i.test(m.text())) seen.push(m.text());
      });
      await use(seen);
      expect(seen, 'Content Security Policy violations').toEqual([]);
    },
    { auto: true },
  ],

  pageErrors: [
    async ({ page, allowPageErrors }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => {
        if (!allowPageErrors.some((r) => r.test(e.message))) errors.push(e.message);
      });
      await use(errors);
      expect(errors, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],

  backend: [
    async ({ page, signedIn, backendOptions }, use) => {
      if (signedIn)
        await page.addInitScript(
          (login) => (window.__cyberjukeSecure = { 'cyberspace.session': login }),
          JSON.stringify({ v: 1, uid: LISTENER.uid, name: `@${LISTENER.username}`, refreshToken: LISTENER.refreshToken }),
        );
      await use(await stubBackend(page, backendOptions));
    },
    { auto: true },
  ],

  stubs: [
    async ({ page, musicOptions, localOptions }, use) => {
      // Offline at once: the handover grace (core/network.ts) only where a test sets it.
      await page.addInitScript(() => (window.__cyberjukeOfflineGraceMs = 0));
      // The page's visibility, faked: the app follows document.visibilityState and its event.
      await page.addInitScript(() => {
        let forced: 'hidden' | 'visible' | null = null;
        const real = Object.getOwnPropertyDescriptor(Document.prototype, 'visibilityState')!.get!;
        Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => forced ?? real.call(document) });
        Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => document.visibilityState === 'hidden' });
        window.__cyberjukeVisibility = (state) => {
          forced = state;
          document.dispatchEvent(new Event('visibilitychange'));
        };
      });
      await stubYouTube(page);
      await stubLatex(page);
      if (musicOptions !== false) await stubMusic(page, musicOptions);
      if (localOptions !== false) await stubLocal(page, localOptions);
      await use();
    },
    { auto: true },
  ],
});
