/**
 * Every way the UI starts a list goes through here, with a play context (C2) saying
 * where it came from and how it continues:
 *  - 'radio' for feeds and results (Home, Most saved, Search, Global): the tapped track,
 *    then similar ones; with Autoplay off, the feed from the tapped track on instead (as
 *    Spotify plays a playlist), or it would stop after one song;
 *  - 'list' for lists (Album, Liked, History, a genre, an artist, Play/Shuffle): the
 *    list in order, then similar ones.
 */
import type { Track } from '../data/model';
import { playableNow, player, type PlayContext } from '../player';
import { settings } from '../stores/library';

export const radio = (label: string): PlayContext => ({ label, mode: 'radio' });
export const list = (label: string): PlayContext => ({ label, mode: 'list' });

/** Start `tracks` at `i`: a new queue, unshuffled unless `shuffle` (S1). */
export function playFrom(tracks: Track[], i: number, ctx: PlayContext, opts?: { shuffle?: boolean }): Promise<void> {
  return player.playList(tracks, i, ctx.mode === 'radio' && !settings.peek().autoplay ? list(ctx.label) : ctx, opts);
}

/**
 * P3, the Play and Shuffle buttons: Play plays in order (a new queue starts unshuffled, S1);
 * Shuffle starts shuffled from a random track (SH1), in the same one call. Offline only the
 * list's saved songs play; with none, neither changes anything.
 */
export async function playAll(all: Track[], { shuffle, ctx }: { shuffle: boolean; ctx: PlayContext }): Promise<void> {
  const tracks = all.length ? playableNow(all) : null;
  if (!tracks?.length) return;
  if (shuffle) await playFrom(tracks, Math.floor(Math.random() * tracks.length), ctx, { shuffle: true });
  else await playFrom(tracks, 0, ctx);
}

/**
 * P2: a feed shows the first pages, but playing it uses the whole list: the loaded
 * rows (in their order, so the tapped index holds), then the rest of `all` after them.
 */
export function withRest(loaded: Track[], all: Track[]): Track[] {
  if (all.length <= loaded.length && loaded.every((t, i) => all[i] === t)) return loaded;
  const have = new Set(loaded.map((t) => t.id));
  const rest = all.filter((t) => !have.has(t.id));
  return rest.length ? [...loaded, ...rest] : loaded;
}
