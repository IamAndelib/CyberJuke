/**
 * Contract with the native Kotlin `JukePlayer` Capacitor plugin.
 * The native engineer implements exactly this; do not change it unilaterally.
 */
import { registerPlugin } from '@capacitor/core';
import type { CrossfadeMs, Quality } from '../stores/library';

/**
 * `album`: the album the track was opened from (Track.album), for the same-album rule of
 * Crossfade. Native keeps it with the last session and echoes it in `tracks`.
 * `genre`, `nsfw`: as in Track; kept and echoed the same way, for a page that doesn't know the track.
 * `mp3`: a Jukebox MP3 (Track.mp3, a latex.gg share link matching MP3_URL_RE), played
 * from that URL; its `ytId` is ''. Native keeps it with the last session and echoes it.
 * `artworkUrl` is then the post's cover (https://bunker.cyberspace.online/uploads/…).
 * `artists`: a Global song's credited artists and their channels (Track.artists, at most 10).
 * Native keeps them with the last session, echoes them in `tracks`, and sets them on the
 * radio songs it adds.
 */
export interface NativeTrack {
  id: string;
  ytId: string;
  title: string;
  artist: string;
  artworkUrl: string;
  by?: string;
  postUrl?: string;
  membersOnly?: boolean;
  nsfw?: boolean;
  genre?: string;
  album?: string;
  mp3?: string;
  local?: boolean;
  artists?: { name: string; channelId: string }[];
}
export type RepeatMode = 'off' | 'all' | 'one';
export interface NativeState {
  /**
   * isPlaying: playing or about to, as Media3's play/pause button shows it (Util.shouldShowPlayButton),
   * so also while it loads; isBuffering: it is loading.
   */
  isPlaying: boolean;
  isBuffering: boolean;
  index: number; // index into the queue (play order), -1 if empty
  trackId: string | null;
  positionMs: number;
  durationMs: number; // durationMs 0 if unknown
  shuffle: boolean;
  repeat: RepeatMode;
  queueIds: string[]; // the whole queue, in play order (omitted with queueIdsUnchanged)
  /** True when the list didn't change since the last event: queueIds is then omitted, keep the previous one. */
  queueIdsUnchanged?: boolean;
  upNextIds: string[]; // the tracks after the current one, in play order, max 50
  /** One letter per upNextIds entry: l = a list song, q = queued by you (QB1), a = autoplay. */
  upNextKinds: string;
  /**
   * K1: per upNextIds entry, its index in the queue (always sent, also with
   * queueIdsUnchanged). Up next rows are addressed by these, never by id.
   */
  upNextIndex: number[];
  /**
   * One letter per queue entry, in play order (always sent, also with queueIdsUnchanged): l = a list
   * song, q = queued by you (QB1), o = a queued track playing (it leaves the queue once another plays: a queued
   * track as in Spotify), a = autoplay.
   * A state whose kinds don't fit the queue is dropped (parseNativeState).
   */
  queueKinds: string;
  /** Native is loading more for its own Global radio (RadioFeeder): a page is on its way. */
  filling: boolean;
  /** The context the current list was started with (C2), null before the first. */
  context: { label: string; mode: 'radio' | 'song' | 'list'; key?: string } | null;
  /** The track autoplay follows (the started track, or the autoplay track tapped). */
  seedId: string | null;
  /** The current track was added by autoplay. */
  currentAuto: boolean;
  /**
   * The connection dropped and playback paused; it resumes by itself once the network is back
   * (within a few minutes). Sent again whenever it changes.
   */
  waitingForNetwork: boolean;
  /**
   * How much of the current track is loaded past the position, in ms: bufferedPosition minus
   * position, at least 0 (a restored session not loaded yet has none).
   */
  bufferedAheadMs: number;
  /** The next song is loaded to its end: offline, Next may go to it though it isn't saved. */
  nextLoaded: boolean;
  /** The sleep timer (P1): what's left of its minutes when sent, null when none runs by minutes. */
  sleepMs: number | null;
  /** The sleep timer stops the music at the playing track's end. */
  sleepEndOfTrack: boolean;
}
/** Why YouTube is refusing requests from this network (Y1). */
export type BlockReason = 'BOT_CHECK' | 'RATE_LIMIT' | 'STREAM_FORBIDDEN';
export interface BlockedEvent {
  until: number /* epoch ms */;
  reason: BlockReason;
}
/** K6: the most tracks (or ids) one call may carry, and the longest string; more is TOO_LARGE. */
export const BRIDGE_MAX_ITEMS = 2000;
export const BRIDGE_MAX_STRING = 2000;
/**
 * K2: skipToIndex, removeItem and moveItem reject with this code (changing nothing)
 * when the item at the index isn't `expectId` (or there is none: past the end).
 */
