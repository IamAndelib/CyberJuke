/**
 * Player facade. On Android the native JukePlayer plugin plays audio (and owns the
 * queue). In the browser the web player drives the YouTube IFrame API, which only the
 * e2e stub provides (the CSP blocks the real embed). Every command goes
 * through safePlayer (a failure is a toast, never an unhandled rejection).
 *
 * Components read the narrow computeds below rather than `player.state`, so a
 * position sample (every second while playing) re-renders nothing but what shows
 * the position.
 */
import { Capacitor } from '@capacitor/core';
import { computed, effect, untracked } from '@preact/signals';
import { addRecent, likedIds, recent, settings, showNsfw } from '../stores/library';
import { block } from '../stores/block';
import { offlinePlays } from '../stores/local';
import { catalog } from '../stores/catalog';
import { toast } from '../stores/toast';
import { auth, isSignedIn } from '../data/auth';
import { music, musicTracks } from '../data/ytmusic';
import { hasAudio } from '../core/guards';
import { logError } from '../core/log';
import { heldFor } from '../core/held';
import { online } from '../core/network';
import { OFFLINE } from '../core/offlineText';
import { exposeForTests } from '../core/testHooks';
import { keepSet } from '../core/unique';
import { isLocal, type Track } from '../data/model';
import { isSaved, savedOffline, savedTracks } from '../stores/savedOffline';
import { stationPlaying, type Station } from './radio';
import { createAutoplay, type Autoplay } from './autoplay';
import { NativePlayer } from './nativePlayer';
import { offlineGuard, playsOffline, type OfflineRefusal } from './offlineGuard';
import { withRemoved } from './removed';
import { safePlayer } from './safePlayer';
import {
  dropFromQueue,
  moreCanCome,
  queueViewOf,
  wantsPlay,
  wrapsToOf,
  type PlayContext,
  type Player,
  type QueueRow,
  type QueueView,
  type UpNextItem,
} from './types';
import { WebPlayer } from './webPlayer';

export * from './types';
export { shuffleLabel } from './autoplay';

/** A failed command's toast; during a block the banner says why, so the toast says so too. */
function commandFailed(message: string): void {
  toast(block.blocked.peek() ? 'Playback is paused while YouTube is limiting requests' : message);
}

/** Opens Library (the app sets it: the player can't reach the screens). Screens use ui/nav's openLibrary. */
let openLibrary: (() => void) | null = null;

/** Where the offline toast's Library button (and the offline line, ui/components/OfflineLine) goes. */
export function setOpenLibrary(open: () => void): void {
  openLibrary = open;
}

/**
 * Says why playing was refused offline. With songs that still play (liked songs saved, local
 * songs): a liked song not saved yet says so; anything else names what still plays (its button
 * opens Library). With none, that it needs a connection.
 */
function refuseOffline(why: OfflineRefusal): void {
  const plays = offlinePlays.peek();
  if (!plays) toast(OFFLINE.tap);
  else if (why === 'unsaved') toast(OFFLINE.notSaved);
  else toast(OFFLINE.tapPlays(plays), undefined, openLibrary ? { label: OFFLINE.libraryAction, run: openLibrary } : undefined);
}

/**
 * Whether playback can start now, for something that isn't a saved liked song (the Jukebox
 * shuffle). Offline it says why (a toast) and returns false.
 */
export function canStartPlayback(): boolean {
  if (online.peek()) return true;
  refuseOffline('offline');
  return false;
}

/**
 * What of `tracks` can play now: all of it online; offline only its saved songs (from any list).
 * Null (and a toast says why) when none can. For actions made of several commands (Play and
 * Shuffle), before their first one.
 */
export function playableNow(tracks: Track[]): Track[] | null {
  if (online.peek()) return tracks;
  const some = savedTracks(tracks, savedOffline.peek());
  if (some.length) return some;
  refuseOffline('offline');
  return null;
}

