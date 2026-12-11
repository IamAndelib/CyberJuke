/**
 * Every way the UI starts a list goes through here, with a play context saying where it came
 * from and how it continues:
 *  - 'radio', an endless queue (S2): a song tapped in a feed or results (Home, Top picks,
 *    Search, Global) plays as its radio (mode 'song'), the rest of the list not queued, and keeps
 *    going only while Autoplay is on (D28); a station's round and Home's Shuffle play whole and
 *    keep loading more, whatever the Autoplay setting;
 *  - 'list' for lists (Album, Liked, History, a genre, an artist, Play/Shuffle): the list in
 *    order, then with Autoplay on similar ones.
 */
import type { Track } from '../data/model';
import { canStartPlayback, isPlaying, playableNow, player, type PlayContext } from '../player';
import { stationLabel, stationOfTrackId, stationQueue, type Station } from '../player/radio';
import { nowPlayingOpen } from './nav';

export const radio = (label: string): PlayContext => ({ label, mode: 'radio' });
/** A list; `key` (a playlist's or album's id) tells it apart from another of the same name. */
export const list = (label: string, key?: string): PlayContext => (key ? { label, mode: 'list', key } : { label, mode: 'list' });

/** How many lists the UI has started: a Play that waited for its list to load plays only if none started meanwhile. */
let started = 0;
export const startedSoFar = (): number => started;

/**
 * A row tap: start `tracks` at `i`, a new queue, unshuffled (S1); in a radio, the tapped song alone, as its radio (D28),
 * named as YouTube Music names it ("<title> radio") and still the feed's list for its rows (`key`, listKey).
 * The song playing, tapped in another list, starts over like any other row, as other players do: the restart shows
 * the list changed.
 */
export function playFrom(tracks: Track[], i: number, ctx: PlayContext): Promise<void> {
  started++;
  if (ctx.mode !== 'radio') return player.playList(tracks, i, ctx);
  const t = tracks[i]!;
  return player.playList([t], 0, { label: `${t.title} radio`, mode: 'song', key: listKey(ctx) });
}

/**
 * A song's ⋯ → Start radio: that song, then similar songs without end, in place of what plays (YouTube Music's Start radio).
 * A station's song (in Liked, say) tunes in to its station from that song: the station is its radio.
 */
export function startRadio(t: Track): Promise<void> {
  const station = stationOfTrackId(t.id);
  if (station) return tuneStation(station, t);
  started++;
  return player.playList([t], 0, { label: `${t.title} radio`, mode: 'song' });
}

/**
 * A list's play context as one string, to tell lists apart (TrackRow: is the playing song from this list?): its key, else
 * its mode and name. A song tapped in a feed plays as `song` (D28) keyed by that feed's `radio` rows: the same list.
 */
export const listKey = (ctx: PlayContext | null): string => (ctx ? (ctx.key ?? `${ctx.mode === 'song' ? 'radio' : ctx.mode}:${ctx.label}`) : '');

/**
 * A found song (row `i` of `rows`, Here search's hits) plays `all`, the list it was found in,
 * from that song. One that has just left that list plays the hits from it, never the list from
 * its first song.
 */
export function playWithin(all: Track[], rows: Track[], i: number, ctx: PlayContext): Promise<void> {
  const at = all.findIndex((t) => t.id === rows[i]?.id);
  return at < 0 ? playFrom(rows, i, ctx) : playFrom(all, at, ctx);
}

/**
 * P3, the Play and Shuffle buttons (and a station's round, Home's Shuffle): the whole list. Play plays in order (a new queue starts unshuffled, S1);
 * Shuffle starts shuffled from a random track (SH1), in the same one call. Offline only the
 * list's saved songs play; with none, neither changes anything.
 */
export async function playAll(all: Track[], { shuffle, ctx }: { shuffle: boolean; ctx: PlayContext }): Promise<void> {
  const tracks = all.length ? playableNow(all) : null;
  if (!tracks?.length) return;
  started++;
  if (shuffle) await player.playList(tracks, Math.floor(Math.random() * tracks.length), ctx, { shuffle: true });
  else await player.playList(tracks, 0, ctx);
}

/** A tap on the song or station playing: playing, Now Playing opens; paused, it plays on. */
export function openOrPlay(): void {
  if (isPlaying.peek()) nowPlayingOpen.value = true;
  else void player.play();
}

/**
 * Tune in to a station: a round of it as an endless radio, starting with `first` (a song of it found with Here) when
 * given. Offline, canStartPlayback says so.
 */
export async function tuneStation(s: Station, first?: Track): Promise<void> {
  if (!canStartPlayback()) return;
  const round = stationQueue(s, first?.ytId);
  await playAll(first ? [first, ...round.filter((x) => x.id !== first.id)] : round, { shuffle: false, ctx: radio(stationLabel(s)) });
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
