import { describe, expect, it } from 'vitest';
import { OFFLINE, stillPlays } from './offlineText';

describe('what still plays offline', () => {
  it('names liked songs, local songs or both, and nothing when neither', () => {
    expect(stillPlays(true, false)).toBe('liked tracks');
    expect(stillPlays(false, true)).toBe('local tracks');
    expect(stillPlays(true, true)).toBe('liked and local tracks');
    expect(stillPlays(false, false)).toBeNull();
    expect(OFFLINE.bannerPlays('liked and local tracks')).toBe('[ offline ] no carrier · your liked and local tracks still play');
  });
});