const { player: tracked, removed } = withRemoved(safePlayer(Capacitor.isNativePlatform() ? new NativePlayer() : new WebPlayer(), commandFailed));

export const player: Player = offlineGuard(tracked, {
  online: () => online.peek(),
  saved: () => savedOffline.peek(),
  liked: (t) => likedIds.peek().has(t.id),
  refuse: refuseOffline,
});

const state = player.state;

/** The current track (same object until the track changes). */
export const currentTrack = computed(() => state.value.current);
export const currentId = computed(() => state.value.current?.id ?? null);
export const currentIndex = computed(() => state.value.index);
/** The current track came from autoplay. */
export const currentAuto = computed(() => state.value.currentAuto);
export const hasCurrent = computed(() => state.value.current != null);
export const isPlaying = computed(() => state.value.isPlaying);
export const isBuffering = computed(() => state.value.isBuffering);
/** Playing and not buffering: the position moves. */
export const isAdvancing = computed(() => state.value.isPlaying && !state.value.isBuffering);
/** The play/pause button shows Pause ([wantsPlay]). */
export const playWanted = computed(() => wantsPlay(state.value));
/**
 * The connection dropped and the music waits for it; native resumes by itself once it's back.
 * Shown once it has held for a moment: a saved song starting offline buffers from the cache for
 * a split second too, and a handover is checked for up to a second.
 */
const WAITING_SHOW_MS = 1000;
export const waitingForNetwork = heldFor(
  computed(() => state.value.waitingForNetwork),
  WAITING_SHOW_MS,
);
/**
 * Offline, the current track still plays (saved, audio loaded ahead, or playing): its row isn't
 * dimmed and Play goes through. The same rule as the player's offline guard.
 */
export const currentPlaysOffline = computed(() => playsOffline(state.value, savedOffline.value));
export const shuffleOn = computed(() => state.value.shuffle);
export const repeatMode = computed(() => state.value.repeat);
/** The current track's length (0 until known). */
export const durationMs = computed(() => state.value.durationMs);
/** Under Repeat all, the track the wrap plays (wrapsToOf); else null. Up next names it under its last row. */
export const wrapsTo = computed<Track | null>(() => wrapsToOf(state.value));
/** "Next" does something: a track after this one, or repeat wraps around. */
export const canSkipNext = computed(() => state.value.upNext.length > 0 || state.value.repeat === 'all');

/** The sleep timer (P1): when it stops the music, or endsAt null for the track's end; null when off. */
export const sleepTimer = computed(() => state.value.sleep);

/** The context the current list was started with (C2); null before the first. Changes only with the list. */
export const playContext = computed<PlayContext | null>(() => state.value.context);

/** The station playing now (its list, started on the Radio tab, with its seed one of its tracks), or null. Changes only with the station. */
export const onAir = computed<Station | null>(() => stationPlaying(state.value.context, state.value.seed?.id));

let lastView: QueueView = { runs: [], loading: false };

// What Up next is built from, each its own computed: a position tick (a new state, the same arrays) changes none of them.
const queueList = computed(() => state.value.queue);
const queueKinds = computed(() => state.value.queueKinds);
const filling = computed(() => state.value.filling);
const seedOrCurrent = computed(() => state.value.seed ?? state.value.current);

/**
 * Autoplay on would bring more after the list (Up next's [Turn on]): not for a station or Home's Shuffle (more comes
 * anyway), a song of the phone's own, offline, signed out (but after a Global song), while YouTube is limiting
 * requests, or with Repeat on.
 */
export const autoplayWouldHelp = computed(
  () =>
    playContext.value?.mode !== 'radio' &&
    moreCanCome({
      seed: seedOrCurrent.value,
      repeat: repeatMode.value,
      ctx: playContext.value,
      autoplay: true,
      online: online.value,
      blocked: block.blocked.value != null,
      signedIn: isSignedIn.value,
    }),
);

