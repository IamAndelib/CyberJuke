import type { ReadonlySignal } from '@preact/signals';
import { isGlobal, isLocal, isSignal, type Track } from '../data/model';
import type { CrossfadeMs, Ipv4Mode, Quality } from '../stores/library';
import type { RepeatMode } from './native';
import { UP_NEXT_MAX } from '../core/guards';

export type { RepeatMode };

export interface UpNextItem {
  track: Track;
  /** Index in play order (what move/remove/skipTo take). */
  index: number;
  /** Queued by you with Add to queue (QB1), not played yet (shown under "Queued by you"). */
  queued?: boolean;
  /** An autoplay song (shown under "Autoplay"). */
  auto?: boolean;
}

/**
 * Where playback comes from (S2). `radio`, an endless queue (a station, Home's Shuffle): its songs,
 * and more of them as it runs low, whatever the Autoplay setting. `song`, a song tapped in a feed or
 * results: its radio, endless too, but its similar songs come only while Autoplay is on (D28). `list`
 * (an album, Liked, a genre, Play/Shuffle): the list in order, then with Autoplay on similar tracks.
 * `label` is the source shown in Now Playing ("Home · Latest", "Liked", ...).
 */
export interface PlayContext {
  label: string;
  mode: 'radio' | 'song' | 'list';
  /** Tells apart lists of the same name (a playlist, an album: its id), for TrackRow. Native keeps it with the list, so a recreated page still knows it. */
  key?: string;
}

/** What playList uses when no context is given. */
export const LIST_CONTEXT: PlayContext = { label: '', mode: 'list' };

export interface UpItem {
  track: Track;
  index: number;
  /** The playing song, from Now Playing's ⋯: its menu offers neither Add to queue nor a Remove (D29). */
  playing?: boolean;
}

/** The queue wants more (wantsMore): `left` tracks to go after the current one. */
export interface QueueLow {
  left: number;
  seedId: string | null;
}

/** S2: an endless queue (a song's radio, a station, Home's Shuffle): its songs are list songs, and Repeat goes off ↔ one (R1). */
export const endless = (ctx: PlayContext | null): boolean => ctx?.mode === 'radio' || ctx?.mode === 'song';

/** What Autoplay turned off drops (Stations.dropOnAutoplayOff): a list's suggestions (A3), a song's radio's similar songs (D28), nothing of a station or Home's Shuffle. */
export const dropOnAutoplayOff = (ctx: PlayContext | null): 'auto' | 'list' | null => (ctx?.mode === 'radio' ? null : ctx?.mode === 'song' ? 'list' : 'auto');

/** R1: an endless queue has no Repeat all, as most music apps offer it for albums and playlists only: it is off there (ModeButtons.allowedRepeat). */
export const allowedRepeat = (mode: RepeatMode, endless: boolean): RepeatMode => (endless && mode === 'all' ? 'off' : mode);

const NEXT_REPEAT = { off: 'all', all: 'one', one: 'off' } as const;

/** R1: Repeat's next mode, off → all → one → off on a list, off ↔ one on an endless queue (ModeButtons.nextRepeat). */
export const nextRepeat = (mode: RepeatMode, endless: boolean): RepeatMode => (endless ? (mode === 'off' ? 'one' : 'off') : NEXT_REPEAT[mode]);

/** What each load adds: 25 suggestions, or an endless queue's next 25 songs. */
export const AUTOPLAY_BATCH = 25;
/** A2: an endless queue loads more with this many songs or fewer after the playing one (InnerTune). */
const AUTOPLAY_LOW = 5;
/** A1: a list with Autoplay on loads more suggestions once fewer than this are ahead. */
const AUTOPLAY_MIN_AHEAD = 10;
/**
 * Going to the background, an endless queue is topped up to this many ahead (about three hours): its
 * next songs come from the page, which Android may close meanwhile (the app swiped away, its renderer killed).
 */
export const AUTOPLAY_RESERVE = UP_NEXT_MAX;

/**
 * The queue wants more songs (A1, A2), with repeat off only (R2, R3): a station or Home's Shuffle near
 * its end (with `reserve`, below AUTOPLAY_RESERVE ahead), a song's radio too while Autoplay is on (D28),
 * or a list with Autoplay on and fewer than 10 suggestions ahead, from its start (Stations.wantsMore, the same rule).
 */
