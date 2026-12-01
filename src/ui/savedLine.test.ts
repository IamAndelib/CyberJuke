import { describe, expect, it } from 'vitest';
import { savedLineText } from './savedLine';

const at = { online: true, connection: 'wifi' as const, mobileData: false };

describe("Liked's line: what plays offline", () => {
  it('all saved', () => {
    expect(savedLineText({ ...at, n: 40, done: 40 })).toBe('All 40 tracks saved to play offline');
  });

  it('the rest, as things stand: saving now, waiting for Wi-Fi, or for a connection', () => {
    expect(savedLineText({ ...at, n: 40, done: 38 })).toBe('38 of 40 tracks saved to play offline · saving the rest now');
    expect(savedLineText({ ...at, connection: 'cellular', n: 40, done: 38 })).toBe('38 of 40 tracks saved to play offline · the rest save on Wi-Fi');
    expect(savedLineText({ ...at, connection: 'cellular', mobileData: true, n: 40, done: 38 })).toBe('38 of 40 tracks saved to play offline · saving the rest now');
    expect(savedLineText({ ...at, online: false, n: 40, done: 38 })).toBe("38 of 40 tracks saved to play offline · the rest save when you're online");
  });

  it('past the 2,000 the player takes, only the newest save', () => {
    expect(savedLineText({ ...at, n: 2500, done: 1200 })).toBe('1200 of 2500 tracks saved to play offline · saving the rest now · only the 2,000 newest save');
    expect(savedLineText({ ...at, n: 2500, done: 2000 })).toBe('2000 of 2500 tracks saved to play offline · only the 2,000 newest save');
  });
});
