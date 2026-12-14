import type { Track } from './model';

/** Opaque pagination cursor: the API's own (the post id a page starts after). */
export type Cursor = string;

export interface Page {
  tracks: Track[];
  cursor: Cursor | null;
}

/** A page of the whole Jukebox, newest first. */
export interface CatalogPage {
  tracks: Track[];
  /** Where the next page starts; null at the end. */
  cursor: Cursor | null;
  /** When its oldest post was made (ms), one the app can't play too; null for a page without posts. */
  oldest: number | null;
}

/**
 * Everything in the app reads tracks through this interface (no `instanceof`); data/index.ts
 * picks what implements it.
 */
export interface TrackSource {
  latest(cursor?: Cursor | null): Promise<Page>;
  /** A genre's tracks, all in one page. */
  byGenre(genre: string): Promise<Page>;
  shuffle(n: number): Promise<Track[]>;
  /**
   * One page of the whole Jukebox, NSFW included (callers filter). `urgent`: someone waits
   * for it; the others leave room for what's on screen.
   */
  catalogPage(cursor: Cursor | null, opts?: { urgent?: boolean; signal?: AbortSignal }): Promise<CatalogPage>;
  /** Drop cached results so a pull-to-refresh fetches fresh data. */
  invalidate(): void;
  /** Drop everything cached, including what a refresh keeps (a sign-in or sign-out). */
  invalidateAll(): void;
  /** How many posts are newer than `since`, and the newest one's time (the new-tracks check). */
  newerThan(since: string): Promise<{ count: number; newest: string | null }>;
  /** Told the newest post's time whenever the first Latest page loads. */
  onLatest?: ((newest: string) => void) | undefined;
  /** A genre's tracks from the catalog, which the app has anyway: no request per genre. */
  genreTracks?: ((genre: string) => Promise<Track[]>) | undefined;
}