/**
 * Up next: the whole queue, the playing track marked (queueViewOf). The same object until a row changes (never on a
 * position tick), and each row and run the same object until it changes, so only a changed row re-renders.
 */
export const queueView = computed<QueueView>(() => {
  const more = moreCanCome({
    seed: seedOrCurrent.value,
    repeat: repeatMode.value,
    ctx: playContext.value,
    autoplay: settings.value.autoplay,
    online: online.value,
    blocked: block.blocked.value != null,
    signedIn: isSignedIn.value,
  });
  return (lastView = reuse(
    lastView,
    queueViewOf({ queue: queueList.value, queueKinds: queueKinds.value, index: currentIndex.value, filling: filling.value }, more),
  ));
});

/** `next`, keeping `prev`'s rows, runs and itself wherever they are the same. */
function reuse(prev: QueueView, next: QueueView): QueueView {
  const old = new Map<number, QueueRow>();
  for (const run of prev.runs) for (const r of run.rows) old.set(r.index, r);
  const same = (a: QueueRow | undefined, b: QueueRow): a is QueueRow => !!a && a.track === b.track && a.kind === b.kind && a.playing === b.playing;
  const runs = next.runs.map((run, k) => {
    const rows = run.rows.map((r) => (same(old.get(r.index), r) ? old.get(r.index)! : r));
    const p = prev.runs[k];
    return p?.heading === run.heading && p.rows.length === rows.length && p.rows.every((r, j) => r === rows[j]) ? p : { heading: run.heading, rows };
  });
  return prev.loading === next.loading && prev.runs.length === runs.length && prev.runs.every((r, k) => r === runs[k]) ? prev : { runs, loading: next.loading };
}

let lastQueuedIds: ReadonlySet<string> = new Set();

/** Ids of the songs waiting under Queued by you: their rows anywhere show Up next's "+" (TrackRow). The same set until those change. */
export const queuedIds = computed<ReadonlySet<string>>(() => {
  const ids = queueView.value.runs.flatMap((r) => r.rows.filter((x) => x.kind === 'q').map((x) => x.track.id));
  return (lastQueuedIds = keepSet(lastQueuedIds, ids));
});

// e2e: the next tracks (the first UP_NEXT_MAX) by kind, with the fields similarity works on, and the whole queue's ids in play order.
exposeForTests('__cyberjukeQueue', () => {
  const s = state.peek();
  const t = (x: { id: string; title: string; artist: string; genre: string; by: string; source?: string; nsfw: boolean } | null) =>
    x && { id: x.id, title: x.title, artist: x.artist, genre: x.genre, by: x.by, source: x.source ?? 'jukebox', nsfw: x.nsfw };
  const of = (keep: (u: UpNextItem) => boolean) => s.upNext.filter(keep).map((u) => t(u.track));
  return {
    context: s.context && { label: s.context.label, mode: s.context.mode },
    current: t(s.current),
    index: s.index,
    seed: t(s.seed),
    queued: of((u) => !!u.queued),
    list: of((u) => !u.queued && !u.auto),
    autoplay: of((u) => !!u.auto),
    queue: s.queue.map((x) => x.id),
  };
});

interface PositionSample {
  positionMs: number;
  durationMs: number;
  sampledAt: number;
  isPlaying: boolean;
  isBuffering: boolean;
}

/** The latest position sample (changes about once a second while playing). Read it in effects, not render. */
export const positionSample = computed<PositionSample>(() => {
  const s = state.value;
  return { positionMs: s.positionMs, durationMs: s.durationMs, sampledAt: s.sampledAt, isPlaying: s.isPlaying, isBuffering: s.isBuffering };
});

let lastRecentId: string | null = null;
// Recently played: a track once it plays (not the one the app reopens on, paused).
effect(() => {
  const cur = currentTrack.value;
  if (cur && hasAudio(cur) && isPlaying.value && cur.id !== lastRecentId) {
    lastRecentId = cur.id;
    addRecent(cur);
  }
});

