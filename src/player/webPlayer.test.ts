import { describe, expect, it, vi } from 'vitest';
import type { Track } from '../data/model';

vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));

// No page and no IFrame player here: loading a track fails quietly ("Player unavailable"), the queue still works.
vi.stubGlobal('window', {});
const { WebPlayer } = await import('./webPlayer');

const tr = (id: string) => ({ id, ytId: id.padEnd(11, '_'), title: id, artist: 'A', genre: 'g', by: 'b' }) as unknown as Track;
const ids = (p: InstanceType<typeof WebPlayer>) => p.state.peek().queue.map((t) => t.id);

describe('WebPlayer', () => {
  it('Undo brings no suggestion back while Autoplay is off; a list song comes back', async () => {
    const p = new WebPlayer();
    await p.playList([tr('a'), tr('b'), tr('c')], 0);
    await p.addAutoplay([tr('s1'), tr('s2')], 'a');
    const suggestion = await p.remove(3);
    const listed = await p.remove(1);
    await p.setAutoplay(false);
    await p.restore(suggestion);
    await p.restore(listed);
    expect(ids(p)).toEqual(['a', 'b', 'c']);
  });
});
