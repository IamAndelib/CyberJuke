import { describe, expect, it } from 'vitest';
import { uniqueBy } from './unique';

describe('uniqueBy', () => {
  it('keeps the first of each key, in order', () => {
    expect(uniqueBy([{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'a', n: 3 }], (x) => x.id)).toEqual([
      { id: 'a', n: 1 },
      { id: 'b', n: 2 },
    ]);
  });

  it('takes any iterable and an empty one gives []', () => {
    expect(uniqueBy(new Set([1, 2, 3]), (n) => String(n % 2))).toEqual([1, 2]);
    expect(uniqueBy([], String)).toEqual([]);
  });
});
