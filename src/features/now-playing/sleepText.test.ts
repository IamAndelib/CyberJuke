import { describe, expect, it } from 'vitest';
import { sleepChoiceText, sleepLeftText } from './sleepText';

describe('sleep timer text (P1)', () => {
  it('says the minutes left, rounded up, so it never shows 0 while it runs', () => {
    expect(sleepLeftText({ endsAt: 1_000 + 23 * 60_000 }, 1_000)).toBe('23 min');
    expect(sleepLeftText({ endsAt: 1_000 + 22 * 60_000 + 1 }, 1_000)).toBe('23 min');
    expect(sleepLeftText({ endsAt: 1_000 + 5_000 }, 1_000)).toBe('1 min');
    expect(sleepLeftText({ endsAt: 1_000 }, 5_000)).toBe('1 min');
  });

  it('says the end of the track, or nothing when off', () => {
    expect(sleepLeftText({ endsAt: null }, 0)).toBe('end of track');
    expect(sleepLeftText(null, 0)).toBeNull();
  });

  it('names each choice as the sheet does', () => {
    expect([15, 30, 45, 60, 'end'].map((c) => sleepChoiceText(c as 15))).toEqual(['15 min', '30 min', '45 min', '1 hour', 'End of track']);
  });
});