export function wantsMore(o: { ahead: number; autoAhead: number; repeat: RepeatMode; ctx: PlayContext | null; autoplay: boolean; reserve?: boolean }): boolean {
  const feeds = o.ctx?.mode === 'radio' || (o.ctx?.mode === 'song' && o.autoplay);
  return o.repeat === 'off' && (feeds ? o.ahead < (o.reserve ? AUTOPLAY_RESERVE : AUTOPLAY_LOW + 1) : o.autoplay && o.autoAhead < AUTOPLAY_MIN_AHEAD);
}

/**
 * Whether more can still come after an empty Up next (player/autoplay): a list's suggestions or a song's
 * radio while Autoplay is on, a station's or Home's Shuffle's next tracks whatever the setting. Not with
 * Repeat on, after a song of the phone's own (a local list ends like an album), offline, or for a Global
 * song while YouTube is limiting requests (Y1). Up next says "Loading…" only then, so it never waits for nothing.
 */
export function moreCanCome(o: {
  seed: Track | null;
  repeat: RepeatMode;
  ctx: PlayContext | null;
  autoplay: boolean;
  online: boolean;
  blocked: boolean;
  signedIn: boolean;
}): boolean {
  const s = o.seed;
  if (!s || o.repeat !== 'off' || isLocal(s) || !o.online || (isGlobal(s) && o.blocked)) return false;
  // All but a Global song's radio and a station's next round come from the Jukebox, which needs the login.
  if (!o.signedIn && !isGlobal(s) && !(isSignal(s) && o.ctx?.mode === 'radio')) return false;
  return o.autoplay || o.ctx?.mode === 'radio';
}

/**
 * A queue entry's kind: l a list song, q queued by you (QB1), o a queued track that is playing (it leaves the
 * queue once another plays: a queued track as in Spotify, D31), a autoplay.
 */
export type QueueKind = 'l' | 'q' | 'o' | 'a';

/** A row of Up next: a queue entry, its kind, and whether it is the one playing (marked in its row). */
export interface QueueRow {
  track: Track;
  /** Its place in play order (what move/remove/skipTo take). */
  index: number;
  kind: QueueKind;
  playing: boolean;
}

/** Rows under one heading. A queued track playing (o) stays under Queued by you, first. */
export interface QueueRun {
  heading: 'list' | 'queued' | 'autoplay';
  rows: QueueRow[];
}

/** Up next: the whole queue as runs; `loading` while more is on its way and nothing is after the playing row (F1). */
export interface QueueView {
  runs: QueueRun[];
  loading: boolean;
}

const HEADING = { l: 'list', q: 'queued', a: 'autoplay' } as const;

/**
 * Up next as Spotify lays it out: the tracks you queued on top ("Next in queue": they play right after the playing
 * one, where the queue holds them), the one of them playing first and marked, then the rest of the queue in play
 * order, each run of a kind under its heading: the list whole and unsplit with the playing row marked in place
 * (Metrolist, InnerTune, YouTube Music), then Autoplay. `more`: moreCanCome for this state.
 */
export function queueViewOf(s: Pick<PlayerState, 'queue' | 'queueKinds' | 'index' | 'filling'>, more: boolean): QueueView {
  const queued: QueueRow[] = [];
  const runs: QueueRun[] = [];
  s.queue.forEach((track, index) => {
    const kind = s.queueKinds[index] ?? 'l';
    const row: QueueRow = { track, index, kind, playing: index === s.index };
    if (kind === 'q' || kind === 'o') return void queued.push(row);
    const run = runs.at(-1);
    const heading = HEADING[kind];
    if (run?.heading === heading) run.rows.push(row);
    else runs.push({ heading, rows: [row] });
  });
  if (queued.length) runs.unshift({ heading: 'queued', rows: queued });
  return { runs, loading: s.filling && more && s.index >= s.queue.length - 1 };
}

/**
 * Under Repeat all, the track the wrap plays: the queue's top, past a queued track playing there (after Shuffle
 * on while it played), which leaves the queue once the next one plays (a queued track as in Spotify, D31); else null.
 */
export function wrapsToOf(s: Pick<PlayerState, 'repeat' | 'queue' | 'queueKinds'>): Track | null {
  return s.repeat === 'all' ? (s.queue[s.queueKinds[0] === 'o' ? 1 : 0] ?? null) : null;
}

