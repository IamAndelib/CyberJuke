import { describe, expect, it } from 'vitest';
import { arrowIndex } from './arrowChoice';

describe('arrowIndex', () => {
  it('steps forward and back, wrapping', () => {
    expect(arrowIndex('ArrowRight', 0, 3)).toBe(1);
    expect(arrowIndex('ArrowDown', 2, 3)).toBe(0);
    expect(arrowIndex('ArrowLeft', 1, 3)).toBe(0);
    expect(arrowIndex('ArrowUp', 0, 3)).toBe(2);
  });
  it('jumps to the ends', () => {
    expect(arrowIndex('Home', 2, 4)).toBe(0);
    expect(arrowIndex('End', 0, 4)).toBe(3);
  });
  it('ignores other keys', () => {
    expect(arrowIndex('Enter', 1, 3)).toBeNull();
    expect(arrowIndex('a', 1, 3)).toBeNull();
  });
});
