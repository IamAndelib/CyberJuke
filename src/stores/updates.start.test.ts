import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real app (native): how it was installed decides whether GitHub is ever asked.
vi.mock('@capacitor/core', async (orig) => ({
  ...(await orig<object>()),
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
}));
vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));

let fetches = 0;
let fail = false;
/** The native app: how it was installed, and github.com's latest tag (counted). */
const native = (appInfo: () => Promise<{ version: string; installer?: string }>) => ({
  appInfo,
  latestTag: async () => {
    fetches++;
    if (fail) throw new Error('offline');
    return 'v9.0.0';
  },
});

beforeEach(() => {
  vi.resetModules();
  // The page coming back to the foreground (no DOM here: just the events).
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  fetches = 0;
  fail = false;
  // GitHub's API is never asked (its per-IP limit runs out on shared addresses).
  vi.stubGlobal('fetch', async () => {
    throw new Error('fetch called');
  });
});
afterEach(() => vi.unstubAllGlobals());

const flush = () => new Promise((r) => setTimeout(r, 0));
const visible = () => document.dispatchEvent(new Event('visibilitychange'));
/** Settings → Updates → Check for updates automatically, on (it is opt-in). */
const turnOn = async () => {
  const lib = await import('./library');
  lib.settings.value = { ...lib.settings.value, checkUpdates: true };
};

describe('the update check in the app', () => {
  it('is off until turned on: nothing is asked at startup or on return; Check now still asks', async () => {
    const u = await import('./updates');
    await u.startUpdates(native(async () => ({ version: '1.1.0', installer: 'com.android.vending' })));
    await flush();
    visible();
    await flush();
    expect(fetches).toBe(0);
    await u.checkForUpdates();
    expect(fetches).toBe(1);
  });

  it('never asks GitHub when F-Droid installed it: not at startup, on return, or on Check now', async () => {
    await turnOn();
    const u = await import('./updates');
    await u.startUpdates(native(async () => ({ version: '1.1.0', installer: 'org.fdroid.fdroid' })));
    await flush();
    visible();
    await u.checkForUpdates();
    expect(fetches).toBe(0);
    expect(u.app.value.fdroid).toBe(true);
  });

  it('never asks GitHub before it knows how it was installed, nor when it cannot tell', async () => {
    await turnOn();
    const u = await import('./updates');
    let answer: (v: { version: string; installer?: string }) => void = () => {};
    const started = u.startUpdates(native(() => new Promise((r) => (answer = r))));
    // Settings' Check now, while Android hasn't answered yet.
    await u.checkForUpdates();
    expect(fetches).toBe(0);
    answer({ version: '1.1.0', installer: 'com.android.vending' });
    await started;
    await flush();
    expect(fetches).toBe(1);

    vi.resetModules();
    await turnOn();
    const v = await import('./updates');
    await v.startUpdates(native(() => Promise.reject(new Error('no plugin'))));
    await flush();
    await v.checkForUpdates();
    expect(fetches).toBe(1);
    expect(v.app.value.fdroid).toBeNull();
    // Settings can say why it doesn't check.
    expect(v.installUnknown.value).toBe(true);
    expect(u.installUnknown.value).toBe(false);
  });

  it('after a failed check, returning to the app does not ask again within the hour', async () => {
    await turnOn();
    const u = await import('./updates');
    fail = true;
    await u.startUpdates(native(async () => ({ version: '1.1.0', installer: 'com.android.vending' })));
    await flush();
    expect(fetches).toBe(1);
    expect(u.checkFailed.value).toBe(true);
    visible();
    visible();
    await flush();
    expect(fetches).toBe(1);
    // Check now still asks.
    fail = false;
    await u.checkForUpdates();
    expect(fetches).toBe(2);
    expect(u.updateAvailable.value?.version).toBe('9.0.0');
  });
});
