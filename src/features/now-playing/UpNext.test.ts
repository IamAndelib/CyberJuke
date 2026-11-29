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
  return { player: { ...fake, state: s({ queue }) }, playContext: s(null), currentId: s('a') };
});

const { removeWithUndo } = await import('./UpNext');
const { toasts } = await import('../../stores/toast');
const { glow } = await import('../../stores/glow');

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
});
