import { describe, expect, it, vi } from 'vitest';
import type { JukeLocalPlugin, LocalFolder } from '../data/local';

const prefs = new Map<string, string>();
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: async ({ key }: { key: string }) => ({ value: prefs.get(key) ?? null }),
    set: async ({ key, value }: { key: string; value: string }) => void prefs.set(key, value),
    remove: async ({ key }: { key: string }) => void prefs.delete(key),
  },
}));

/** The page's own files, never backed up. */
const files = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => files.get(k) ?? null,
  setItem: (k: string, v: string) => void files.set(k, v),
  removeItem: (k: string) => void files.delete(k),
});

// Vitest runs in Node: a bare `window` for the fake plugin to sit on.
const removed: string[] = [];
const plugin: JukeLocalPlugin = {
  folders: async () => ({
    folders: [
      { id: 'f1', name: 'Music', songs: 1, state: 'ok' },
      { id: 'f2', name: 'Albums', songs: 1, state: 'ok' },
    ],
  }),
  addFolder: async () => ({ result: 'cancelled' }),
  removeFolder: async ({ id }) => void removed.push(id),
  tracks: async () => ({
    tracks: [
      { id: 'loc:0000000000000001', title: 'One', artist: 'A', album: '', durationMs: 1, modified: 1000, folder: 'f1', cover: false },
      { id: 'loc:0000000000000002', title: 'Two', artist: 'B', album: '', durationMs: 1, modified: 2000, folder: 'f2', cover: false },
    ],
  }),
  scan: async () => undefined,
  setEnabled: async () => undefined,
  addListener: async () => ({ remove: async () => undefined }),
};
vi.stubGlobal('window', { __cyberjukeLocalStub: plugin, addEventListener: () => undefined, removeEventListener: () => undefined });

const { addFolder, newestLocal, removeFolder, localTracks, localFolderList, startLocal } = await import('./local');
const { updateSettings } = await import('./library');
const { runToastAction, toasts } = await import('./toast');

describe('Local\u2019s songs', () => {
  it('newest first goes by the file\u2019s date, the latest at the top', async () => {
    updateSettings({ localMusic: true });
    startLocal();
    await vi.waitFor(() => expect(newestLocal.value.map((x) => x.title)).toEqual(['Two', 'One']));
  });
});

const folderAt = (i: number): LocalFolder => ({ id: `f${i + 1}`, name: ['Music', 'Albums'][i]!, songs: 1, state: 'ok' });

describe('removing a folder', () => {
  it('hides it and its songs at once; Undo brings them back, and only a toast run out gives its access back', async () => {
    updateSettings({ localMusic: true });
    startLocal();
    await vi.waitFor(() => expect(localTracks.value.map((x) => x.title)).toEqual(['One', 'Two']));
    vi.useFakeTimers();
    removeFolder(localFolderList.value[1]!);
    expect(localFolderList.value.map((f) => f.name)).toEqual(['Music']);
    expect(localTracks.value.map((x) => x.title)).toEqual(['One']);
    runToastAction(toasts.value[0]!.id);
    expect(localTracks.value.map((x) => x.title)).toEqual(['One', 'Two']);
    expect(removed).toEqual([]);
    removeFolder(localFolderList.value[1]!);
    await vi.runAllTimersAsync();
    expect(removed).toEqual(['f2']);
    vi.useRealTimers();
  });

  it('chosen again while its Undo shows, it stays', async () => {
    const f = folderAt(0);
    removed.length = 0;
    vi.useFakeTimers();
    removeFolder(f);
    // Gone for good before the picker opens, not after it.
    vi.spyOn(plugin, 'addFolder').mockImplementation(async () => (expect(removed).toEqual([f.id]), { result: 'added', folder: f }));
    await addFolder();
    await vi.runAllTimersAsync();
    expect(removed).toEqual([f.id]);
    expect(localFolderList.value.map((x) => x.id)).toContain(f.id);
    vi.useRealTimers();
  });

  it('with the app closed while its Undo shows, it is gone at the next start', async () => {
    const f = folderAt(1);
    removed.length = 0;
    vi.useFakeTimers();
    removeFolder(f);
    await vi.advanceTimersByTimeAsync(100);
    vi.useRealTimers();
    // Its id is the folder's address: kept with the files that are never backed up, not in Preferences.
    expect(JSON.stringify([...prefs])).not.toContain('f2');
    // Closed here: another page starts from what is stored.
    vi.resetModules();
    const next = await import('./local');
    (await import('./library')).updateSettings({ localMusic: true });
    next.startLocal();
    await vi.waitFor(() => expect(removed).toEqual(['f2']));
    vi.resetModules();
    const after = await import('./local');
    (await import('./library')).updateSettings({ localMusic: true });
    after.startLocal();
    await vi.waitFor(() => expect(after.localTracks.value).toHaveLength(2)); // the fake still has it
    expect(removed).toEqual(['f2']);
  });
});
