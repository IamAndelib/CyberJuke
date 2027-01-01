import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The app's own file plugin (FilesPlugin.kt), as the page sees it. */
const plugin = { read: vi.fn(), write: vi.fn(), remove: vi.fn() };
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true }, registerPlugin: () => plugin }));
vi.mock('@capacitor/preferences', () => ({ Preferences: {} }));
const { jsonFile, textFile } = await import('./storage');

beforeEach(() => {
  plugin.read.mockReset().mockResolvedValue({ text: null });
  plugin.write.mockReset().mockResolvedValue(undefined);
  plugin.remove.mockReset().mockResolvedValue(undefined);
});

describe('files on the phone', () => {
  it('reads, writes and removes the same path', async () => {
    const f = jsonFile('data', 'liked', (raw) => raw);
    expect(await f.load()).toBeNull();
    expect(f.unreadable).toBe(false);
    await f.save([1]);
    await f.remove();
    expect(plugin.read).toHaveBeenCalledWith({ path: 'cyberjuke/liked.json' });
    expect(plugin.write).toHaveBeenCalledWith({ path: 'cyberjuke/liked.json', text: '[1]' });
    expect(plugin.remove).toHaveBeenCalledWith({ path: 'cyberjuke/liked.json' });
  });

  it('never saves over a list it could not read', async () => {
    plugin.read.mockRejectedValueOnce(new Error('FileNotFoundException'));
    const f = textFile('data', 'liked');
    expect(await f.read()).toBeNull();
    expect(f.unreadable).toBe(true);
    await f.write('[]');
    expect(plugin.write).not.toHaveBeenCalled();
  });

  it('tries a save that failed again, also with the same text', async () => {
    plugin.write.mockRejectedValueOnce(new Error('IOException'));
    const f = textFile('cache', 'lyrics');
    await f.write('{}');
    await f.write('{}');
    expect(plugin.write).toHaveBeenCalledTimes(2);
  });
});
