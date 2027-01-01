import { plural } from '../core/text';

/**
 * Liked's subtitle: its count, and how many of them play offline until every one does ("42 tracks (30 playable offline)").
 * `full`: native saves no more, as the phone has under 1 GB free.
 */
export function likedCountText(n: number, done: number, full = false): string {
  return done >= n ? plural(n, 'track') : `${plural(n, 'track')} (${done} playable offline${full ? ', phone nearly full' : ''})`;
}
