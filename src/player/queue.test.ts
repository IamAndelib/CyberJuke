import { describe, expect, it } from 'vitest';
import { seeded } from '../../tests/seeded';
import { KEEP_PLAYED, MusicQueue } from './queue';

const t = (id: string) => ({ id });
const range = (n: number, p: string) => Array.from({ length: n }, (_, i) => t(`${p}${i}`));
const ids = (q: MusicQueue<{ id: string }>) => q.items.map((x) => x.id);

describe('MusicQueue', () => {
  it('trimHistory keeps KEEP_PLAYED played autoplay songs, then KEEP_PLAYED of any kind', () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList(range(60, 'l'), 0);
    q.addBatch(range(70, 's'), true);
    for (let k = 0; k < 129; k++) q.next(); // to the last autoplay song: 60 list and 69 autoplay songs played
    q.trimHistory(false);
    expect(q.items.slice(0, q.index).filter((_, i) => q.isAuto(i))).toHaveLength(KEEP_PLAYED);
    expect(q.index).toBe(60 + KEEP_PLAYED);
    expect(q.current?.id).toBe('s69');
    expect(ids(q).slice(0, 61)).toEqual([...range(60, 'l').map((x) => x.id), 's19']);
    q.trimHistory(true);
    expect(q.index).toBe(KEEP_PLAYED);
    expect(ids(q)[0]).toBe('s19');
    expect(q.originalIds()).toHaveLength(KEEP_PLAYED + 1);
  });

  it('repeat all wraps to the top: a played queued song at the top left as the next one began (QB4)', () => {
    const q = new MusicQueue<{ id: string }>(() => 0.5);
    q.setList(range(4, 'l'), 0);
    q.addToQueue([t('X')]);
    q.next();
    expect(q.current?.id).toBe('X');
    q.setShuffle(true);
    expect(q.index).toBe(0);
    q.next();
    expect(ids(q)).not.toContain('X');
    expect(q.items[0]).toBe(q.current);
  });

  it('the only song, removed, comes back with Undo', () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList([t('A')], 0);
    const token = q.remove(0);
    expect(ids(q)).toEqual([]);
    expect(q.restore(token)).toBe(true);
    expect(ids(q)).toEqual(['A']);
  });

  it("says each entry's kind: a list song, queued, the played queued one playing, autoplay", () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList(range(2, 'l'), 0);
    q.addToQueue([t('X'), t('Y')]);
    q.addBatch([t('Z')], true);
    expect(q.kinds).toEqual(['l', 'q', 'q', 'l', 'a']);
    q.next();
    expect(q.kinds).toEqual(['l', 'o', 'q', 'l', 'a']);
  });

  it("D28: Shuffle on with nothing playing (the native player always has a song): a song brought back with Undo isn't counted as played", () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList([t('a'), t('b')], -1);
    const token = q.remove(0);
    q.setShuffle(true);
    expect(q.restore(token)).toBe(true);
    q.skipTo(1); // b
    q.move(0, 1); // a after it
    q.dropList();
    expect(ids(q)).toEqual(['b']);
  });

  it('keeps the last 20 Undo tokens', () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList(range(30, 'l'), 0);
    const tokens = Array.from({ length: 21 }, () => q.remove(1));
    expect(q.restore(tokens[0])).toBe(false);
    expect(q.restore(tokens[1])).toBe(true);
    expect(q.restore(tokens[1])).toBe(false);
    expect(q.remove(99)).toBe(0);
  });

  it('repeat all removes every autoplay song but the playing one, played ones too', () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList(range(3, 'l'), 0);
    q.addBatch(range(4, 's'), true);
    for (let k = 0; k < 5; k++) q.next(); // to s2: s0 and s1 are played, s3 is ahead
    q.setRepeat('all');
    expect(ids(q)).toEqual(['l0', 'l1', 'l2', 's2']);
    expect(q.current?.id).toBe('s2');
    expect(q.dropAuto()).toBe(0);
  });

  it("D28: dropList, Autoplay off on a song's radio: its upcoming list songs go; the queued ones, the playing one and the played ones stay", () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList([t('a')], 0);
    q.addBatch(range(3, 's'), false); // a s0 s1 s2
    q.addToQueue([t('x')]); // a x s0 s1 s2
    q.skipTo(2); // a s0 x s1 s2
    expect(q.dropList()).toBe(2);
    expect(ids(q)).toEqual(['a', 's0', 'x']);
    expect(q.current?.id).toBe('s0');
    expect(q.originalIds()).toEqual(['a', 's0', 'x']);
  });

  it('D28: dropList while shuffled keeps the songs played before (list order) as history, and drops only those not yet played', () => {
    const q = new MusicQueue<{ id: string }>(() => 0.5);
    q.setList(range(5, 'l'), 2); // l0 l1 [l2] l3 l4
    q.setShuffle(true); // l2, then l0 l1 l3 l4 mixed
    expect(q.dropList()).toBe(2);
    expect(ids(q)).toEqual(['l0', 'l1', 'l2']);
    expect(q.current?.id).toBe('l2');
    expect(q.originalIds()).toEqual(['l0', 'l1', 'l2']);
  });

  it('D28: shuffled dropList moving the played songs to the front clears pending Undo tokens, whose places no longer hold', () => {
    const q = new MusicQueue<{ id: string }>(() => 0.5);
    q.setList(range(5, 'l'), 2);
    q.setShuffle(true);
    q.addToQueue([t('x'), t('y')]);
    const token = q.remove(2); // y
    q.next(); // x
    q.dropList(); // l0 l1 move to the front
    expect(q.restore(token)).toBe(false);
    expect(ids(q)).toEqual(['l0', 'l1', 'l2', 'x']);
  });

  it("D28: a song's radio's similar song removed doesn't come back by Undo after Autoplay off (restore without list)", () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList([t('a')], 0);
    q.addBatch(range(3, 's'), false);
    const token = q.remove(2); // s1
    q.dropList();
    expect(q.restore(token, true, false)).toBe(false);
    expect(ids(q)).toEqual(['a']);
  });

  it('takes no autoplay batch under repeat all, but still appends list songs', () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList(range(2, 'l'), 0);
    q.setRepeat('all');
    q.addBatch([t('s1')], true);
    expect(ids(q)).toEqual(['l0', 'l1']);
    q.addBatch([t('x')], false);
    expect(ids(q)).toEqual(['l0', 'l1', 'x']);
    expect(q.items.filter((_, i) => q.isAuto(i))).toEqual([]);
  });

  it('Undo after trimHistory still puts the song back before the one that followed it', () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList(range(80, 'l'), 0);
    for (let k = 0; k < 60; k++) q.next();
    const token = q.remove(70);
    q.trimHistory(true); // drops l0–l9
    expect(q.restore(token)).toBe(true);
    expect(ids(q).indexOf('l70') + 1).toBe(ids(q).indexOf('l71'));
    expect(q.originalIds().indexOf('l70') + 1).toBe(q.originalIds().indexOf('l71'));
    expect(q.current?.id).toBe('l60');
  });

  it('Undo after trimHistory while shuffled still puts the song back between the same neighbours, in play and list order', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const q = new MusicQueue<{ id: string }>(seeded(seed));
      q.setList(range(80, 'l'), 0, { shuffled: true });
      for (let n = 0; n < 60; n++) q.next();
      const playing = q.current?.id;
      const trimmed = new Set(ids(q).slice(0, 10));
      const [removed, after] = ids(q).slice(70, 72);
      const listed = q.originalIds();
      const listedAfter = listed.slice(listed.indexOf(removed) + 1).find((id) => !trimmed.has(id));
      const token = q.remove(70);
      q.trimHistory(true); // drops the first 10 played
      expect(q.restore(token)).toBe(true);
      expect(ids(q)[ids(q).indexOf(removed) + 1]).toBe(after);
      const back = q.originalIds();
      expect(back[back.indexOf(removed) + 1]).toBe(listedAfter);
      expect(q.current?.id).toBe(playing);
    }
  });

  it('Undo brings no suggestion back while autoplay is off, a list song still', () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList(range(3, 'l'), 0);
    q.addBatch(range(3, 's'), true);
    const suggestion = q.remove(4); // s1
    const listed = q.remove(1); // l1
    expect(q.restore(suggestion, false)).toBe(false);
    expect(q.restore(listed, false)).toBe(true);
    expect(ids(q)).toEqual(['l0', 'l1', 'l2', 's0', 's2']);
  });

  it('Undo after Autoplay off took suggestions before it still puts the song back before the one that followed it', () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList([...range(2, 'l'), ...range(3, 'q')], 0);
    q.addBatch(range(2, 's'), true); // l0 l1 q0 q1 q2 s0 s1
    q.move(5, 1); // s0 up: l0 s0 l1 q0 q1 q2 s1
    const token = q.remove(4); // q1
    q.dropAuto();
    expect(q.restore(token)).toBe(true);
    expect(ids(q)).toEqual(['l0', 'l1', 'q0', 'q1', 'q2']);
  });

  it('a move the queued songs put back changes nothing: ↑ on the first list song after them, ↓ on the last of them (QB5)', () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList(range(3, 'l'), 0);
    q.addToQueue([t('x'), t('y')]); // l0 x y l1 l2
    expect(q.move(3, 2)).toBe(false);
    expect(q.move(2, 3)).toBe(false);
    expect(q.move(2, 1)).toBe(true);
    expect(ids(q)).toEqual(['l0', 'y', 'x', 'l1', 'l2']);
  });

  it('an empty list drops the queued songs too: it clears everything', () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList(range(2, 'l'), 0);
    q.addToQueue([t('x')]);
    q.setList([], 0);
    q.setList([t('a')], 0);
    expect(ids(q)).toEqual(['a']);
  });

  it('removeIds says whether the playing song changed', () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList(range(3, 'l'), 1);
    expect(q.removeIds(new Set(['l0', 'zz']))).toBe(false);
    expect(q.current?.id).toBe('l1');
    expect(q.removeIds(new Set(['l1']))).toBe(true);
    expect(q.current?.id).toBe('l2');
    expect(q.removeIds(new Set(['l2']))).toBe(true);
    expect(q.current).toBeNull();
  });

  it("removeIds drops a pending Undo of a song it removes: a sign-out's members-only song can't come back", () => {
    const q = new MusicQueue<{ id: string }>();
    q.setList(range(4, 'l'), 0);
    const gone = q.remove(1);
    const kept = q.remove(1); // l2
    q.removeIds(new Set(['l1']));
    expect(q.restore(gone)).toBe(false);
    expect(q.restore(kept)).toBe(true);
    expect(ids(q)).toEqual(['l0', 'l2', 'l3']);
  });

  it('shuffles 1,500 songs on and off into a permutation, the current song in place', () => {
    const q = new MusicQueue<{ id: string }>();
    const list = range(1500, 'l');
    q.setList(list, 700);
    q.setShuffle(true);
    expect(q.current?.id).toBe('l700');
    expect(q.index).toBe(0);
    expect([...ids(q)].sort()).toEqual(list.map((x) => x.id).sort());
    q.setShuffle(false);
    expect(ids(q)).toEqual(list.map((x) => x.id));
    expect(q.index).toBe(700);
  });
});
