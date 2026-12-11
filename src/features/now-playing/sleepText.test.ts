import { describe, expect, it } from 'vitest';
import { SLEEP_CHOICES, sleepChoiceText, sleepCountdown } from './sleepText';

describe('sleep timer text (P1)', () => {
  it('counts down minutes and seconds, minutes in two digits as on the widget, rounded up so it shows 00:00 only at the end', () => {
    expect(sleepCountdown({ endsAt: 1_000 + 14 * 60_000 + 32_000 }, 1_000, null)).toBe('14:32');
    expect(sleepCountdown({ endsAt: 1_000 + 14 * 60_000 + 31_200 }, 1_000, null)).toBe('14:32');
    expect(sleepCountdown({ endsAt: 1_000 + 5_000 }, 1_000, null)).toBe('00:05');
    expect(sleepCountdown({ endsAt: 1_000 }, 5_000, null)).toBe('00:00');
  });

  it('shows hours past an hour', () => {
    expect(sleepCountdown({ endsAt: 90 * 60_000 }, 0, null)).toBe('1:30:00');
    expect(sleepCountdown({ endsAt: 60 * 60_000 }, 0, null)).toBe('1:00:00');
    expect(sleepCountdown({ endsAt: 60 * 60_000 - 1_000 }, 0, null)).toBe('59:59');
  });

  it('counts down the song for End of track, and nothing when off', () => {
    expect(sleepCountdown({ endsAt: null }, 0, 134_000)).toBe('02:14');
    expect(sleepCountdown({ endsAt: null }, 0, null)).toBe('--:--');
    expect(sleepCountdown(null, 0, 134_000)).toBeNull();
  });

  it("names the wheel's choices: 5, 10, 15, then quarter hours to an hour, 1 h 30, 2 hours, End of track", () => {
    expect(SLEEP_CHOICES.map(sleepChoiceText)).toEqual(['5 min', '10 min', '15 min', '30 min', '45 min', '1 hour', '1 h 30', '2 hours', 'End of track']);
  });
});
