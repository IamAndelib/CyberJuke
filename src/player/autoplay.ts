/**
 * Loading more (A1, A2), 25 songs at a time: a list's suggestions, and an endless queue's next songs.
 *
 * The player says when it wants more (wantsMore: a list with Autoplay on from its start, an endless
 * queue with 5 or fewer to go; native's `queueLow` event, the web player inline) and this adds more once the app is idle, one refill at a time:
 *  - a Jukebox seed: similar Jukebox tracks from the cached catalog (data/similar);
 *  - a Global seed: YouTube Music's radio for it (web player only; natively the playback
 *    service runs Global radios itself, so they refill with the screen off);
 *  - a Signal Radio station playing: its next round (player/radio), all its tracks again;
 *  - Home's Shuffle (its label, shuffleLabel): more random songs from the same pool.
 * A song's radio and a list's suggestions come only while Autoplay is on (D28, A1); a station and Home's Shuffle always.
 * Going to the background, an endless queue is topped up to AUTOPLAY_RESERVE ahead. Offline, only
 * songs saved on the phone (playable). The player decides whether they are suggestions
 * (a list) or the queue's own songs (endless, S2), and drops a batch it no longer wants.
 */
import { signal, type ReadonlySignal } from '@preact/signals';
import { whenIdle } from '../core/idle';
import { shuffled } from '../core/shuffle';
import { audioKey, isGlobal, isLocal, type Track } from '../data/model';
import { similarTracks } from '../data/similar';
import { stationPlaying, stationQueue } from './radio';
import { AUTOPLAY_BATCH, endless, wantsMore, type Player, type QueueLow } from './types';

/** How long a batch just added counts as ahead even before the player's state shows it (native's lags the call). */
const BATCH_LAG_MS = 5000;

const SHUFFLE = 'Shuffle the Jukebox';

/** The label Home's Shuffle starts its list with: "Shuffle the Jukebox", or "Shuffle the Jukebox · rock" for one genre. */
export const shuffleLabel = (genre: string | null): string => (genre ? `${SHUFFLE} · ${genre}` : SHUFFLE);

/** Its label before 1.5.0, still on a session saved by an older version (native's LastSession keeps it). */
const OLD_SHUFFLE = 'Jukebox shuffle';

/** A Jukebox shuffle's genre, by its label (or the old one): null for the whole Jukebox, undefined for any other list. */
function shuffleGenre(label: string | undefined): string | null | undefined {
  for (const name of [SHUFFLE, OLD_SHUFFLE]) {
    if (label === name) return null;
    if (label?.startsWith(`${name} · `)) return label.slice(name.length + 3);
  }
  return undefined;
}

/** The songs a Jukebox shuffle draws from: the whole catalog or one genre's; null for any other list. */
function shufflePool(label: string | undefined, catalog: readonly Track[]): readonly Track[] | null {
  const genre = shuffleGenre(label);
  return genre === undefined ? null : genre === null ? catalog : catalog.filter((t) => t.genre === genre);
}

const filling = signal(false);

/** A refill is running: true while one is in flight, false once it is over, whether it added tracks, none or failed. */
export const autoplayFilling: ReadonlySignal<boolean> = filling;

export interface AutoplayDeps {
  player: Player;
  /** The cached Jukebox catalog (NSFW setting applied). */
  catalog: () => readonly Track[];
  /** Recently played, newest first. */
  history: () => readonly Track[];
  showNsfw: () => boolean;
  signedIn: () => boolean;
  /** YouTube is backing us off (Y1): no Global requests. */
  blocked: () => boolean;
  /** The Autoplay setting: a list's suggestions and a song's radio come only while it is on (A1, D28). */
  autoplay: () => boolean;
  /** Track ids removed from Up next this session: never picked again. */
  removed?: () => ReadonlySet<string>;
  /** Whether a track can play now (offline: only saved ones); only those are picked. */
  playable?: (t: Track) => boolean;
  /** One page of a song's radio (Music.radio). */
  radio: (ytId: string, next?: string) => Promise<{ tracks: Track[]; next?: string }>;
  rng?: () => number;
  log?: (where: string, e: unknown) => void;
  now?: () => number;
}

