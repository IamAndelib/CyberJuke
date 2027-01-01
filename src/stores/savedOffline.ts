/**
 * Which liked songs are saved whole on the phone, by audio id (the native listening cache: a
 * video id, or `mp3:<file>` for a Jukebox MP3, core/guards audioIdOf). Offline they are the only
 * music that plays. Native reports the set (player/listeningCache: at start and on
 * `cacheChanged`); in the browser nothing is ever saved, so it stays empty.
 */
import { computed, signal } from '@preact/signals';
import { audioIdOf, isLocalTrack, isAudioId } from '../core/guards';
import { keepSet } from '../core/unique';
import type { Track } from '../data/model';
import { likedShown } from './library';

/** Audio ids of the liked songs saved whole on the phone. */
export const savedOffline = signal<ReadonlySet<string>>(new Set());

/** Native saves no more liked songs: the phone has under 1 GB free. */
export const phoneFull = signal(false);

/** What native reports; the signal changes only when the set does. */
export function setSavedOffline(audioIds: readonly unknown[], lowSpace = false): void {
  phoneFull.value = lowSpace;
  savedOffline.value = keepSet(savedOffline.peek(), audioIds.filter(isAudioId));
}

/** The liked songs that play offline, in Liked's order (those Liked shows: hidden NSFW songs aren't offered). */
export const savedLiked = computed<Track[]>(() => {
  const saved = savedOffline.value;
  return likedShown.value.filter((t) => isSaved(t, saved));
});

/** Whether `t` plays offline. */
export function isSaved(t: Track | null | undefined, saved: ReadonlySet<string> = savedOffline.peek()): boolean {
  // A song from a folder on the phone always plays offline.
  if (isLocalTrack(t)) return true;
  const id = audioIdOf(t);
  return !!id && saved.has(id);
}

/** Offline, the songs of `tracks` that play: the saved ones, in order. */
export function savedTracks(tracks: readonly Track[], saved: ReadonlySet<string>): Track[] {
  return tracks.filter((t) => isSaved(t, saved));
}

/**
 * Offline, a list (from wherever it was started) plays only its saved songs, from the tapped
 * one: those of `tracks` that are saved, and where `tracks[start]` is among them. Null when the
 * tapped one isn't saved (nothing to start from).
 */
export function savedQueue(tracks: readonly Track[], start: number, saved: ReadonlySet<string>): { tracks: Track[]; start: number } | null {
  if (!isSaved(tracks[start], saved)) return null;
  return { tracks: savedTracks(tracks, saved), start: savedTracks(tracks.slice(0, start), saved).length };
}
