import { describe, expect, it } from 'vitest';
import { dropPlace } from './rowDrag';

describe('dropPlace', () => {
  // Four rows 48px tall: centres at 24, 72, 120, 168.
  const mids = [24, 72, 120, 168];

  it('a row lands past another once its centre reaches that row\'s centre, up or down', () => {
    expect(dropPlace(mids, 1, 72)).toBe(1);
    expect(dropPlace(mids, 1, 119)).toBe(1);
    expect(dropPlace(mids, 1, 120)).toBe(2);
    expect(dropPlace(mids, 1, 25)).toBe(1);
    expect(dropPlace(mids, 1, 24)).toBe(0);
  });

  it("held at the run's end (as far as the drag goes), it lands first or last", () => {
    expect(dropPlace(mids, 0, 168)).toBe(3);
    expect(dropPlace(mids, 3, 24)).toBe(0);
  });
});