/** The autoplay engine (AP4), made once by startAutoplay. */
let autoplay: Autoplay | null = null;

/** Start autoplay (AP4): it answers the player's "running low" signals. Once. */
function startAutoplay(): Autoplay {
  autoplay ??= createAutoplay({
    player,
    catalog: () => catalog.tracks.peek(),
    history: () => recent.peek(),
    showNsfw: () => showNsfw.peek(),
    signedIn: () => auth.signedIn(),
    blocked: () => block.blocked.peek() != null,
    autoplay: () => settings.peek().autoplay,
    removed: () => removed,
    playable: (t) => online.peek() || isSaved(t, savedOffline.peek()),
    radio: (ytId, next) => music.radio(ytId, next).then((page) => ({ tracks: musicTracks(page.items), next: page.next })),
    log: logError,
  });
  const a = autoplay;
  // A list started before the catalog loaded, or before the player's state came (a reloaded
  // page), gets its autoplay once both have.
  effect(() => {
    if (catalog.tracks.value.length && currentId.value) untracked(() => a.ready());
  });
  return autoplay;
}

/**
 * Send the player settings (audio quality, crossfade, gapless, the Y6 IPv4 setting, Autoplay)
 * to the player now and on every change, and start autoplay. Called once the library has
 * loaded, so native never gets the defaults first.
 */
export function startPlayerPrefs(): void {
  // Send `pick` of the settings when it changes. Only the settings are followed: what the
  // player calls read (its state) isn't.
  const follow = <T>(pick: (s: ReturnType<typeof settings.peek>) => T, send: (v: T) => Promise<void>): void => {
    const value = computed(() => pick(settings.value));
    let last: T | undefined;
    effect(() => {
      const v = value.value;
      if (v !== last) {
        last = v;
        untracked(() => void send(v));
      }
    });
  };
  startAutoplay();
  follow(
    (s) => s.quality,
    (v) => player.setQuality(v),
  );
  follow(
    (s) => s.crossfadeMs,
    (v) => player.setCrossfade(v),
  );
  follow(
    (s) => s.gapless,
    (v) => player.setGapless(v),
  );
  follow(
    (s) => s.normalise,
    (v) => player.setNormalise(v),
  );
  follow(
    (s) => s.ipv4,
    (v) => player.setNetworkPrefs({ ipv4: v }),
  );
  follow(
    (s) => s.autoplay,
    (v) => player.setAutoplay(v),
  );
}

let purging = false;

/** The queue holds a members-only track (recomputed only when the list itself changes). */
const queuedMembersOnly = computed(() => queueList.value.some((t) => t.membersOnly));
const queuedLocal = computed(() => queueList.value.some(isLocal));
const localMusic = computed(() => settings.value.localMusic);

/** Follow sign-outs and the NSFW setting for the queue (call once at startup). */
export function startQueuePurge(): void {
  if (purging) return;
  purging = true;
  // Signed out: members-only tracks leave the queue (K5, S8). With them queued: on signing out, and at startup (the app
  // reopens on the last session, which may be from before a sign-out).
  effect(() => {
    if (auth.state.value.status === 'signedOut' && !auth.loginUnread() && queuedMembersOnly.value)
      untracked(() => void dropFromQueue(player, (t) => t.membersOnly === true));
  });
  let nsfwWas = showNsfw.peek();
  effect(() => {
    const nsfw = showNsfw.value;
    if (nsfwWas && !nsfw) untracked(() => void dropFromQueue(player, (t) => t.nsfw === true, { ahead: true }));
    nsfwWas = nsfw;
  });
  // Local music turned off: its songs leave the queue (they can't play any more). With local songs queued: on turning it off, and at startup.
  effect(() => {
    if (!localMusic.value && queuedLocal.value) untracked(() => void dropFromQueue(player, isLocal));
  });
}
