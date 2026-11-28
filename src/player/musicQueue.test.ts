import { describe, expect, it } from 'vitest';
import { KEEP_PLAYED, MusicQueue } from './musicQueue';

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
    expect(q.previousIndices(200).filter((i) => q.isAuto(i))).toHaveLength(KEEP_PLAYED);
    expect(q.index).toBe(60 + KEEP_PLAYED);
    expect(q.current?.id).toBe('s69');
    expect(ids(q).slice(0, 61)).toEqual([...range(60, 'l').map((x) => x.id), 's19']);
    q.trimHistory(true);
    expect(q.index).toBe(KEEP_PLAYED);
    expect(ids(q)[0]).toBe('s19');
    expect(q.originalIds()).toHaveLength(KEEP_PLAYED + 1);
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
