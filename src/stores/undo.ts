/**
 * M1: actions that take something away come with an Undo toast, and Undo puts the item
 * back exactly where it was. Use these from the UI rather than the bare toggles.
 */
import type { Track } from '../data/model';
import { hasAudio } from '../core/guards';
import {
  type Removed,
  clearRecent,
  isFavoriteArtist,
  isFavoriteGenre,
  isLiked,
  removeFavoriteArtist,
  removeFavoriteGenre,
  restoreFavoriteArtist,
  restoreFavoriteGenre,
  restoreHistory,
  restoreLike,
  toggleFavoriteArtist,
  toggleFavoriteGenre,
  toggleLike,
  unlike,
} from './library';
import { glowRow } from './glow';
import { toast } from './toast';
import { PLAYLISTS_MAX, PLAYLIST_MAX_SONGS, addAllToPlaylist, createPlaylist, playlistHas, playlists, removeAllFromPlaylist, removeFromPlaylist, restoreToPlaylist } from './playlists';

const UNDO = 'Undo';

/** How long a short note shows: an "added" (undone by tapping again) or "still loading". */
const BRIEF_MS = 1800;

/** Like or unlike; an unlike can be undone. Returns the new liked state. */
export function toggleLikeWithUndo(track: Track): boolean {
  // A track not known yet (a placeholder while the player's list resolves) can't be saved.
  if (!hasAudio(track) && !isLiked(track.id)) {
    toast('Still loading this track. Try again in a moment.', BRIEF_MS);
    return false;
  }
  if (!isLiked(track.id)) {
    toggleLike(track);
    toast('Added to Liked', BRIEF_MS);
    return true;
  }
  const r = unlike(track.id);
  if (r) toast('Removed from Liked', undefined, { label: UNDO, run: () => (restoreLike(r), glowRow('liked', r.item.id)), ...(r.item.membersOnly && { membersOnly: true }) });
  return false;
}

/** Favourite or unfavourite [name] through [f]; an unfavourite can be undone. Returns the new state. */
function toggleFavoriteWithUndo(
  name: string,
  f: { is: (name: string) => boolean; add: (name: string) => unknown; remove: (name: string) => Removed<string> | null; restore: (r: Removed<string>) => void },
): boolean {
  if (!f.is(name)) {
    f.add(name);
    toast(`${name} added to Favourites`, BRIEF_MS);
    return true;
  }
  const r = f.remove(name);
  if (r) toast(`${name} removed from Favourites`, undefined, { label: UNDO, run: () => f.restore(r) });
  return false;
}

const GENRE = { is: isFavoriteGenre, add: toggleFavoriteGenre, remove: removeFavoriteGenre, restore: restoreFavoriteGenre };
const ARTIST = { is: isFavoriteArtist, add: toggleFavoriteArtist, remove: removeFavoriteArtist, restore: restoreFavoriteArtist };

export const toggleFavoriteGenreWithUndo = (name: string): boolean => toggleFavoriteWithUndo(name, GENRE);
export const toggleFavoriteArtistWithUndo = (name: string): boolean => toggleFavoriteWithUndo(name, ARTIST);

/** Clear listening history, with Undo. */
export function clearHistoryWithUndo(): void {
  const old = clearRecent();
  if (!old.length) return;
  toast('Listening history cleared', undefined, {
    label: UNDO,
    run: () => restoreHistory(old),
    ...(old.some((e) => e.track.membersOnly) && { membersOnly: true }),
  });
}

const playlistName = (id: string) => playlists.peek().find((p) => p.id === id)?.name ?? 'the playlist';

/** Undo of adding [added] to playlist [id]: they come out again. */
function undoAdd(id: string, added: readonly Track[]) {
  return { label: UNDO, run: () => removeAllFromPlaylist(id, added.map((t) => t.id)), ...(added.some((t) => t.membersOnly) && { membersOnly: true }) };
}

/**
 * Adds [tracks] (a song, or a whole album or playlist) to playlist [id], in order, those not in it yet: "Added to
 * Night drive", and Undo takes them out again. When none could be added, says why (already in it, or full).
 */
export function addToPlaylistWithUndo(id: string, tracks: readonly Track[]): void {
  const name = playlistName(id);
  if (!playlists.peek().some((p) => p.id === id)) return;
  const added = addAllToPlaylist(id, tracks);
  const full = `${PLAYLIST_MAX_SONGS.toLocaleString('en')} tracks at most`;
  // Some still not in it: the limit cut it short. How many went in, and why.
  if (added.length && tracks.some((t) => !playlistHas(id, t.id))) toast(`Added ${added.length} of ${tracks.length} to ${name} · it's full (${full})`, undefined, undoAdd(id, added));
  else if (added.length) toast(`Added to ${name}`, undefined, undoAdd(id, added));
  else if (tracks.every((t) => playlistHas(id, t.id))) toast(`Already in ${name}`, BRIEF_MS);
  else toast(`${name} is full: ${full}`);
}

/**
 * A new playlist made from [tracks] (Add to playlist's New playlist): "Added to Road trip", and
 * Undo takes the songs out but keeps the playlist. Returns its id, or null when none was made.
 */
export function createWithSongsWithUndo(name: string, tracks: readonly Track[]): string | null {
  const r = createPlaylist(name, tracks);
  if (r.result === 'full') {
    toast(`You have ${PLAYLISTS_MAX} playlists, the most there can be`);
    return null;
  }
  if (r.result !== 'created') return null;
  toast(`Added to ${playlistName(r.id)}`, undefined, undoAdd(r.id, tracks));
  return r.id;
}

/** Takes song [trackId] out of playlist [id] (Edit songs' ✕): "Removed from Night drive", and Undo puts it back. */
export function removeFromPlaylistWithUndo(id: string, trackId: string): void {
  const name = playlistName(id);
  const r = removeFromPlaylist(id, trackId);
  if (r) toast(`Removed from ${name}`, undefined, { label: UNDO, run: () => (restoreToPlaylist(id, r), glowRow(`playlist:${id}`, r.item.id)), ...(r.item.membersOnly && { membersOnly: true }) });
}
