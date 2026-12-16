import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import type { Track } from '../data/model';
import { withRemoved } from './removed';
import { EMPTY_STATE, type Player, type PlayerState } from './types';

const tr = (id: string) => ({ id }) as Track;

/** A native-like player: ✕ shows at once, an Undo's song only with the state event after it. */
function setup() {
  const state = signal<PlayerState>({ ...EMPTY_STATE, queue: [tr('a'), tr('b')], index: 0 });
  let token = 0;
  const inner = {
    state,
    playList: (tracks: Track[]) => Promise.resolve(void (state.value = { ...state.value, queue: tracks, index: 0 })),
    remove: (index: number) =>
      Promise.resolve(void (state.value = { ...state.value, queue: state.value.queue.filter((_, j) => j !== index) })).then(() => ++token),
    clearQueued: () =>
      Promise.resolve(
        void (state.value = {
          ...state.value,
          queue: state.value.queue.filter((_, j) => state.value.queueKinds[j] !== 'q'),
          queueKinds: state.value.queueKinds.filter((k) => k !== 'q'),
        }),
      ).then(() => ++token),
    restore: () => Promise.resolve(),
  } as unknown as Player;
  return { ...withRemoved(inner), state };
}

describe('withRemoved', () => {
  it('a removed song is back for autoplay once its Undo resolves, before the state shows it', async () => {
    const { player, removed } = setup();
    const removal = await player.remove(1, 'b');
    expect([...removed]).toEqual(['b']);
    await player.restore(removal);
    expect([...removed]).toEqual([]);
  });

  it('cleared songs stay out of autoplay, until Undo puts them all back (QB9)', async () => {
    const { player, removed, state } = setup();
    state.value = { ...state.value, queue: [tr('a'), tr('x'), tr('y'), tr('b')], queueKinds: ['l', 'q', 'q', 'l'] };
    const removal = await player.clearQueued();
    expect([...removed]).toEqual(['x', 'y']);
    await player.restore(removal);
    expect([...removed]).toEqual([]);
  });

  it('an Undo after a new queue started brings nothing back: the song stays removed', async () => {
    const { player, removed } = setup();
    const removal = await player.remove(1, 'b');
    await player.playList([tr('c'), tr('d')], 0);
    await player.restore(removal);
    expect([...removed]).toEqual(['b']);
  });
});
