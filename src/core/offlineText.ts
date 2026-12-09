/**
 * Every offline line the app shows, in one voice (the terminal style of `[ NO CARRIER ]`
 * and "Feeling lucky?"), so they stay consistent. Offline the only music that plays is liked
 * songs saved on the phone and local songs, so they say which when some are (stillPlays), and
 * "connect" otherwise. Here in core because the player's toasts use them as well as the
 * screens.
 */
export const OFFLINE = {
  /** The bar at the top while the device is offline (wrapped, the · stays on the first line). */
  banner: '[ offline ] no carrier\u00a0· connect to play',
  /** The bar while offline with songs that still play (stillPlays; it opens Library). */
  bannerPlays: (what: string) => `[ offline ] no carrier\u00a0· your ${what} still play`,
  /** The state a list shows instead of its rows (OfflineGate). */
  glyph: '[ NO CARRIER ]',
  title: "Line's dead",
  jukebox: 'Connect to the internet to load the Jukebox.',
  global: 'Connect to the internet to search Global.',
  redial: 'Redial',
  /** Redial's name for a screen reader, which may not know the word. */
  redialLabel: 'Redial, try again',
  /** A tap that would play something. */
  tap: 'No carrier. Connect to play.',
  /** The same with songs that still play: its button opens Library. */
  tapPlays: (what: string) => `No carrier. Your ${what} still play.`,
  libraryAction: 'Library',
  /** A liked song not saved on the phone yet, tapped offline. */
  notSaved: 'Not saved yet. Needs a connection.',
  /** The connection dropped mid-track and the player won't pick up by itself. */
  lostWaits: "Signal lost. Press play once you're back online.",
  /** In place of the time (Now Playing) and the artist (mini player) while native waits for the network. */
  waiting: 'Waiting for carrier…',
  /** The end of a list with more to come, while offline (it loads by itself once back). */
  moreLater: "No carrier. More loads when you're back.",
  /** Said to a screen reader for a moment once the connection is back (the bar's live region). */
  backOnline: 'CONNECT. Back online.',
  /** Home's Shuffle while offline with liked songs saved: they play. */
  heroKicker: 'No carrier',
  heroLiked: 'Shuffle liked tracks',
  heroLikedSub: 'Saved on this phone · plays offline',
  /** Redial tapped while still offline. */
  redialAgain: 'Still no carrier. Connect, then Redial.',
  /** A pull to refresh while offline. */
  pullAgain: 'No carrier. Connect, then refresh.',
  lyrics: "No carrier. Lyrics load when you're back online.",
} as const;

/** What still plays offline, as the offline lines name it: liked songs saved, local songs, both, or nothing. */
export function stillPlays(liked: boolean, local: boolean): string | null {
  return liked && local ? 'liked and local tracks' : liked ? 'liked tracks' : local ? 'local tracks' : null;
}

/** Offline, a song that couldn't load was passed over for the next saved one. */
export const skippedOffline = (title: string): string => `No carrier. Skipped “${title}”: not saved on this phone.`;

/** Offline, a page of Global's (an album, a playlist, a list) that can't load: what it would load. */
export const loadThis = (what: string): string => `Connect to the internet to load this ${what}.`;

/** Offline, an artist page's Global section (More by, Albums) that can't load: what it would load. */
export const loadByArtist = (what: string): string => `Connect to the internet to load ${what} by this artist.`;

/** The connection dropped mid-track; the player picks up by itself once it's back. */
export const signalLost = (title: string): string => `Signal lost. “${title}” picks up when you're back.`;
