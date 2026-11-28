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

const { playAll } = await import('./playAll');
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
    expect(player.playList).toHaveBeenCalledWith([tr('a'), tr('b')], 0, ctx, undefined);
  });

  it('Shuffle starts shuffled in one call (SH1)', async () => {
    const tracks = [tr('a'), tr('b'), tr('c')];
    await playAll(tracks, { shuffle: true, ctx });
    expect(calls).toEqual(['list']);
    expect(player.playList).toHaveBeenCalledWith(tracks, expect.any(Number), ctx, { shuffle: true });
  });
});