export interface PlayerState {
  /** The whole queue in play order (history, the current track, Up next). */
  queue: Track[];
  /** Index of the current track in `queue`, -1 if none. */
  index: number;
  current: Track | null;
  /** Playing or about to: true while it loads too (`isBuffering`), as on the play/pause button. */
  isPlaying: boolean;
  isBuffering: boolean;
  positionMs: number;
  durationMs: number;
  /** performance.now() when positionMs was sampled; the UI interpolates from it. */
  sampledAt: number;
  shuffle: boolean;
  repeat: RepeatMode;
  /** The next tracks in play order (at most UP_NEXT_MAX). */
  upNext: UpNextItem[];
  /** Each `queue` entry's kind, one per entry (QueueKind). */
  queueKinds: QueueKind[];
  /** More tracks are on their way: native's Global radio or the page's own refill (player/autoplay). */
  filling: boolean;
  /** The context of the current list (same object until it changes); null before the first. */
  context: PlayContext | null;
  /** The track autoplay follows: the started track, or the autoplay track tapped. */
  seed: Track | null;
  /** The current track is a list's suggestion (autoplay). */
  currentAuto: boolean;
  /** The connection dropped and playback paused; it resumes by itself once it's back (native only). */
  waitingForNetwork: boolean;
  /**
   * How much of the current track is loaded past where it is, in ms (0: nothing, as for the
   * track the app reopens on). Offline, a track that isn't saved resumes only with some.
   */
  bufferedAheadMs: number;
  /** The next song is loaded to its end: it plays with no connection, saved or not (native only). */
  nextLoaded: boolean;
  /**
   * This is the player's own state. False on native until its first state arrives: reopened, its
   * queue may hold the session it restored, so whether anything is loaded isn't known yet.
   */
  synced: boolean;
  /** The sleep timer (P1): when it stops the music (performance.now), or endsAt null for the playing track's end; null when off. */
  sleep: { endsAt: number | null } | null;
}

/** A sleep timer's choice (P1): minutes, or the end of the playing track. */
export type SleepChoice = 5 | 10 | 15 | 30 | 45 | 60 | 90 | 120 | 'end';

export const EMPTY_STATE: PlayerState = {
  queue: [],
  index: -1,
  current: null,
  isPlaying: false,
  isBuffering: false,
  positionMs: 0,
  durationMs: 0,
  sampledAt: 0,
  shuffle: false,
  repeat: 'off',
  upNext: [],
  queueKinds: [],
  filling: false,
  context: null,
  seed: null,
  currentAuto: false,
  waitingForNetwork: false,
  bufferedAheadMs: 0,
  nextLoaded: false,
  synced: true,
  sleep: null,
};

