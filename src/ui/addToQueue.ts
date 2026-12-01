import type { Track } from '../data/model';
import { online } from '../core/network';
import { plural } from '../core/text';
import { isEmpty, player } from '../player';
import { savedOffline, savedTracks } from '../stores/savedOffline';
import { toast } from '../stores/toast';
import { settleClose } from './playerShown';

/**
 * Add to queue (QB1) and its toast, for a song's menu or a whole album or playlist (`count`: "Added 12 tracks to
 * queue"; `loaded`: a list that couldn't load whole, "Added the 100 loaded tracks to queue"); offline only the saved songs go in (the player's offline guard). With nothing loaded it starts them
 * (Q3), unless that was refused (offline: the refusal says why). Before native's first state, its queue may be a
 * restored session (isEmpty is false): the songs are queued there, not played.
 */
export function addToQueue(tracks: Track[], { count = false, loaded = false } = {}): void {
  // A player closed a moment ago is cleared first: the queue edit starts afresh (Q3).
  settleClose();
  const empty = isEmpty(player.state.peek());
  const n = online.peek() ? tracks.length : savedTracks(tracks, savedOffline.peek()).length;
  // Said first, so a refusal (offline, an unsaved song, D3) replaces it with why.
  if (!empty && n) toast(loaded ? `Added the ${plural(n, 'loaded track')} to queue` : count ? `Added ${plural(n, 'track')} to queue` : 'Added to queue');
  const added = player.addToQueue(tracks);
  if (empty) void added.then(() => player.state.peek().current && toast('Playing'));
}
