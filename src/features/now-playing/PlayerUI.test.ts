import { describe, expect, it, vi } from 'vitest';
import type { Track } from '../../data/model';

vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));

/** Native before its first state: nothing shown yet, though its queue may be the session it restored. */
const fake = vi.hoisted(() => ({ playNext: vi.fn(async (_tracks: unknown[]) => {}) }));
vi.mock('../../player', async () => {
  const { signal } = await import('@preact/signals');
  const { isEmpty } = await import('../../player/types');
  const state = signal({ queue: [] as { id: string }[], index: -1, current: null as { id: string } | null, synced: false });
  // The restored session plays on; the song went in after it.
  fake.playNext.mockImplementation(async () => {
    const queue = [{ id: 'restored' }, { id: 'new' }];
    state.value = { queue, index: 0, current: queue[0], synced: true };
  });
  return { player: { ...fake, state }, isEmpty };
});

const { queueTrack } = await import('./PlayerUI');
const { toasts } = await import('../../stores/toast');

describe('queueTrack', () => {
  it('before native\'s first state, Play next says "Plays next", not "Playing": its queue may be a restored session', async () => {
    queueTrack({ id: 'new' } as Track, 'playNext', 'Plays next');
    await new Promise((r) => setTimeout(r, 0));
    expect(toasts.peek().map((t) => t.text)).toEqual(['Plays next']);
  });
});
