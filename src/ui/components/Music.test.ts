import { describe, expect, it, vi } from 'vitest';
import type { Release } from '../../data/ytmusic';

const music = vi.hoisted(() => ({ artistPage: vi.fn(), artistReleases: vi.fn() }));
vi.mock('../../data/ytmusic', async (importOriginal) => ({ ...(await importOriginal<object>()), music }));
const { releasesLoader } = await import('../musicFeeds');

const album = (title: string): Release => ({ kind: 'album', title, url: `https://music.youtube.com/browse/${title}` });

describe('releasesLoader (See all)', () => {
  it('opened again after it loaded (its feed evicted), it reads the cache: no fresh artist page, no fresh list', async () => {
    const ref = { channelId: 'UC1', kind: 'album' as const, token: 'tok-a' };
    music.artistReleases.mockResolvedValue([album('A')]);
    expect((await releasesLoader(ref)(null)).items).toHaveLength(1);
    await releasesLoader(ref)(null);
    expect(music.artistReleases.mock.calls).toEqual([
      ['tok-a', false],
      ['tok-a', false],
    ]);
    expect(music.artistPage).not.toHaveBeenCalled();
  });

  it('after an empty list, Retry reloads the artist page and asks for the list afresh', async () => {
    music.artistReleases.mockReset();
    const ref = { channelId: 'UC2', kind: 'album' as const, token: 'tok-b' };
    music.artistReleases.mockResolvedValueOnce([]).mockResolvedValueOnce([album('B')]);
    music.artistPage.mockResolvedValue({ name: 'X', topSongs: [], releases: [], more: { albums: 'tok-b' } });
    expect((await releasesLoader(ref)(null)).items).toEqual([]);
    expect((await releasesLoader(ref)(null)).items).toHaveLength(1);
    expect(music.artistPage).toHaveBeenCalledWith('UC2', true);
    expect(music.artistReleases.mock.calls).toEqual([
      ['tok-b', false],
      ['tok-b', true],
    ]);
  });
});
