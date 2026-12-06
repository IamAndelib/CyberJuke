import { describe, expect, it } from 'vitest';
import { dropPlace } from './rowDrag';

const rows = (...heights: number[]) => {
  let top = 0;
  return heights.map((height) => ({ top: (top += height) - height, height }));
};

describe('dropPlace', () => {
  // Four rows 48px tall, at 0, 48, 96 and 144.
  const even = rows(48, 48, 48, 48);

  it('a row lands past another once it covers half of it, up or down', () => {
    expect(dropPlace(even, 1, 48)).toBe(1);
    expect(dropPlace(even, 1, 71)).toBe(1);
    expect(dropPlace(even, 1, 72)).toBe(2);
    expect(dropPlace(even, 1, 25)).toBe(1);
    expect(dropPlace(even, 1, 24)).toBe(0);
  });

  it("held at the run's end (as far as the drag goes), it lands first or last", () => {
    expect(dropPlace(even, 0, 144)).toBe(3);
    expect(dropPlace(even, 3, 0)).toBe(0);
  });

  it('a taller row passes a shorter one, and a shorter a taller, at half of the shorter', () => {
    // A two-line row under a one-line row: dragged up as far as it goes, it lands first.
    const tall = rows(48, 96);
    expect(dropPlace(tall, 1, 0)).toBe(0);
    expect(dropPlace(tall, 1, 24)).toBe(0);
    expect(dropPlace(tall, 1, 25)).toBe(1);
    // The one-line row dragged down over it: past it once its bottom is 24px into it.
    expect(dropPlace(tall, 0, 23)).toBe(0);
    expect(dropPlace(tall, 0, 24)).toBe(1);
  });
});
