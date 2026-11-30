import type { Signal } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import type { UpItem } from '../../player';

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
const currentId = (await import('../../player')).currentId as unknown as Signal<string | null>;
const { updateSettings } = await import('../../stores/library');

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

  it('✕ on the playing song: Undo stays while the next one starts (native shows it a moment later), and goes after', async () => {
    fake.remove.mockResolvedValueOnce(7);
    removeWithUndo({ track: { id: 'a' }, index: 0 } as unknown as UpItem);
    currentId.value = 'b';
    await new Promise((r) => setTimeout(r, 0));
    expect(toasts.peek()[0]?.action?.label).toBe('Undo');
    currentId.value = 'c';
    await new Promise((r) => setTimeout(r, 0));
    expect(toasts.peek()[0]?.action).toBeUndefined();
  });

  it('✕ on a suggestion, then Autoplay off: the Undo goes, as the queue would not put it back', async () => {
    currentId.value = 'a';
    fake.remove.mockResolvedValueOnce(8);
    removeWithUndo({ track: { id: 'c' }, index: 2 } as unknown as UpItem);
    await new Promise((r) => setTimeout(r, 0));
    expect(toasts.peek()[0]?.action?.label).toBe('Undo');
    updateSettings({ autoplay: false });
    await new Promise((r) => setTimeout(r, 0));
    expect(toasts.peek()[0]?.action).toBeUndefined();
  });
});