export interface Autoplay {
  /** Add more after the player's signal (what its onQueueLow calls), if the queue still wants more. */
  fill(e: QueueLow): Promise<void>;
  /** The catalog has loaded and the player has its state: answer a signal that came before (the player won't send it again). */
  ready(): void;
  stop(): void;
}

export function createAutoplay(deps: AutoplayDeps): Autoplay {
  const { player } = deps;
  let inflight: Promise<void> | null = null;
  const now = deps.now ?? (() => Date.now());
  /** The web player's Global radio: where the next page starts. */
  let radio: { seedId: string; ytId: string; next?: string } | null = null;
  /**
   * The last batch added, until the player's state shows it: `queue` is the list the
   * state had when the call returned; once that changes, the batch is in it (or was
   * dropped: a new list).
   */
  let batch: { seedId: string; tracks: Track[]; at: number; queue?: readonly Track[]; round?: boolean } | null = null;
  /**
   * A signal that came before the player's state or, for a Jukebox seed, while the catalog
   * was still loading (first launch, sign-in, a reloaded WebView, which native hands the
   * signal it missed): nothing to pick from yet, so it waits for `ready`.
   */
  let starved: QueueLow | null = null;

  /** How many songs the last `once` added. */
  let added = 0;

  /** One batch if the queue still wants more; with `reserve`, batch after batch up to the background's reserve. */
  async function run(e: QueueLow, reserve: boolean): Promise<void> {
    let left = e.left;
    do {
      added = 0;
      await once({ ...e, left }, reserve);
      left += added;
    } while (reserve && added > 0);
  }

  async function once(e: QueueLow, reserve: boolean): Promise<void> {
    const s = player.state.peek();
    const seed = s.seed ?? s.current;
    if (!seed || !s.current) {
      starved = e;
      return;
    }
    // A local list ends like an album: nothing from the Jukebox or Global after a song of the phone's own.
    if (isLocal(seed)) return;
    if (e.seedId && e.seedId !== seed.id) return; // a signal for an older seed
    const inQueue = new Set([...s.queue.flatMap((t) => [t.id, audioKey(t)]), ...(deps.removed?.() ?? [])]);
    // The signal may be older than the last refill (one that came in during it): count
    // again. A batch the state doesn't show yet is ahead too, and not picked again. (A
    // station's round holds tracks already in the queue: its ids say nothing about that.)
    if (
      batch &&
      (batch.seedId !== seed.id ||
        now() - batch.at > BATCH_LAG_MS ||
        (batch.queue && batch.queue !== s.queue) ||
        (!batch.round && batch.tracks.some((t) => inQueue.has(t.id))))
    )
      batch = null;
    const lagging = batch?.tracks ?? [];
    for (const t of lagging) inQueue.add(t.id);
    // The queue ends with that batch, though the state doesn't show it yet (the reserve's next batch).
    const last = lagging.at(-1) ?? s.queue.at(-1);
    // Up next shows the first 50 rows: past them, suggestions are undercounted, and the player drops a batch it doesn't want.
    const ahead = Math.max(e.left, s.upNext.length + lagging.length);
    const autoAhead = s.upNext.filter((u) => u.auto).length + lagging.length;
    if (!wantsMore({ ahead, autoAhead, repeat: s.repeat, ctx: s.context, autoplay: deps.autoplay(), reserve })) return;
    const add = async (tracks: Track[], round = false) => {
      const b: NonNullable<typeof batch> = { seedId: seed.id, tracks, at: now(), ...(round && { round }) };
      batch = b;
      added = tracks.length;
      await player.addAutoplay(tracks, seed.id);
      b.queue = player.state.peek().queue;
    };

    // A station plays on: its next round, which doesn't start with the last track queued. (A
    // station's track in another list, Liked say, gets similar picks like any other.)
    const playable = deps.playable ?? (() => true);
    const station = stationPlaying(s.context, seed.id);
    if (station) {
      const round = stationQueue(station, last?.ytId, deps.rng).filter(playable);
      if (round.length) await add(round, true);
      return;
    }

    if (isGlobal(seed)) {
      if (player.kind === 'native' || deps.blocked()) return;
      const from = radio?.seedId === seed.id ? radio : { seedId: seed.id, ytId: seed.ytId };
      const page = await deps.radio(from.ytId, from.next);
      const tracks = page.tracks.filter((t) => !inQueue.has(t.ytId) && !inQueue.has(t.id) && playable(t));
      // At the end of a radio, the next one starts from its last song.
      radio = page.next ? { ...from, next: page.next } : { seedId: seed.id, ytId: tracks.at(-1)?.ytId ?? from.ytId };
      if (tracks.length) await add(tracks);
      return;
    }

    const catalog = deps.catalog();
    if (!catalog.length) {
      starved = e;
      return;
    }
    starved = null;
    // The catalog itself while every song plays (online): similarTracks keeps its index per array.
    const usable = catalog.every(playable) ? catalog : catalog.filter(playable);
    // A Jukebox shuffle plays on like a station: random songs from its pool not yet queued,
    // then, once every one is, another round of it (but the song just queued).
    const pool = shufflePool(s.context?.label, usable)?.filter((t) => !t.membersOnly || deps.signedIn());
    if (pool) {
      const fresh = pool.filter((t) => !inQueue.has(t.id));
      const from = fresh.length ? fresh : pool.filter((t) => t.id !== last?.id);
      if (from.length) await add(shuffled(from, deps.rng).slice(0, AUTOPLAY_BATCH), !fresh.length);
      return;
    }
    // What played since this seed started steers it (Jukebox tracks only: similarTracks skips Global ones).
    const played = s.index >= 0 ? s.queue.slice(0, s.index + 1) : [];
    const from = played.map((t) => t.id).lastIndexOf(seed.id);
    const picks = similarTracks(usable, {
      seed,
      played: from < 0 ? [] : played.slice(from + 1).reverse(),
      recent: deps.history(),
      exclude: inQueue,
      before: [s.current, ...s.upNext.map((u) => u.track), ...lagging],
      count: AUTOPLAY_BATCH,
      showNsfw: deps.showNsfw(),
      signedIn: deps.signedIn(),
      rng: deps.rng,
    });
    if (picks.length) await add(picks);
  }

  /** A signal that came in during a refill: handled right after it (the latest only). */
  let again: [QueueLow, boolean] | null = null;

  function fill(e: QueueLow, reserve = false): Promise<void> {
    // One refill at a time.
    if (inflight) {
      again = [e, reserve];
      return inflight;
    }
    const p = run(e, reserve)
      .catch((err) => deps.log?.('autoplay', err))
      .finally(() => {
        if (inflight === p) inflight = null;
        const next = again;
        again = null;
        if (next) void fill(...next);
        filling.value = inflight !== null;
      });
    inflight = p;
    filling.value = true;
    return p;
  }

  function ready(): void {
    const e = starved;
    starved = null;
    if (e) void fill(e);
  }

  // Once the app is idle: a new list sends this on the tap that starts it, and the
  // pick (data/similar) would hold that tap's first frame. The list itself plays meanwhile.
  // A newer signal replaces one still waiting (the latest only, as in fill). With the
  // screen off there is no frame to keep, and a hidden page's idle time may be throttled.
  let idle = () => {};
  const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
  const off = player.onQueueLow((e) => {
    idle();
    if (hidden()) void fill(e);
    else idle = whenIdle(() => void fill(e), 1000, 50);
  });
  // Going to the background: an endless queue tops up to a reserve ahead. Its next songs come from
  // this page (Jukebox picks, a station's rounds), which may be gone before it runs low (the app
  // swiped away, its renderer killed by Android); native plays on through what is queued. A list
  // has its suggestions from its start (A1). Not for a page that is unloading (a reload):
  // pagehide comes just before its visibilitychange.
  let leaving = false;
  const onPage = (e: Event) => (leaving = e.type === 'pagehide');
  const reserve = () => {
    const s = player.state.peek();
    const seed = s.seed ?? s.current;
    if (!leaving && hidden() && seed && endless(s.context)) void fill({ left: s.upNext.length, seedId: seed.id }, true);
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', reserve);
    globalThis.addEventListener?.('pagehide', onPage);
    globalThis.addEventListener?.('pageshow', onPage);
  }
  return {
    fill,
    ready,
    stop: () => {
      idle();
      off();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', reserve);
        globalThis.removeEventListener?.('pagehide', onPage);
        globalThis.removeEventListener?.('pageshow', onPage);
      }
    },
  };
}
