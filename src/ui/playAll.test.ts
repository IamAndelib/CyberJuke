import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../data/model';

const calls = vi.hoisted(() => [] as string[]);
vi.mock('../player', () => ({
  playableNow: (ts: Track[]) => ts,
  player: {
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

const { playAll, playFrom, playWithin } = await import('./playAll');
const { player } = await import('../player');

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
    // D28: a song's radio, which keeps going only while Autoplay is on.
    expect(player.playList).toHaveBeenLastCalledWith([tr('b')], 0, { label: 'Home · Latest', mode: 'song' });
    await playFrom(tracks, 1, ctx);
    expect(player.playList).toHaveBeenLastCalledWith(tracks, 1, ctx);
    await playAll(tracks, { shuffle: false, ctx: radio });
    expect(player.playList).toHaveBeenLastCalledWith(tracks, 0, radio);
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
