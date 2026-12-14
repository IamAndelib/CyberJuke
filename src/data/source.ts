import type { Track } from './model';

/** Opaque pagination cursor: the API's own (the post id a page starts after). */
export type Cursor = string;

export interface Page {
  tracks: Track[];
  cursor: Cursor | null;
}

/** A catalog fetch under way: its tracks so far and where its next page starts. */
export interface CatalogLoad {
  tracks: Track[];
  cursor: Cursor | null;
  /** Aborted: the fetch stops (a sign-in or sign-out). */
  signal?: AbortSignal;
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
   * The whole catalog, newest first, NSFW included (callers filter). With `since`,
   * only tracks posted after that instant (for incremental refreshes). `load` holds what
   * has come so far: given again after a failure, the fetch goes on from there.
   */
  catalog(since?: Date, load?: CatalogLoad): Promise<Track[]>;
  /** Optional: drop cached results so a pull-to-refresh fetches fresh data. */
  invalidate?(): void;

  // Optional, for a source that can do them (CyberspaceSource does); without them the app
  // simply has no new-tracks check.
  /** Drop everything cached, including what a refresh keeps (a sign-in or sign-out). */
  invalidateAll?(): void;
  /** How many posts are newer than `since`, and the newest one's time (the new-tracks check). */
  newerThan?(since: string, opts?: { includeNsfw?: boolean }): Promise<{ count: number; newest: string | null }>;
  /** Told the newest post's time whenever the first Latest page loads. */
  onLatest?: ((newest: string) => void) | undefined;
  /** A genre's tracks from the catalog, which the app has anyway: no request per genre. */
  genreTracks?: ((genre: string) => Promise<Track[]>) | undefined;
}
