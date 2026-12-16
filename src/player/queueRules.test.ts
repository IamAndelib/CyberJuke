/** Runs the shared queue rule table (also run against the native queue by QueueRulesTest). */
import { describe, expect, it } from 'vitest';
import rules from '../../tests/spec/queue-rules.json';
import { seeded } from '../../tests/seeded';
import { MusicQueue } from './queue';
import type { RepeatMode } from './native';

type Step = { op: string; [k: string]: unknown };
interface Case {
  name: string;
  list: string[];
  start: number;
  shuffled?: boolean;
  repeat?: RepeatMode;
  steps: Step[];
}

const t = (id: string) => ({ id });
const tracks = (xs: unknown) => (xs as string[]).map(t);
const sorted = (xs: string[]) => [...xs].sort();

function run(c: Case, seed: number) {
  const q = new MusicQueue<{ id: string }>(seeded(seed));
  if (c.repeat) q.setRepeat(c.repeat);
  q.setList(c.list.map(t), c.start, { shuffled: c.shuffled });
  // The first entry with that id after the current one, else the first entry.
  const at = (id: unknown) => {
    const ids = q.items.map((x) => x.id);
    const ahead = ids.indexOf(id as string, q.index + 1);
    const i = ahead >= 0 ? ahead : ids.indexOf(id as string);
    expect(i, `${String(id)} in the queue`).toBeGreaterThanOrEqual(0);
    return i;
  };
  let token = 0;
  for (const s of c.steps) {
    switch (s.op) {
      case 'setList':
        q.setList(tracks(s.ids), s.start as number, { shuffled: s.shuffled as boolean | undefined });
        break;
      case 'addBatch':
        q.addBatch(tracks(s.ids), s.auto as boolean);
        break;
      case 'addToQueue':
        q.addToQueue(tracks(s.ids));
        break;
      case 'skipTo':
        q.skipTo(at(s.id));
        break;
      case 'remove':
        q.remove(at(s.id));
        break;
      case 'removeRow':
        token = q.remove(at(s.id));
        expect(token).toBeGreaterThan(0);
        break;
      case 'clearQueued':
        token = q.clearQueued();
        break;
      case 'undo':
        q.restore(token);
        break;
      case 'removeIds':
        q.removeIds(new Set(s.ids as string[]), s.autoOnly === true);
        break;
      case 'next':
        q.next();
        break;
      case 'nextAuto':
        q.next(true);
        break;
      case 'prev':
        q.prev(s.positionMs as number);
        break;
      case 'trimHistory':
        q.trimHistory(s.all as boolean);
        break;
      case 'dropAuto':
        q.dropAuto();
        break;
      case 'dropList':
        q.dropList();
        break;
      case 'move':
        q.move(s.from as number, s.to as number);
        break;
      case 'setShuffle':
        q.setShuffle(s.on as boolean);
        break;
      case 'setRepeat':
        q.setRepeat(s.mode as RepeatMode);
        break;
      case 'expect': {
        const upNext = q.upNextItems().map((u) => u.item.id);
        if ('current' in s) expect(q.current?.id ?? null).toBe(s.current);
        if ('index' in s) expect(q.index).toBe(s.index);
        if ('entries' in s) expect(q.items.map((x) => x.id)).toEqual(s.entries);
        if ('history' in s) expect(q.items.slice(0, Math.max(0, q.index)).map((x) => x.id)).toEqual(s.history);
        if ('upNext' in s) expect(upNext).toEqual(s.upNext);
        if ('upNextStartsWith' in s) {
          const want = s.upNextStartsWith as string[];
          expect(upNext.slice(0, want.length)).toEqual(want);
        }
        if ('upNextEndsWith' in s) {
          const want = s.upNextEndsWith as string[];
          expect(upNext.slice(-want.length)).toEqual(want);
        }
        if ('upNextSet' in s) expect(sorted(upNext)).toEqual(sorted(s.upNextSet as string[]));
        if ('autoIds' in s) expect(q.items.filter((_, i) => q.isAuto(i)).map((x) => x.id)).toEqual(s.autoIds);
        if ('queuedIds' in s) expect(q.items.filter((_, i) => q.isQueued(i)).map((x) => x.id)).toEqual(s.queuedIds);
        if ('original' in s) expect(q.originalIds()).toEqual(s.original);
        break;
      }
      default:
        throw new Error(`unknown op ${s.op}`);
    }
  }
}

describe('Queue rules (tests/spec/queue-rules.json)', () => {
  it('is version 14', () => expect(rules.version).toBe(14));
  it('runs each seed with its own order: the model shuffles with the random numbers it is given', () => {
    const order = (seed: number) => {
      const q = new MusicQueue<{ id: string }>(seeded(seed));
      q.setList(tracks(Array.from({ length: 12 }, (_, i) => `t${i}`)), 0, { shuffled: true });
      return q.items.map((x) => x.id);
    };
    expect(order(1)).toEqual(order(1));
    expect(order(1)).not.toEqual(order(2));
  });
  for (const c of rules.cases as Case[]) {
    // Shuffled cases only check sets and fixed positions: run them with 25 seeds.
    const shuffles = c.shuffled === true || c.steps.some((s) => s.op === 'setShuffle');
    it(c.name, () => {
      for (let seed = 1; seed <= (shuffles ? 25 : 1); seed++) run(c, seed);
    });
  }
});
