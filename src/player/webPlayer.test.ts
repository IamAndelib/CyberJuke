import { describe, expect, it, vi } from 'vitest';
import type { Track } from '../data/model';

vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));

// No page and no IFrame player here: loading a track fails quietly ("Player unavailable"), the queue still works.
vi.stubGlobal('window', {});
const { WebPlayer } = await import('./webPlayer');
const { dropFromQueue } = await import('./types');
const dropNsfwAutoplay = (p: InstanceType<typeof WebPlayer>) => dropFromQueue(p, (t) => t.nsfw === true, { ahead: true });

const tr = (id: string) => ({ id, ytId: id.padEnd(11, '_'), title: id, artist: 'A', genre: 'g', by: 'b' }) as unknown as Track;
const ids = (p: InstanceType<typeof WebPlayer>) => p.state.peek().queue.map((t) => t.id);

describe('WebPlayer', () => {
  it('Clear takes the queued songs and shows it, with one Undo for all of them (QB9)', async () => {
    const p = new WebPlayer();
    await p.playList([tr('a'), tr('b')], 0);
    await p.addToQueue([tr('x'), tr('y')]);
    const removal = await p.clearQueued();
    expect(ids(p)).toEqual(['a', 'b']);
    await p.restore(removal);
    expect(ids(p)).toEqual(['a', 'x', 'y', 'b']);
    expect(p.state.peek().queueKinds).toEqual(['l', 'q', 'q', 'l']);
  });

  it('Undo brings no suggestion back while Autoplay is off; a list song comes back', async () => {
    const p = new WebPlayer();
    await p.playList([tr('a'), tr('b'), tr('c')], 0);
    await p.addAutoplay([tr('s1'), tr('s2')], 'a');
    expect(ids(p)).toEqual(['a', 'b', 'c', 's1', 's2']);
    const suggestion = await p.remove(3);
    const listed = await p.remove(1);
    await p.setAutoplay(false);
    await p.restore(suggestion);
    await p.restore(listed);
    expect(ids(p)).toEqual(['a', 'b', 'c']);
  });

  it("a list asks for its suggestions from its start (A1); a radio's batches are its own songs, kept with Autoplay off, asked for at 5 or fewer to go (S2, A2, A3)", async () => {
    const tick = () => new Promise((r) => setTimeout(r));
    const album = new WebPlayer();
    const lows: number[] = [];
    album.onQueueLow((e) => lows.push(e.left));
    await album.playList([tr('a'), tr('b'), tr('c')], 0);
    await tick();
    expect(lows).toEqual([2]);

    const p = new WebPlayer();
    const low = vi.fn();
    p.onQueueLow(low);
    await p.setAutoplay(false);
    await p.playList([tr('a'), tr('x')], 0, { label: 'Home · Latest', mode: 'radio' });
    await tick();
    expect(low).toHaveBeenCalledTimes(1);
    const batch = ['s1', 's2', 's3', 's4', 's5', 's6'].map(tr);
    await p.addAutoplay(batch, 'a');
    expect(p.state.peek().upNext.map((u) => u.auto ?? false)).toEqual([false, false, false, false, false, false, false]);
    await p.setAutoplay(true);
    await p.setAutoplay(false);
    expect(ids(p)).toEqual(['a', 'x', 's1', 's2', 's3', 's4', 's5', 's6']);
    // 7 ahead: a batch for the background's reserve still goes in (below 50 ahead), but none under repeat (R3).
    await p.addAutoplay([tr('s7')], 'a');
    await p.setRepeat('one');
    await p.addAutoplay([tr('s8')], 'a');
    expect(ids(p)).toEqual(['a', 'x', 's1', 's2', 's3', 's4', 's5', 's6', 's7']);
  });

  it("D28: a song's radio with Autoplay off plays the song alone; on, it asks for more (A2); off again, its similar songs go and the queued ones stay", async () => {
    const tick = () => new Promise((r) => setTimeout(r));
    const p = new WebPlayer();
    const low = vi.fn();
    p.onQueueLow(low);
    await p.setAutoplay(false);
    await p.playList([tr('a')], 0, { label: 'Home · Latest', mode: 'song' });
    await tick();
    expect(low).not.toHaveBeenCalled();
    await p.addAutoplay([tr('s1')], 'a');
    expect(ids(p)).toEqual(['a']);
    await p.setAutoplay(true);
    await tick();
    expect(low).toHaveBeenCalledTimes(1);
    await p.addAutoplay([tr('s1'), tr('s2')], 'a');
    await p.addToQueue([tr('x')]);
    expect(p.state.peek().upNext.map((u) => [u.track.id, u.auto ?? false])).toEqual([
      ['x', false],
      ['s1', false],
      ['s2', false],
    ]);
    await p.setAutoplay(false);
    expect(ids(p)).toEqual(['a', 'x']);
  });

  it("D28: Undo after Autoplay off on a song's radio brings no similar song back; a song you queued comes back", async () => {
    const p = new WebPlayer();
    await p.playList([tr('a')], 0, { label: 'Search', mode: 'song' });
    await p.addAutoplay([tr('s1'), tr('s2')], 'a');
    await p.addToQueue([tr('x')]);
    const queued = await p.remove(1); // x
    const similar = await p.remove(1); // s1
    await p.setAutoplay(false);
    await p.restore(similar);
    await p.restore(queued);
    expect(ids(p)).toEqual(['a', 'x']);
  });

  it('Q3: with nothing playing, Add to queue starts a new list: unshuffled, a list, autoplay following its first song', async () => {
    const p = new WebPlayer();
    await p.playList([tr('a'), tr('b')], 0, { label: 'Home · Latest', mode: 'radio' }, { shuffle: true });
    await p.removeIds(['a', 'b']);
    await p.addToQueue([tr('c'), tr('d')]);
    const s = p.state.peek();
    expect([s.current?.id, s.shuffle, s.context, s.seed?.id]).toEqual(['c', false, { label: '', mode: 'list' }, 'c']);
  });

  it('Up next says which songs are queued by you (QB6): the songs added, right after the playing one', async () => {
    const p = new WebPlayer();
    await p.playList([tr('a'), tr('b')], 0);
    await p.addAutoplay([tr('s1')], 'a');
    await p.addToQueue([tr('c'), tr('d')]);
    expect(p.state.peek().upNext.map((u) => [u.track.id, u.queued ?? false, u.auto ?? false])).toEqual([
      ['c', true, false],
      ['d', true, false],
      ['b', false, false],
      ['s1', false, true],
    ]);
  });

  it("NSFW off drops a list's NSFW suggestions past Up next's 50 rows, not its own NSFW songs; an endless queue's NSFW songs ahead all go", async () => {
    const nsfw = (id: string) => ({ ...tr(id), nsfw: true }) as Track;
    const list = Array.from({ length: 60 }, (_, i) => (i === 55 ? nsfw('l55') : tr(`l${i}`)));
    const p = new WebPlayer();
    await p.playList(list, 0);
    await p.addAutoplay([nsfw('s0'), tr('s1'), nsfw('s2')], 'l0');
    await dropNsfwAutoplay(p);
    expect(ids(p).slice(-3)).toEqual(['l58', 'l59', 's1']);
    expect(ids(p)).toContain('l55');

    const radio = new WebPlayer();
    await radio.playList([...list, nsfw('r0')], 0, { label: 'Home · Latest', mode: 'radio' });
    await dropNsfwAutoplay(radio);
    expect(ids(radio).filter((id) => ['l55', 'r0'].includes(id))).toEqual([]);
  });

  it("R1: an endless queue has no Repeat all, set or carried over; repeat one and a list's Repeat all carry over (R4)", async () => {
    const radio = { label: 'Home · Latest', mode: 'radio' } as const;
    const repeat = (p: InstanceType<typeof WebPlayer>) => p.state.peek().repeat;
    const p = new WebPlayer();
    await p.playList([tr('a'), tr('b')], 0);
    await p.setRepeat('all');
    await p.playList([tr('c'), tr('d')], 0);
    expect(repeat(p)).toBe('all');
    await p.playList([tr('e')], 0, radio);
    expect(repeat(p)).toBe('off');
    await p.setRepeat('all');
    expect(repeat(p)).toBe('off');
    await p.setRepeat('one');
    await p.playList([tr('f')], 0, radio);
    expect(repeat(p)).toBe('one');
  });
});
