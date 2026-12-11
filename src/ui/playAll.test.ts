import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../data/model';

const calls = vi.hoisted(() => [] as string[]);
/** What plays: nothing, or a song paused at a point. */
const now = vi.hoisted(() => ({ current: null as { id: string } | null, positionMs: 0 }));
vi.mock('../player', async () => ({
  playableNow: (ts: Track[]) => ts,
  canStartPlayback: vi.fn(() => true),
  livePosition: (await import('../player/types')).livePosition,
  player: {
    state: { peek: () => ({ ...now, isPlaying: false, isBuffering: false, sampledAt: 0, durationMs: 0 }) },
    playList: vi.fn(() => {
      calls.push('list');
      return Promise.resolve();
    }),
    // A start never needs shuffle sent apart from the list.
    setShuffle: vi.fn((on: boolean) => {
      calls.push(`shuffle:${on}`);
      return new Promise(() => {});
    }),
  },
}));

const { playAll, playFrom, playWithin, startRadio, tuneStation } = await import('./playAll');
const { player, canStartPlayback } = await import('../player');
const { STATIONS, stationLabel, stationTracks } = await import('../player/radio');

const tr = (id: string) => ({ id, ytId: id.repeat(11), title: id, artist: 'X' }) as Track;
const ctx = { label: 'L', mode: 'list' } as const;

describe('playAll', () => {
  beforeEach(() => {
    calls.length = 0;
    vi.mocked(player.playList).mockClear();
  });

  it('Play starts the list in order in one call: a new queue is unshuffled (S1)', async () => {
    await playAll([tr('a'), tr('b')], { shuffle: false, ctx });
    expect(calls).toEqual(['list']);
    expect(player.playList).toHaveBeenCalledWith([tr('a'), tr('b')], 0, ctx);
  });

  it('Shuffle starts shuffled in one call (SH1)', async () => {
    const tracks = [tr('a'), tr('b'), tr('c')];
    await playAll(tracks, { shuffle: true, ctx });
    expect(calls).toEqual(['list']);
    expect(player.playList).toHaveBeenCalledWith(tracks, expect.any(Number), ctx, { shuffle: true });
  });

  it("a row tap in a feed plays that song as its radio; a station's round or Home's Shuffle plays whole (S2)", async () => {
    const tracks = [tr('a'), tr('b'), tr('c')];
    const radio = { label: 'Home · Latest', mode: 'radio' } as const;
    await playFrom(tracks, 1, radio);
    // D28: a song's radio, which keeps going only while Autoplay is on, named after the song; its rows are still the feed's.
    expect(player.playList).toHaveBeenLastCalledWith([tr('b')], 0, { label: `${tr('b').title} radio`, mode: 'song', key: 'radio:Home · Latest' });
    await playFrom(tracks, 1, ctx);
    expect(player.playList).toHaveBeenLastCalledWith(tracks, 1, ctx);
    await playAll(tracks, { shuffle: false, ctx: radio });
    expect(player.playList).toHaveBeenLastCalledWith(tracks, 0, radio);
  });
});

describe('playFrom on the song playing (tapped in another list)', () => {
  it('starts that list from it at its start, like any other row', async () => {
    const tracks = [tr('a'), tr('b'), tr('c')];
    Object.assign(now, { current: tr('b'), positionMs: 42_000 });
    try {
      await playFrom(tracks, 1, ctx);
      expect(player.playList).toHaveBeenLastCalledWith(tracks, 1, ctx);
      await playFrom(tracks, 1, { label: 'Search', mode: 'radio' });
      expect(player.playList).toHaveBeenLastCalledWith([tr('b')], 0, { label: `${tr('b').title} radio`, mode: 'song', key: 'radio:Search' });
    } finally {
      Object.assign(now, { current: null, positionMs: 0 });
    }
  });
});

describe('playWithin (a Here search hit)', () => {
  beforeEach(() => vi.mocked(player.playList).mockClear());

  it('plays the list it was found in, from that song', async () => {
    const all = [tr('a'), tr('b'), tr('c')];
    await playWithin(all, [tr('c')], 0, ctx);
    expect(player.playList).toHaveBeenLastCalledWith(all, 2, ctx);
  });

  it('a song no longer in that list plays the hits from it, not the list from its first song', async () => {
    const hits = [tr('b'), tr('x')];
    await playWithin([tr('a'), tr('b')], hits, 1, ctx);
    expect(player.playList).toHaveBeenLastCalledWith(hits, 1, ctx);
  });
});

describe('listKey', () => {
  it('tells apart lists of the same name by their key, else by mode and name', async () => {
    const { list, listKey } = await import('./playAll');
    expect(listKey(list('Twins', 'playlist:pa'))).not.toBe(listKey(list('Twins', 'playlist:pb')));
    expect(listKey(list('Liked'))).toBe('list:Liked');
    expect(listKey({ label: 'Liked', mode: 'radio' })).not.toBe(listKey(list('Liked')));
    expect(listKey(null)).toBe('');
    // A song tapped in a feed plays as 'song' (D28): the feed's rows are its list.
    expect(listKey({ label: 'Home · Latest', mode: 'song' })).toBe(listKey({ label: 'Home · Latest', mode: 'radio' }));
  });
});

describe('tuneStation', () => {
  const s = STATIONS[0];
  beforeEach(() => {
    vi.mocked(player.playList).mockClear();
    vi.mocked(canStartPlayback).mockReturnValue(true);
  });

  it("starts the station's round as a radio, unshuffled by the player", async () => {
    await tuneStation(s);
    expect(player.playList).toHaveBeenCalledTimes(1);
    const [tracks, i, c] = vi.mocked(player.playList).mock.calls[0];
    expect(i).toBe(0);
    expect(c).toEqual({ label: stationLabel(s), mode: 'radio' });
    expect(tracks.map((t) => t.id).sort()).toEqual(
      stationTracks(s)
        .map((t) => t.id)
        .sort(),
    );
  });

  it('does nothing when playback cannot start', async () => {
    vi.mocked(canStartPlayback).mockReturnValue(false);
    await tuneStation(s);
    expect(player.playList).not.toHaveBeenCalled();
  });
});

describe('startRadio', () => {
  beforeEach(() => {
    vi.mocked(player.playList).mockClear();
    vi.mocked(canStartPlayback).mockReturnValue(true);
  });

  it("a song's radio: that song, then similar songs", async () => {
    await startRadio(tr('a'));
    expect(vi.mocked(player.playList).mock.calls[0]).toEqual([[tr('a')], 0, { label: 'a radio', mode: 'song' }]);
  });

  it("a station's song (from Liked, say) tunes in to its station from that song: the station is its radio", async () => {
    const s = STATIONS[0];
    const song = stationTracks(s)[1]!;
    await startRadio(song);
    const [tracks, i, c] = vi.mocked(player.playList).mock.calls[0];
    expect(c).toEqual({ label: stationLabel(s), mode: 'radio' });
    expect(tracks[i]!.id).toBe(song.id);
    expect(tracks.map((t) => t.id).sort()).toEqual(
      stationTracks(s)
        .map((t) => t.id)
        .sort(),
    );
  });
});
