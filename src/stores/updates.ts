/**
 * Updates: is a newer stable release out? Asks github.com which release is the latest (the
 * native app reads its /releases/latest redirect: JukePlayer.latestRelease) and compares it
 * with this install. Not GitHub's API: its 60 requests an hour per IP address run out on an
 * ISP's shared address.
 * - Automatic (Settings → Updates, off until turned on): at most once a day, when the app opens or
 *   comes back to the foreground (after a failed check, not again for an hour); offline it
 *   waits, and checks on reconnecting. "Check now" any time.
 * - Installed through F-Droid (or another F-Droid client): F-Droid brings the updates, so
 *   the app never asks GitHub. Until the app knows how it was installed, it doesn't ask
 *   either (nor if it can't tell).
 * - A newer release shows in Settings (with a link to download it) and as a dot on the
 *   Settings button at the top right of Home.
 */
import { computed, signal } from '@preact/signals';
import { Capacitor } from '@capacitor/core';
import { RELEASES_URL } from '../data/model';
import { kv, readJson, writeJson } from '../core/storage';
import { logError } from '../core/log';
import { TEST_HOOKS } from '../core/testHooks';
import { online, onReconnect } from '../core/network';
import { settings } from './library';

/** Automatic checks: at most this often. */
export const AUTO_CHECK_MS = 24 * 60 * 60 * 1000;
/** After a failed check (offline, GitHub unreachable), no automatic one for this long. */
export const RETRY_AFTER_FAILURE_MS = 60 * 60 * 1000;
const K_UPDATES = 'updates';

/** Installers that are F-Droid clients: they update the app themselves. */
const FDROID_INSTALLERS = new Set([
  'org.fdroid.fdroid',
  'org.fdroid.basic',
  'org.fdroid.fdroid.privileged',
  'com.looker.droidify',
  'com.machiav3lli.fdroid',
  'eu.bubu1.fdroidclassic',
  'nya.kitsunyan.foxydroid',
  'com.aurora.adroid',
  'org.fdroid.fdroid.debug',
]);

interface AppRelease {
  version: string;
  url: string;
}

interface Saved {
  checkedAt: number;
  latest: AppRelease | null;
}

/** "1.2.3" (a leading v, and a suffix like "-preview", are ignored); null if not one. */
export function parseVersion(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** `a` is a later version than `b` (false when either isn't a version). */
export function isNewer(a: string, b: string): boolean {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

export function isFdroidInstaller(installer: string | null | undefined): boolean {
  return installer != null && FDROID_INSTALLERS.has(installer);
}

/**
 * An automatic check is due: never checked, or the last one is a day old; but not within
 * an hour of a failed attempt (`failedAt`), nor while offline.
 */
export function autoCheckDue(checkedAt: number, now = Date.now(), failedAt = 0, online = true): boolean {
  if (!online) return false;
  if (failedAt && now >= failedAt && now - failedAt < RETRY_AFTER_FAILURE_MS) return false;
  return !checkedAt || now - checkedAt >= AUTO_CHECK_MS || now < checkedAt;
}

/** The latest release's tag as an AppRelease (a stable vX.Y.Z tag and its page), or null. */
export function releaseOf(tag: unknown): AppRelease | null {
  if (typeof tag !== 'string' || !/^v\d+\.\d+\.\d+$/.test(tag)) return null;
  return { version: tag.slice(1), url: `${RELEASES_URL}/tag/${tag}` };
}

declare global {
  interface Window {
    /** e2e: stands in for JukePlayer.latestRelease in the browser build. */
    __cyberjukeLatestTag?: () => Promise<string>;
  }
}

/** The latest release's tag: the native app's (startUpdates), or the e2e stand-in. */
let latestTag = async (): Promise<string> => {
  if (TEST_HOOKS && typeof window !== 'undefined' && window.__cyberjukeLatestTag) return window.__cyberjukeLatestTag();
  throw new Error('no release source');
};

/**
 * This install: its version, and whether F-Droid updates it (null in the app until Android
 * has said how it was installed, or if it couldn't: no request to GitHub then).
 */
export const app = signal<{ version: string; fdroid: boolean | null }>({ version: __APP_VERSION__, fdroid: Capacitor.isNativePlatform() ? null : false });
/** The last check: when, and the latest release then. */
export const lastCheck = signal<Saved>({ checkedAt: 0, latest: null });
export const checking = signal(false);
/** The last check failed (offline, GitHub unreachable): shown until the next one. */
export const checkFailed = signal(false);
/** The app couldn't tell how it was installed: no checks, and Settings says why. */
export const installUnknown = signal(false);

/** A newer release than this install is out. */
export const updateAvailable = computed<AppRelease | null>(() => {
  const r = lastCheck.value.latest;
  const a = app.value;
  return r && a.fdroid === false && isNewer(r.version, a.version) ? r : null;
});

/** When the last check failed (Date.now()), 0 after a success. */
let failedAt = 0;

/** Ask GitHub now. Resolves when done (a failure only sets `checkFailed`). */
export async function checkForUpdates(): Promise<void> {
  if (checking.peek() || app.peek().fdroid !== false) return;
  checking.value = true;
  try {
    const latest = releaseOf(await latestTag());
    if (!latest) throw new Error('no stable release tag');
    lastCheck.value = { checkedAt: Date.now(), latest };
    checkFailed.value = false;
    failedAt = 0;
    writeJson(kv, K_UPDATES, lastCheck.peek());
  } catch (e) {
    checkFailed.value = true;
    failedAt = Date.now();
    logError('update check', e);
  } finally {
    checking.value = false;
  }
}

/** Automatic check, if it's on and due (the real app only; the browser build is for tests). */
function maybeAutoCheck(): void {
  if (!Capacitor.isNativePlatform() || !settings.peek().checkUpdates) return;
  if (autoCheckDue(lastCheck.peek().checkedAt, Date.now(), failedAt, online.peek())) void checkForUpdates();
}

let started = false;

/** What the native app gives (the real app only): this install (getAppInfo) and the latest tag (latestRelease). */
interface Native {
  appInfo: () => Promise<{ version: string; installer?: string }>;
  latestTag: () => Promise<string>;
}

/**
 * Once at startup (after the library has loaded): what this install is, the saved check,
 * then the automatic checks.
 */
export async function startUpdates(native?: Native): Promise<void> {
  if (started) return;
  started = true;
  if (native) {
    latestTag = native.latestTag;
    try {
      const info = await native.appInfo();
      app.value = {
        version: info.version || __APP_VERSION__,
        fdroid: isFdroidInstaller(info.installer),
      };
    } catch (e) {
      // How it was installed is unknown: it stays so, and nothing asks GitHub.
      installUnknown.value = true;
      logError('getAppInfo', e);
    }
  }
  // A broken saved check reads as none: ask again.
  const saved = await readJson<Partial<Saved> | null>(kv, K_UPDATES, null);
  if (saved && typeof saved.checkedAt === 'number') {
    const latest = saved.latest && typeof saved.latest.version === 'string' && typeof saved.latest.url === 'string' ? saved.latest : null;
    lastCheck.value = { checkedAt: saved.checkedAt, latest };
  }
  maybeAutoCheck();
  onReconnect(maybeAutoCheck);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') maybeAutoCheck();
  });
}
