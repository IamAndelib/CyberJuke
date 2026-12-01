import { plural } from '../core/text';
import { BRIDGE_MAX_ITEMS } from '../player/native';
import type { Connection } from '../core/network';

/**
 * Liked's line (under its count): how many of its songs play offline, and what happens to the rest as things
 * stand: saving now (online, on Wi-Fi or with Save liked tracks on mobile data on), on Wi-Fi (on mobile data without
 * it), or once online. The player saves only the newest BRIDGE_MAX_ITEMS likes.
 */
export function savedLineText(s: { n: number; done: number; online: boolean; connection: Connection; mobileData: boolean }): string {
  if (s.done >= s.n) return `All ${plural(s.n, 'track')} saved to play offline`;
  const parts = [`${s.done} of ${plural(s.n, 'track')} saved to play offline`];
  if (s.done < Math.min(s.n, BRIDGE_MAX_ITEMS)) {
    if (!s.online) parts.push("the rest save when you're online");
    else if (s.connection === 'cellular' && !s.mobileData) parts.push('the rest save on Wi-Fi');
    else parts.push('saving the rest now');
  }
  if (s.n > BRIDGE_MAX_ITEMS) parts.push(`only the ${BRIDGE_MAX_ITEMS.toLocaleString('en')} newest save`);
  return parts.join(' · ');
}
