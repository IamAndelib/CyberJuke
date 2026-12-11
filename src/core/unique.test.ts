import { describe, expect, it } from 'vitest';
import { keepSet, uniqueBy } from './unique';

describe('uniqueBy', () => {
  it('keeps the first of each key, in order', () => {
    expect(
      uniqueBy(
        [
          { id: 'a', n: 1 },
          { id: 'b', n: 2 },
          { id: 'a', n: 3 },
        ],
        (x) => x.id,
      ),
    ).toEqual([
      { id: 'a', n: 1 },
      { id: 'b', n: 2 },
    ]);
  });

  it('takes any iterable and an empty one gives []', () => {
    expect(uniqueBy(new Set([1, 2, 3]), (n) => String(n % 2))).toEqual([1, 2]);
    expect(uniqueBy([], String)).toEqual([]);
  });
});

describe('keepSet', () => {
  it('keeps the old set while the ids are the same, in any order', () => {
    const old = new Set(['a', 'b']);
    expect(keepSet(old, ['b', 'a'])).toBe(old);
  });

  it('makes a new set when an id comes or goes, also when a repeat keeps the count (a song queued twice)', () => {
    const old = new Set(['a', 'b']);
    expect(keepSet(old, ['a', 'a'])).toEqual(new Set(['a']));
    expect(keepSet(old, ['a', 'b', 'c'])).toEqual(new Set(['a', 'b', 'c']));
    expect(keepSet(old, [])).toEqual(new Set());
  });
});
