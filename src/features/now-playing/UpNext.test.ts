import { describe, expect, it, vi } from 'vitest';
import type { Signal } from '@preact/signals';
import type { PlayContext, QueueRow, QueueView, UpItem } from '../../player';

vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));

/** The player as removeWithUndo sees it: a ✕ the queue refused (a stale index) resolves with no token. */
const fake = vi.hoisted(() => ({
  remove: vi.fn(async (_index: number, _expectId?: string) => 0),
  restore: vi.fn(async (_removal: number) => {}),
}));
vi.mock('../../player', async () => {
  const { signal: s } = await import('@preact/signals');
  const queue = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  // a playing, b from the list, then c, a suggestion.
  return {
    player: { ...fake, state: s({ queue, queueKinds: ['l', 'l', 'a'], index: 0, current: queue[0] }) },
    playContext: s(null),
    currentId: s('a'),
    repeatMode: s('off'),
  };
});

const { movesOf, removeWithUndo } = await import('./UpNext');
const { toasts } = await import('../../stores/toast');
const { glow } = await import('../../stores/glow');
const { updateSettings } = await import('../../stores/library');
const playContext = (await import('../../player')).playContext as unknown as Signal<PlayContext | null>;
const currentId = (await import('../../player')).currentId as unknown as Signal<string | null>;

describe('removeWithUndo', () => {
  it('a ✕ that removed nothing: Undo restores nothing and nothing glows', async () => {
    removeWithUndo({ track: { id: 'b' }, index: 1 } as unknown as UpItem);
    const undo = toasts.peek()[0]?.action;
    expect(undo?.label).toBe('Undo');
    undo!.run();
    await new Promise((r) => setTimeout(r, 0));
    expect(fake.restore).not.toHaveBeenCalled();
    expect(glow.peek()).toBeNull();
  });

  it('✕ on a suggestion, then Autoplay off: the Undo goes, as the queue would not put it back', async () => {
    fake.remove.mockResolvedValueOnce(8);
    removeWithUndo({ track: { id: 'c' }, index: 2 } as unknown as UpItem);
    await new Promise((r) => setTimeout(r, 0));
    expect(toasts.peek()[0]?.action?.label).toBe('Undo');
    updateSettings({ autoplay: false });
    await new Promise((r) => setTimeout(r, 0));
    expect(toasts.peek()[0]?.action).toBeUndefined();
  });

  it('✕ on the playing song: the next one plays and the Undo stays; it goes once another song starts', async () => {
    updateSettings({ autoplay: true });
    fake.remove.mockResolvedValueOnce(7);
    removeWithUndo({ track: { id: 'a' }, index: 0 } as unknown as UpItem);
    await new Promise((r) => setTimeout(r, 0));
    expect(toasts.peek()[0]?.action?.label).toBe('Undo');
    currentId.value = 'b';
    await new Promise((r) => setTimeout(r, 0));
    expect(toasts.peek()[0]?.action?.label).toBe('Undo');
    currentId.value = 'c';
    await new Promise((r) => setTimeout(r, 0));
    expect(toasts.peek()[0]?.action).toBeUndefined();
    currentId.value = 'a';
  });

  it("✕ on a song's radio's similar song, then Autoplay off: the Undo goes too, as the queue would not put it back (D28)", async () => {
    updateSettings({ autoplay: true });
    playContext.value = { label: 'Search', mode: 'song' };
    fake.remove.mockResolvedValueOnce(9);
    removeWithUndo({ track: { id: 'b' }, index: 1 } as unknown as UpItem);
    await new Promise((r) => setTimeout(r, 0));
    expect(toasts.peek()[0]?.action?.label).toBe('Undo');
    updateSettings({ autoplay: false });
    await new Promise((r) => setTimeout(r, 0));
    expect(toasts.peek()[0]?.action).toBeUndefined();
  });
});

describe("movesOf: a row moves among its run's rows, past the playing one, which moves too", () => {
  const row = (id: string, index: number, kind: QueueRow['kind'] = 'l', playing = false) => ({ track: { id }, index, kind, playing }) as unknown as QueueRow;
  const [q, l0, l1, l2, l3, l4] = [row('q', 3, 'q'), row('l0', 0), row('l1', 1), row('l2', 2, 'l', true), row('l3', 4), row('l4', 5)];
  const view: QueueView = {
    runs: [
      { heading: 'queued', rows: [q] },
      { heading: 'list', rows: [l0, l1, l2, l3, l4] },
    ],
    loading: false,
  };
  const ids = (m: ReturnType<typeof movesOf>) => m && [m.items.map((r) => r.track.id), m.at];

  it('the rows on either side of the playing one, and the playing one, move among the whole list', () => {
    expect(ids(movesOf(view, false, l3))).toEqual([['l0', 'l1', 'l2', 'l3', 'l4'], 3]);
    expect(ids(movesOf(view, false, l1))).toEqual([['l0', 'l1', 'l2', 'l3', 'l4'], 1]);
    expect(ids(movesOf(view, false, l2))).toEqual([['l0', 'l1', 'l2', 'l3', 'l4'], 2]);
  });

  it('shuffled, only the songs under Queued by you move (D27)', () => {
    expect(movesOf(view, true, l3)).toBeNull();
    expect(movesOf(view, true, l2)).toBeNull();
    expect(ids(movesOf(view, true, q))).toEqual([['q'], 0]);
  });
});
