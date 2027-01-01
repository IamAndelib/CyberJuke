import { describe, expect, it } from 'vitest';
import { likedCountText } from './likedCount';

describe("Liked's subtitle: its count, and how many play offline", () => {
  it('says how many play offline while some are not saved yet', () => {
    expect(likedCountText(42, 30)).toBe('42 tracks (30 playable offline)');
    expect(likedCountText(1, 0)).toBe('1 track (0 playable offline)');
    // Under 1 GB free native saves no more: say why the number stays.
    expect(likedCountText(42, 30, true)).toBe('42 tracks (30 playable offline, phone nearly full)');
    // Past the 2,000 the player saves, the count is still what is saved.
    expect(likedCountText(2500, 2000)).toBe('2500 tracks (2000 playable offline)');
  });

  it('with every one saved, just the count', () => {
    expect(likedCountText(42, 42)).toBe('42 tracks');
    expect(likedCountText(42, 42, true)).toBe('42 tracks');
    expect(likedCountText(1, 1)).toBe('1 track');
    expect(likedCountText(0, 0)).toBe('0 tracks');
    // Can't happen (the saved ones are counted among those Liked shows), but more saved than shown would still read as all.
    expect(likedCountText(40, 41)).toBe('40 tracks');
  });
});
