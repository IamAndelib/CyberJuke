/**
 * Offline the only music that plays is liked songs saved on the phone (the listening cache),
 * and whatever the current track still has buffered. A command that would start something new
 * is checked up front; a refused one never reaches native or the web player (its state stays as
 * it was), and `refuse` says why:
 *  - a list, from wherever it was started, plays its saved songs, from the tapped one; when that
 *    one isn't saved, 'unsaved' for a liked song, 'offline' for anything else;
 *  - Next while the next song is loaded to its end or a saved one is ahead (native goes to it, past the unsaved ones: OfflineNext.kt),
 *    Previous and a tap in Up next only onto a saved song ('unsaved' for a liked one);
 *  - with nothing loaded, Add to queue starts a list (the players do), so the list rule (not before
 *    native's first state: it goes to it, a queue edit, as its queue may be a restored session);
 *  - with something loaded (or before native's first state), Add to queue only of its saved songs;
 *    with none saved it is refused as a list is (D3, which QB8 moved to Add to queue);
 *  - resuming the current track (Play, or the play/pause button while paused) only when it plays
 *    offline ([playsOffline]): saved, or with audio loaded ahead (native plays from its buffer
 *    and says "Signal lost…" if that runs out). The track the app reopens on has none loaded:
 *    unsaved, it is refused like its row ('unsaved' for a liked song, 'offline' for the rest).
 * Pausing (also during the wait for the network), seeking, queue edits (Add to queue as above) and settings always go through.
 */
import { UP_NEXT_MAX } from '../core/guards';
import type { Track } from '../data/model';
import { isSaved, savedQueue, savedTracks } from '../stores/savedOffline';
import { RESTART_MS } from './queue';
import { isEmpty, livePosition, wantsPlay, type Player, type PlayerState } from './types';

/**
 * Offline, Next has somewhere to go: the next song, loaded to its end, or a saved song ahead (with Repeat all, anywhere in the queue but here).
 * Up next holds the first UP_NEXT_MAX rows; when full, the rest ahead is in the queue too (a whole station
 * on the way): after this song in play order.
 */
function playsAhead(s: Pick<PlayerState, 'upNext' | 'queue' | 'index' | 'repeat' | 'nextLoaded'>, saved: ReadonlySet<string>): boolean {
  if (s.nextLoaded || s.upNext.some((u) => isSaved(u.track, saved))) return true;
  if (s.repeat === 'all') return s.queue.some((t, i) => i !== s.index && isSaved(t, saved));
  return s.upNext.length >= UP_NEXT_MAX && s.queue.some((t, i) => i > s.index && isSaved(t, saved));
}

/**
 * Offline, the current track plays: it is saved on the phone, has audio loaded past where it is,
 * or is playing. Its row is dimmed otherwise, and Play refused.
 */
export function playsOffline(s: Pick<PlayerState, 'current' | 'isPlaying' | 'bufferedAheadMs'>, saved: ReadonlySet<string>): boolean {
  return s.isPlaying || s.bufferedAheadMs > 0 || isSaved(s.current, saved);
}

export type OfflineRefusal = 'unsaved' | 'offline';

interface OfflinePolicy {
  online(): boolean;
  /** Audio ids (audioIdOf) of the liked songs saved whole on the phone. */
  saved(): ReadonlySet<string>;
  /** Whether `t` is liked (a liked song not saved yet says so). */
  liked(t: Track): boolean;
  /** Show why a command was refused. */
  refuse(why: OfflineRefusal): void;
}

export function offlineGuard(p: Player, o: OfflinePolicy): Player {
  const done = Promise.resolve();
  const refused = (why: OfflineRefusal) => {
    o.refuse(why);
    return done;
  };
  /** Why `t` doesn't play offline: a liked song isn't saved yet, anything else needs a connection. */
  const why = (t: Track | null | undefined): OfflineRefusal => (t && o.liked(t) ? 'unsaved' : 'offline');
  /** Online, or `t` saved: run it; else refused. */
  const onto = (t: Track | null | undefined, run: () => Promise<void>) => (o.online() || isSaved(t, o.saved()) ? run() : refused(why(t)));
  /**
   * The song Previous lands on: in its first seconds the nearest one before that plays (offline, a saved one), from
   * the first going round to the last with Repeat all if it plays; else this one from its start. As the player's
   * Previous does (P1; Repeat one counts as off; offline, native's previousTarget).
   */
  const behind = () => {
    const s = p.state.peek();
    if (livePosition(s) >= RESTART_MS) return s.current;
    const plays = (t: Track | undefined) => !!t && (o.online() || isSaved(t, o.saved()));
    if (s.index > 0) return s.queue.slice(0, s.index).reverse().find(plays) ?? s.current;
    const last = s.repeat === 'all' ? s.queue.at(-1) : undefined;
    return plays(last) ? last : s.current;
  };
  /** Online, or the current track plays offline: run it; else refused as its row would be. */
  const resume = (run: () => Promise<void>) => {
    const s = p.state.peek();
    if (o.online() || playsOffline(s, o.saved())) return run();
    return refused(why(s.current));
  };
  const playList: Player['playList'] = (tracks, start, ctx, opts) => {
    if (o.online()) return p.playList(tracks, start, ctx, opts);
    const q = savedQueue(tracks, start, o.saved());
    if (q) return p.playList(q.tracks, q.start, ctx, opts);
    return refused(why(tracks[start]));
  };
  return {
    ...p,
    play: () => resume(() => p.play()),
    // Playing (or waiting for the network to resume), it pauses: always.
    toggle: () => (wantsPlay(p.state.peek()) ? p.toggle() : resume(() => p.toggle())),
    playList,
    // Offline only the saved songs, or refused as a list is (D3); with nothing loaded, they start a list (Q3).
    addToQueue: (tracks) => {
      const some = o.online() ? tracks : savedTracks(tracks, o.saved());
      if (!o.online() && !some.length) return refused(why(tracks[0]));
      return isEmpty(p.state.peek()) ? playList(some, 0) : p.addToQueue(some);
    },
    next: () => {
      const s = p.state.peek();
      return o.online() || playsAhead(s, o.saved()) ? p.next() : refused(why(s.upNext[0]?.track));
    },
    prev: () => onto(behind(), () => p.prev()),
    skipTo: (index, expectId) => onto(p.state.peek().queue[index], () => p.skipTo(index, expectId)),
  };
}
