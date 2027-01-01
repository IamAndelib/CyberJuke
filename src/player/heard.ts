/**
 * Recently played is the page's to write. While there is no page (the app swiped away, or music started from a headset or
 * the widget) native keeps what plays, and the page takes it in when it opens.
 */
import { auth } from '../data/auth';
import { addHeard } from '../stores/library';
import type { HistoryEntry } from '../stores/history';
import { JukePlayer } from './native';
import { namedTrack } from './nativePlayer';

export async function recordHeard(now = Date.now()): Promise<void> {
  // The login can't be read for now, so neither whose the members-only songs are: they wait for the next start.
  if (auth.loginUnread()) return;
  const r = await JukePlayer.heard();
  const heard = Array.isArray(r?.heard) ? r.heard : [];
  const plays: HistoryEntry[] = [];
  for (const h of heard) {
    const track = h && Number.isFinite(h.at) ? namedTrack(h.track) : null;
    // Newest first, as Recently played is.
    if (track) plays.unshift({ track, playedAt: Math.min(h.at, now) });
  }
  // Only now may native forget them: the app closed before this, they come again at the next start.
  if (heard.length && (await addHeard(plays))) await JukePlayer.heardSaved();
}
