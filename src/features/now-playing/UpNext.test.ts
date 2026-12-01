import { describe, expect, it, vi } from 'vitest';
import type { Signal } from '@preact/signals';
import type { PlayContext, UpItem } from '../../player';

vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));

/** The player as removeWithUndo sees it: a ✕ the queue refused (a stale index) resolves with no token. */
const fake = vi.hoisted(() => ({
  remove: vi.fn(async (_index: number, _expectId?: string) => 0),
  restore: vi.fn(async (_removal: number) => {}),
}));
vi.mock('../../player', async () => {
  const { signal: s } = await import('@preact/signals');
  const queue = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  // Up next: b from the list, then c, a suggestion.
  const upNext = [{ track: queue[1], index: 1 }, { track: queue[2], index: 2, auto: true }];
  return { player: { ...fake, state: s({ queue, upNext, index: 0, current: queue[0] }) }, playContext: s(null), currentId: s('a') };
});

const { removeWithUndo } = await import('./UpNext');
const { toasts } = await import('../../stores/toast');
const { glow } = await import('../../stores/glow');
const { updateSettings } = await import('../../stores/library');
const playContext = (await import('../../player')).playContext as unknown as Signal<PlayContext | null>;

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