/** Same interface for the native (Android) and web (YouTube IFrame) implementations. */
export interface Player {
  readonly kind: 'native' | 'web';
  readonly state: ReadonlySignal<PlayerState>;
  /**
   * Start `tracks` at `startIndex`, replacing the whole queue (S1); `ctx` says whether it is endless
   * (S2). A new queue starts with shuffle off; `shuffle` (a Shuffle button) starts it shuffled, the
   * start track first (SH1).
   */
  playList(tracks: Track[], startIndex: number, ctx?: PlayContext, opts?: { shuffle?: boolean }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  toggle(): Promise<void>;
  /** Stop and forget the session: nothing loaded, the queue empty (native: an empty list, L4, which also ends the notification and the saved session). */
  clear(): Promise<void>;
  next(): Promise<void>;
  prev(): Promise<void>;
  seek(positionMs: number): Promise<void>;
  /**
   * Index commands (K2) take the id the caller sees at that index (for move, at `from`):
   * when the list changed meanwhile and it is something else, nothing happens (the
   * state is refreshed, no error).
   */
  skipTo(index: number, expectId?: string): Promise<void>;
  setShuffle(enabled: boolean): Promise<void>;
  setRepeat(mode: RepeatMode): Promise<void>;
  move(from: number, to: number, expectId?: string): Promise<void>;
  /** ✕ (J2); the playing track too, then the next one takes its place. Resolves with an Undo token for restore, 0 for none. */
  remove(index: number, expectId?: string): Promise<number>;
  /** Clear (QB9): every song under Queued by you still to come; the playing one stays. Resolves with one Undo token for all of them, 0 for none. */
  clearQueued(): Promise<number>;
  /** Remove every item with one of these ids (signing out: members-only tracks, K5); with `autoOnly`, only the autoplay ones. */
  removeIds(ids: string[], opts?: { autoOnly?: boolean }): Promise<void>;
  /**
   * "Add to queue" (QB1, QB2), the one way to queue a song (QB8): at the bottom of Queued by you, after the
   * playing song and the songs queued before, in their order. The list stays whole; a song already queued, or a suggestion, moves there. With nothing
   * playing, plays them (Q3).
   */
  addToQueue(tracks: Track[]): Promise<void>;
  /**
   * Undo a remove (J2) or a clear (QB9) by the token it gave: back at its places, and the same track
   * playing if nothing moved on since. Nothing for an unknown token (a new queue started).
   */
  restore(removal: number): Promise<void>;
  /**
   * More songs for `seedId`: suggestions on a list, an endless queue's own songs on a radio, or a song's radio while Autoplay is on (S2, D28).
   * Ignored if the seed changed meanwhile, or the queue no longer wants more (wantsMore).
   */
  addAutoplay(tracks: Track[], seedId: string): Promise<void>;
  /** The Autoplay setting (C3). Off drops a list's suggestions still to come (A3), or a song's radio's similar songs (D28), and never touches a station or Home's Shuffle (dropOnAutoplayOff). */
  setAutoplay(enabled: boolean): Promise<void>;
  /** Called when the queue wants more (native: the `queueLow` event). Returns an unsubscribe. */
  onQueueLow(cb: (e: QueueLow) => void): () => void;
  setQuality(q: Quality): Promise<void>;
  /** Crossfade between tracks (native only; the web player ignores it). */
  setCrossfade(ms: CrossfadeMs): Promise<void>;
  /** Gapless playback: the next track readied while this one plays (native only; the web player ignores it). */
  setGapless(enabled: boolean): Promise<void>;
  /** Normalise volume: loud tracks turned down to an even level (native only; the web player ignores it). */
  setNormalise(enabled: boolean): Promise<void>;
  /** The sleep timer (P1), counted by native; null turns it off. True once the player has it (safePlayer: false when it failed, already said). */
  setSleepTimer(choice: SleepChoice | null): Promise<boolean>;
  /** Y6: the IPv4 setting for YouTube requests (native only; the web player ignores it). */
  setNetworkPrefs(prefs: { ipv4: Ipv4Mode }): Promise<void>;
  /** The block toast's "Try now": lift YouTube's back-off now (playback it stopped resumes). */
  retryNow(): Promise<void>;
  /** For the Settings diagnostics line; null where there is none (the web player). */
  netStatus(): Promise<NetStatus | null>;
}

/** How CyberJuke reaches YouTube right now (native `getNetStatus`). */
export interface NetStatus {
  /** The address family of the latest YouTube request, if any yet. */
  family?: 'IPv4' | 'IPv6';
  ipv4: Ipv4Mode;
  /** 'auto' has switched this network to IPv4. */
  autoIpv4: boolean;
  /** The last time YouTube limited us. */
  lastLimit?: { at: number; reason: string; surface: 'playback' | 'music' | 'background' };
}

/** Nothing loaded, as far as is known: Add to queue then starts a list (Q3). */
export function isEmpty(s: Pick<PlayerState, 'index' | 'synced'>): boolean {
  return s.synced && s.index < 0;
}

/**
 * The play/pause button shows Pause, and a tap pauses: playing, about to, or waiting for the
 * network to resume by itself (the tap calls that resume off).
 */
export function wantsPlay(s: Pick<PlayerState, 'isPlaying' | 'waitingForNetwork'>): boolean {
  return s.isPlaying || s.waitingForNetwork;
}

/** Estimated live position, interpolated between samples while playing. */
export function livePosition(s: PlayerState, now = performance.now()): number {
  if (!s.isPlaying || s.isBuffering) return s.positionMs;
  const p = s.positionMs + Math.max(0, now - s.sampledAt);
  return s.durationMs > 0 ? Math.min(p, s.durationMs) : p;
}

/**
 * Take the queue's tracks that match `pred` out (each id once). `ahead`: only the songs after the current one, and
 * of those only what the app lined up (a list's suggestions), unless the queue is endless: a list you chose stays.
 * The whole queue, not Up next's 50 rows: the player tells a list's suggestions apart (autoOnly).
 */
export function dropFromQueue(p: Player, pred: (t: Track) => boolean, opts?: { ahead?: boolean }): Promise<void> {
  const s = p.state.peek();
  const ids = [...new Set((opts?.ahead ? s.queue.slice(s.index + 1) : s.queue).filter(pred).map((t) => t.id))];
  return ids.length ? p.removeIds(ids, opts?.ahead ? { autoOnly: !endless(s.context) } : undefined) : Promise.resolve();
}