export const STALE_INDEX = 'STALE_INDEX';
/**
 * setQueue, addToQueue and addAutoplay reject the whole call ("Invalid tracks: track.ytId
 * invalid") when a track has neither a ytId of 11 characters of [A-Za-z0-9_-] nor (with
 * ytId '') an `mp3` matching MP3_URL_RE or, with `local`, a local song's id (`loc:` and 16 hex):
 * filter before calling (hasAudio).
 * More than BRIDGE_MAX_ITEMS tracks, or a string over BRIDGE_MAX_STRING, is TOO_LARGE.
 * While blocked, setQueue replaces the queue without preparing it (and resolves), and
 * play() is refused when nothing is loaded. trackError is never sent for blocks.
 */
interface JukePlayerPlugin {
  /**
   * A new queue, replacing the whole one (S1); autoplay starts over from the start track (a Global
   * one gets its radio natively). Unshuffled, or with `shuffle` (a Shuffle button) shuffled with the
   * start track first (SH1). `positionMs` only for the song playing, tapped in another list (it starting the list): if
   * still playing (not ended), that item stays loaded and plays on, and the result is kept (no prepare, no refusal during
   * a back-off); else the list starts at it from 0 after an end, or from `positionMs`.
   */
  setQueue(o: {
    tracks: NativeTrack[];
    startIndex: number;
    positionMs?: number;
    playWhenReady: boolean;
    shuffle: boolean;
    context?: { label: string; mode: 'radio' | 'song' | 'list'; key?: string };
  }): Promise<void>;
  /**
   * More songs for `seedId` (after queueLow): suggestions on a list, the queue's own songs on an endless one
   * (context mode `radio`, or `song` while Autoplay is on: S2, D28); dropped if the seed changed or the queue no
   * longer wants more (Stations.wantsMore).
   */
  addAutoplay(o: { tracks: NativeTrack[]; seedId: string }): Promise<void>;
  /** The Autoplay setting; off drops a list's suggestions still to come, or a song's radio's similar songs (D28), and nothing of a station or Home's Shuffle (Stations.dropOnAutoplayOff). */
  setAutoplay(o: { enabled: boolean }): Promise<void>;
  /**
   * Add to queue (QB1, QB2): at the bottom of Queued by you, right after the current song and the songs queued
   * before. The list stays whole; a copy already queued, or a suggestion, moves there instead of being added. With nothing loaded, a list (Q3).
   */
  addToQueue(o: { tracks: NativeTrack[] }): Promise<void>;
  /**
   * J2, QB9: Undo of a remove or a clear by the token removeItem or clearQueued gave: back at its places in play and list order, and
   * the same track playing if nothing moved on since. An unknown token (a new queue started) does nothing.
   */
  restore(o: { removal: number }): Promise<void>;
  /**
   * K5: remove every item with one of these ids (at most BRIDGE_MAX_ITEMS); the current one skips to the next that
   * stays, or stops. `autoOnly`: only the autoplay ones (NSFW off drops a list's suggestions, past Up next's 50 too).
   */
  removeIds(o: { ids: string[]; autoOnly?: boolean }): Promise<void>;
  /** J2: ✕, the playing track too (the next one takes its place). Resolves with the Undo token for restore. */
  removeItem(o: { index: number; expectId?: string }): Promise<{ removal: number }>;
  /** QB9: every queued song still to come goes, the playing one stays. Resolves with one Undo token for all of them, 0 for none. */
  clearQueued(): Promise<{ removal: number }>;
  /** expectId: the id at `from`. */
  moveItem(o: { from: number; to: number; expectId?: string }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seekTo(o: { positionMs: number }): Promise<void>;
  /**
   * Offline (the network callback, not the page's), Next, a song ending, the notification and
   * headphones go to the next song in `cachedIds` in play order (Repeat all wrapping), past the
   * ones not there; with none ahead, the player's own Next. trackError then has skipped and
   * kind 'network' for a song that couldn't load and was passed over.
   */
  skipToNext(): Promise<void>;
  skipToPrevious(): Promise<void>;
  /**
   * J1: a tap on a row plays it, also when paused (the caller sends play), and every row stays
   * where it is: what it jumps over is history. On an autoplay track the radio continues from it.
   */
  skipToIndex(o: { index: number; expectId?: string }): Promise<void>;
  setShuffle(o: { enabled: boolean }): Promise<void>;
  setRepeat(o: { mode: RepeatMode }): Promise<void>;
  /**
   * 'auto' steps down a notch after two stalls within 3 minutes and back up after 5 calm minutes,
   * only between tracks (QualityGovernor); an unknown value is 'auto'.
   */
  setQuality(o: { quality: Quality }): Promise<void>;
  /**
   * Crossfade: 0 (Off) or the fade, in ms, between tracks that end by themselves (not on a
   * skip or an outage; on Repeat one into the track's own start; shrunk on short tracks). Saved
   * natively; anything else rejects.
   */
  setCrossfade(o: { ms: CrossfadeMs }): Promise<void>;
  /**
   * Gapless playback (Settings, on by default). On, the next track is resolved and buffered
   * while this one plays and ExoPlayer's own transition is seamless; with Crossfade on, two
   * tracks of the same album (NativeTrack.album) go straight into each other instead of fading.
   * Off, the next track is prepared but not buffered until it becomes current (a skip costs
   * little data for it; a short pause as it starts), unless Crossfade is on. Saved natively.
   */
  setGapless(o: { enabled: boolean }): Promise<void>;
  /** Normalise volume: each track turned down by its loudness (never up). Saved natively. */
  setNormalise(o: { enabled: boolean }): Promise<void>;
  /** The sleep timer (P1): minutes 5, 10, 15, 30, 45, 60, 90 or 120, or End of track; minutes 0 without it turns it off. */
  setSleepTimer(o: { minutes: number; endOfTrack: boolean }): Promise<void>;
  getState(): Promise<NativeState>;
  /** From an Android intent extra (debuggable builds), used by the CI smoke test. */
  getLaunchOptions(): Promise<{ autoplay?: 'latest' }>;
  /** The installed versionName ("1.0.3", "1.0.3-preview") and the package that installed it (F-Droid's client, …). */
  getAppInfo(): Promise<{ version: string; installer?: string }>;
  /** The latest stable release's tag ("v1.5.1"), from github.com's /releases/latest redirect; rejects when it can't tell. */
  latestRelease(): Promise<{ tag: string }>;
  /** The network-wide back-off in force, if any (until 0 = none). */
  getBlockState(): Promise<{ until: number; reason?: string }>;
  /**
   * Y6: the IPv4 setting, for extraction and streaming alike (saved natively, applied at
   * service start). A change lifts a running back-off.
   */
  setNetworkPrefs(o: { ipv4: 'auto' | 'always' | 'off' }): Promise<void>;
  /** Lift the back-off now ("Try now"); playback it stopped resumes. */
  retryNow(): Promise<void>;
  /**
   * Whether the page has something for Android back to close (nav.ts canGoBack). While it has,
   * back comes to the page as the `backbutton` document event; at its root, Android 12+ take
   * back themselves (predictive back to home), and older Android still send it.
   */
  setCanGoBack(o: { canGoBack: boolean }): Promise<void>;
  /** For the Settings diagnostics line. */
  getNetStatus(): Promise<{
    family?: string;
    ipv4?: string;
    autoIpv4?: boolean;
    lastLimit?: { at: number; reason: string; surface: string };
  }>;
  /**
   * The listening cache: the liked songs, newest like first (at most BRIDGE_MAX_ITEMS), and which
   * of them are members-only (their audio is tagged, so a sign-out removes it). Native keeps them
   * in the cache last, and saves them so they play offline (those liked since the last call
   * first), on Wi-Fi only unless setDownloadOnMobileData is on. The upkeep calls (this, setCacheLimit, clearCache, signedOut) resolve once
   * done, and reject when there is no cache.
   * Every `ytIds` here, in cachedIds and in cacheChanged holds audio ids (isAudioId): a video id,
   * or `mp3:<file>` for a Jukebox MP3 (audioIdOf). Native drops any other entry.
   */
  setLikedIds(o: { ytIds: string[]; membersOnly: string[]; covers?: Record<string, string> }): Promise<void>;
  /** The listening cache's size; 128, 256 or 512 (anything else is 256). A smaller one evicts at once. */
  setCacheLimit(o: { mb: number }): Promise<void>;
  /** Save liked tracks on mobile data: liked songs are saved on any network, not only Wi-Fi. Off by default; needs no cache. */
  setDownloadOnMobileData(o: { enabled: boolean }): Promise<void>;
  /** Empties the listening cache (recent songs). Saved liked songs stay. Playback goes on. */
  clearCache(): Promise<void>;
  /**
   * Signed out (or starting signed out): the cached audio of every members-only track goes, and
   * none is cached again until signedIn(). Cheap when there is none.
   */
  signedOut(): Promise<void>;
  /** Signed in: members-only audio may be cached again. */
  signedIn(): Promise<void>;
  /** The liked songs saved whole on the phone, by audio id: they play offline. `lowSpace`: under 1 GB free, no more are saved. */
  cachedIds(): Promise<{ ytIds: string[]; lowSpace: boolean }>;
  /** The songs that played while no page was there (the app swiped away), oldest first, `at` in epoch ms: native gives each once. */
  heard(): Promise<{ heard: { at: number; track: NativeTrack }[] }>;
  /** What `heard()` gave is saved in Recently played. */
  heardSaved(): Promise<void>;
  /** Keep a screen area (CSS px relative to the WebView) out of the system back gesture; null clears it. */
  setGestureExclusion(rect: { left: number; top: number; width: number; height: number } | null): Promise<void>;
  /**
   * The theme: its id (`data-theme`, lowercase letters and digits) and its background, `#rgb` or
   * `#rrggbb` (anything else rejects). Kept natively: the window and the WebView open in the
   * background at the next start, before the page has loaded; the launch splash (Android 12+) and
   * the home-screen widget take the theme's colours.
   */
  setTheme(o: { id: string; background: string }): Promise<void>;
  /**
   * The theme whose home-screen icon is wanted (`'dark'`: the usual icon); a theme id, anything
   * else rejects. Native switches the launcher icon once the app is in the background and nothing
   * plays, never before.
   */
  setAppIcon(o: { theme: string }): Promise<void>;
  /** The page has rendered its first screen: the launch splash goes (natively it waits 1.5 s at most). */
  firstScreenShown(): Promise<void>;
  /** Native re-sends `tracks` when a `tracks` or `state` listener is added (K4): add `tracks` first. */
  addListener(event: 'state', cb: (s: NativeState) => void): Promise<{ remove: () => Promise<void> }>;
  /**
   * A track failed. `kind`: 'network' when the connection did (native paused on it, and picks
   * up by itself when `resumes`), 'track' when the track itself did.
   */
  addListener(
    event: 'trackError',
    cb: (e: { trackId: string; message: string; skipped: boolean; kind: 'network' | 'track'; resumes: boolean }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  /** YouTube is refusing this network: playback paused, nothing is requested until `until`. */
  addListener(event: 'blocked', cb: (e: BlockedEvent) => void): Promise<{ remove: () => Promise<void> }>;
  addListener(event: 'unblocked', cb: (e: Record<string, never>) => void): Promise<{ remove: () => Promise<void> }>;
  /** The queue wants more (wantsMore), with `left` songs to go after the playing one: send more with addAutoplay. */
  addListener(event: 'queueLow', cb: (e: { left: number; seedId: string | null }) => void): Promise<{ remove: () => Promise<void> }>;
  /** The Global tracks in the queue (radio items, and after a reload every Global track), so they can be shown. */
  addListener(event: 'tracks', cb: (e: { tracks: NativeTrack[] }) => void): Promise<{ remove: () => Promise<void> }>;
  /** Parsing failed in a way that means YouTube changed something (an app update is needed). */
  addListener(event: 'extractorBroken', cb: (e: { message: string }) => void): Promise<{ remove: () => Promise<void> }>;
  /** What cachedIds says changed (sent only then, at most every 2 s): the whole set. */
  addListener(event: 'cacheChanged', cb: (e: { ytIds: string[]; lowSpace: boolean }) => void): Promise<{ remove: () => Promise<void> }>;
  /** The media notification was tapped (kept until a listener comes, for a cold start). */
  addListener(event: 'openNowPlaying', cb: (e: Record<string, never>) => void): Promise<{ remove: () => Promise<void> }>;
}

export const JukePlayer = registerPlugin<JukePlayerPlugin>('JukePlayer');
