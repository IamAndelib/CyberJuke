/**
 * Player backed by the native JukePlayer plugin. The native side owns the queue;
 * this class only forwards commands and mirrors native state from events.
 */
import { computed, effect, signal, untracked } from '@preact/signals';
import { UNKNOWN_ARTIST, UNTITLED, artworkUrl, isCoverUrl, makeTrack, type Track } from '../data/model';
import { history, knownTrack, liked, IPV4_MODES, type CrossfadeMs, type Ipv4Mode, type Quality } from '../stores/library';
import { catalog } from '../stores/catalog';
import { playlistTrack, playlists } from '../stores/playlists';
import { toast } from '../stores/toast';
import { LOCAL_ID_RE, UP_NEXT_MAX, YT_ID_RE, hasAudio, isLocalTrack, isMp3Url, parseNativeState, parseTrackArtists } from '../core/guards';
import { localArtUrl } from '../data/local';
import { YTM_PREFIX } from '../data/ytmusic';
import { logError } from '../core/log';
import { shuffled } from '../core/shuffle';
import { trackErrorText } from './errorText';
import { stationTrack } from './radio';
import { BRIDGE_MAX_ITEMS, BRIDGE_MAX_STRING, JukePlayer, STALE_INDEX, type NativeState, type NativeTrack, type RepeatMode } from './native';
import { autoplayFilling } from './autoplay';
import {
  EMPTY_STATE,
  LIST_CONTEXT,
  isEmpty,
  livePosition,
  wantsPlay,
  type NetStatus,
  type PlayContext,
  type Player,
  type PlayerState,
  type QueueKind,
  type QueueLow,
  type SleepChoice,
  type UpNextItem,
} from './types';

/** K6: text native would refuse as too long is cut (a link that long is dropped). */
const clip = (s: string) => (s.length > BRIDGE_MAX_STRING ? s.slice(0, BRIDGE_MAX_STRING) : s);
const link = (s: string) => (s.length > BRIDGE_MAX_STRING ? '' : s);

export function toNative(t: Track): NativeTrack {
  return {
    id: t.id,
    ytId: t.ytId,
    title: clip(t.title),
    artist: clip(t.artist),
    artworkUrl: link(t.artworkUrl),
    by: clip(t.by),
    postUrl: link(t.postUrl),
    ...(t.membersOnly && { membersOnly: true }),
    ...(t.nsfw && { nsfw: true }),
    ...(t.genre && { genre: clip(t.genre) }),
    ...(t.album && { album: clip(t.album) }),
    ...(t.mp3 && { mp3: t.mp3 }),
    ...(!!t.artists?.length && { artists: t.artists.map((a) => ({ name: clip(a.name), channelId: a.channelId })) }),
    // A local song: native finds its file by the id (LocalLibrary), never from the page.
    ...(isLocalTrack(t) && { local: true }),
  };
}

/** K6: at most BRIDGE_MAX_ITEMS tracks, a window around `start`; returns them and where `start` is in it. */
export function bridgeWindow<T>(items: T[], start: number): { items: T[]; start: number } {
  if (items.length <= BRIDGE_MAX_ITEMS) return { items, start };
  const lo = Math.max(0, Math.min(start - Math.floor(BRIDGE_MAX_ITEMS / 2), items.length - BRIDGE_MAX_ITEMS));
  return { items: items.slice(lo, lo + BRIDGE_MAX_ITEMS), start: start - lo };
}

/**
 * K6 for a shuffled start (SH1): the start track and BRIDGE_MAX_ITEMS - 1 others drawn from the
 * whole list, kept in its order (native shuffles them). A window would leave the rest out for good.
 */
function bridgeSample<T>(items: T[], start: number): { items: T[]; start: number } {
  if (items.length <= BRIDGE_MAX_ITEMS) return { items, start };
  const others = shuffled(Array.from(items.keys()).filter((j) => j !== start)).slice(0, BRIDGE_MAX_ITEMS - 1);
  const keep = [start, ...others].sort((a, b) => a - b);
  return { items: keep.map((j) => items[j]), start: keep.indexOf(start) };
}

/** Native refused an index command: the list changed under it (K2). */
function isStale(e: unknown): boolean {
  const o = (e ?? {}) as { code?: unknown; message?: unknown };
  return o.code === STALE_INDEX || (typeof o.message === 'string' && o.message.includes(STALE_INDEX));
}

/** Catalog tracks by id: native state after the WebView was recreated carries only ids. */
const catalogById = computed(() => new Map(catalog.all.value.map((t) => [t.id, t])));

/**
 * A track native describes in its `tracks` event: one it added itself (Global radio), or one
 * of the last session it restored after a restart (the app may know it no more).
 */
function fromNative(t: NativeTrack): Track | null {
  if (!t || typeof t.id !== 'string' || !t.id || typeof t.ytId !== 'string') return null;
  const mp3 = t.ytId === '' && isMp3Url(t.mp3) ? t.mp3 : undefined;
  if (t.ytId === '' && t.local === true && LOCAL_ID_RE.test(t.id)) {
    return makeTrack({
      id: t.id,
      ytId: '',
      title: typeof t.title === 'string' && t.title ? t.title : UNTITLED,
      artist: typeof t.artist === 'string' && t.artist ? t.artist : UNKNOWN_ARTIST,
      // Native names the cover only when the phone keeps one: by the page's address, or its own (a song heard with no page).
      artworkUrl: [localArtUrl(t.id), `cyberjuke://local-art/${t.id.slice(4)}`].includes(t.artworkUrl ?? '') ? localArtUrl(t.id) : '',
      ...(typeof t.album === 'string' && t.album && { album: t.album }),
      source: 'local',
    });
  }
  if (!mp3 && !YT_ID_RE.test(t.ytId)) return null;
  const artists = parseTrackArtists(t.artists);
  return makeTrack({
    id: t.id,
    ytId: t.ytId,
    ...(mp3 && { mp3 }),
    title: typeof t.title === 'string' && t.title ? t.title : UNTITLED,
    artist: typeof t.artist === 'string' && t.artist ? t.artist : UNKNOWN_ARTIST,
    by: typeof t.by === 'string' ? t.by : '',
    postUrl: typeof t.postUrl === 'string' ? t.postUrl : '',
    artworkUrl: mp3 ? (isCoverUrl(t.artworkUrl) ? t.artworkUrl : '') : artworkUrl(t.ytId),
    ...(t.membersOnly === true && { membersOnly: true }),
    nsfw: t.nsfw === true,
    genre: typeof t.genre === 'string' ? t.genre : '',
    ...(typeof t.album === 'string' && t.album && { album: t.album }),
    ...(t.id.startsWith(YTM_PREFIX) && { source: 'ytmusic' as const }),
    ...(artists.length > 0 && { artists }),
  });
}

function placeholder(id: string): Track {
  return makeTrack({ id, ytId: '', title: UNTITLED, artist: '' });
}

/**
 * The sleep timer as it was, while native only counts it down (its end moved by under a second): the
 * same object, so nothing that shows it redraws on each state event (once a second while playing).
 */
function sameSleep(prev: PlayerState['sleep'], next: PlayerState['sleep']): PlayerState['sleep'] {
  if (!prev || !next) return next;
  if (prev.endsAt === null || next.endsAt === null) return prev.endsAt === next.endsAt ? prev : next;
  return Math.abs(prev.endsAt - next.endsAt) < 1000 ? prev : next;
}

/** What the page knows about a track by its id: Liked's, the history's, the catalog's, a playlist's or a station's copy. */
const pageTrack = (id: string): Track | null | undefined => knownTrack(id) ?? catalogById.peek().get(id) ?? playlistTrack(id) ?? stationTrack(id);

/** A track native describes, by the page's own copy when it has one; null when it makes no sense. */
export function namedTrack(raw: NativeTrack): Track | null {
  const t = fromNative(raw);
  return t && (pageTrack(t.id) ?? t);
}

export class NativePlayer implements Player {
  readonly kind = 'native' as const;
  private readonly s = signal<PlayerState>({ ...EMPTY_STATE, synced: false });
  readonly state = this.s;
  /** Every Track we've handed to native, so ids in native state resolve to full Tracks. */
  private known = new Map<string, Track>();
  /** Tracks native described itself (`tracks`): used when nothing better knows the id. */
  private described = new Map<string, Track>();
  /** The last full list native sent (events with queueIdsUnchanged omit it). */
  private lastQueueIds: string[] = [];
  /** The last state applied, re-applied when native describes new tracks. */
  private last: NativeState | null = null;
  /** Up next as last built, and what it was built from: reused while nothing changed (ticks). */
  private builtFrom = '';
  private lowListeners = new Set<(e: QueueLow) => void>();
  /** The last "running low" from native. */
  private lastLow: QueueLow | null = null;
  /**
   * After playList: the track native should report next. Events still describing the
   * old queue (sent before setQueue landed) are ignored until then, so the optimistic
   * state doesn't flicker back to the previous track.
   */
  private expect: { id: string; until: number } | null = null;
  /** Edits (move, remove, ...) sent and not answered yet: state events from before them are held back. */
  private edits = 0;
  /** Shuffle or repeat changes shown and not answered yet: state events from before keep them as shown. */
  private modes = 0;
  /** Some track in the last state resolved to a placeholder. */
  private unresolved = false;

  constructor() {
    const fail = (e: unknown) => logError('player.listen', e);
    // `tracks` first (K4): native re-announces the tracks it added when a listener comes.
    JukePlayer.addListener('tracks', (e) => {
      let added = false;
      for (const raw of Array.isArray(e?.tracks) ? e.tracks : []) {
        const t = fromNative(raw);
        if (t && !this.described.has(t.id)) {
          this.described.set(t.id, t);
          added = true;
        }
      }
      if (added && this.last) {
        this.builtFrom = '';
        this.apply(this.last);
      }
    }).catch(fail);
    JukePlayer.addListener('state', (st) => this.onState(st)).catch(fail);
    JukePlayer.addListener('trackError', (e) => {
      const id = String(e?.trackId ?? '');
      const t = this.resolve(id);
      toast(trackErrorText(e, t.title, isLocalTrack(t)));
      // The track playList started was skipped: native won't report it, so stop waiting.
      if (this.expect?.id === id) {
        this.expect = null;
        this.resync();
      }
    }).catch(fail);
    JukePlayer.addListener('queueLow', (e) => {
      const ev: QueueLow = { left: Math.max(0, Number(e?.left) || 0), seedId: typeof e?.seedId === 'string' ? e.seedId : null };
      this.lastLow = ev;
      for (const cb of this.lowListeners) cb(ev);
    }).catch(fail);
    // Liked, history, the playlists or the catalog loading can name tracks shown as "Unknown track".
    effect(() => {
      void liked.value;
      void history.value;
      void playlists.value;
      void catalogById.value;
      untracked(() => {
        if (!this.unresolved || !this.last) return;
        this.builtFrom = '';
        this.apply(this.last);
      });
    });
    // More is on its way from native's Global radio or the page's own refill (player/autoplay).
    effect(() => {
      const filling = autoplayFilling.value || this.last?.filling === true;
      const s = this.s.peek();
      if (s.filling !== filling) this.s.value = { ...s, filling };
    });
    this.resync();
  }

  private onState(raw: unknown): void {
    const st = parseNativeState(raw, this.lastQueueIds);
    if (!st) return;
    this.lastQueueIds = st.queueIds;
    // May describe the list from before an edit in flight; resynced once they're answered.
    if (this.edits > 0) return;
    if (this.expect) {
      if (st.trackId !== this.expect.id && performance.now() < this.expect.until) return;
      this.expect = null;
    }
    this.apply(st);
  }

  private remember(tracks: Track[]): void {
    for (const t of tracks) this.known.set(t.id, t);
  }

  private resolve(id: string): Track {
    // A station track is known from the bundled stations, also after the WebView was recreated.
    return this.known.get(id) ?? pageTrack(id) ?? this.described.get(id) ?? placeholder(id);
  }

  private resync(): void {
    JukePlayer.getState()
      .then((st) => this.onState(st))
      .catch((e) => logError('player.getState', e));
  }

  /**
   * An index command: `local` applies it to the state shown at once (the next tap
   * sees the new indices), and native events are held back until it's answered. A
   * stale index (K2) changes nothing and isn't an error.
   */
  private async edit(send: () => Promise<void>, local?: () => void): Promise<void> {
    this.edits++;
    try {
      local?.();
      await send();
    } catch (e) {
      if (!isStale(e)) throw e;
    } finally {
      if (--this.edits === 0) this.resync();
    }
  }

  private apply(st: NativeState): void {
    this.last = st;
    const prev = this.s.value;
    // Position ticks change nothing below: keep the same arrays and objects, so the
    // computeds built on them (queueView, playContext) don't change either.
    const from = `${st.index}|${st.queueIds.join(',')}|${st.queueKinds}|${st.upNextIds.join(',')}|${st.upNextKinds}|${st.seedId}`;
    let { queue, queueKinds, upNext, seed } = prev;
    // In range: parseNativeState checked it against queueIds, which the queue is built from.
    const index = st.index;
    if (from !== this.builtFrom) {
      this.builtFrom = from;
      queue = st.queueIds.map((id) => this.resolve(id));
      queueKinds = [...st.queueKinds] as QueueKind[];
      // A placeholder, or a track only native described (no genre, no post): named again
      // once Liked, history or the catalog know it.
      this.unresolved = queue.some((t) => !hasAudio(t) || this.described.get(t.id) === t);
      // Up next rows by the queue index native gives (K1). Where it's missing or doesn't fit,
      // the id's next unused slot after the current track, then from the top.
      const used = new Set<number>([index]);
      const n = st.queueIds.length;
      upNext = [];
      st.upNextIds.forEach((id, k) => {
        let i = st.upNextIndex[k] ?? -1;
        if (i < 0 || used.has(i)) {
          i = -1;
          for (let step = 1; step <= n; step++) {
            const j = (index + step + n) % n;
            if (st.queueIds[j] === id && !used.has(j)) {
              i = j;
              break;
            }
          }
        }
        if (i < 0) return;
        used.add(i);
        const kind = st.upNextKinds[k];
        upNext.push({ track: queue[i], index: i, ...(kind === 'a' && { auto: true }), ...(kind === 'q' && { queued: true }) });
      });
      seed = st.seedId ? (prev.seed?.id === st.seedId ? prev.seed : this.resolve(st.seedId)) : null;
    }
    const c = st.context;
    const context = !c ? null : prev.context && prev.context.label === c.label && prev.context.mode === c.mode && prev.context.key === c.key ? prev.context : c;
    this.s.value = {
      queue,
      index,
      current: index >= 0 ? queue[index] : null,
      isPlaying: st.isPlaying,
      isBuffering: st.isBuffering,
      positionMs: st.positionMs,
      durationMs: st.durationMs,
      sampledAt: performance.now(),
      shuffle: this.modes ? prev.shuffle : st.shuffle,
      repeat: this.modes ? prev.repeat : st.repeat,
      upNext,
      queueKinds,
      filling: st.filling || autoplayFilling.peek(),
      context,
      seed,
      currentAuto: st.currentAuto,
      waitingForNetwork: st.waitingForNetwork,
      bufferedAheadMs: st.bufferedAheadMs,
      nextLoaded: st.nextLoaded,
      synced: true,
      sleep: sameSleep(prev.sleep, st.sleepEndOfTrack ? { endsAt: null } : st.sleepMs != null ? { endsAt: performance.now() + st.sleepMs } : null),
    };
  }

  async playList(all: Track[], startIndex: number, ctx: PlayContext = LIST_CONTEXT, opts?: { shuffle?: boolean }): Promise<void> {
    // Native refuses the whole list over one bad id: drop those, keeping the start track's place.
    const at = Math.max(0, Math.min(startIndex, all.length - 1));
    // It starts at the tapped track, or the next one that plays (a station's round too).
    const start = all.find((t, j) => j >= at && isPlayable(t));
    const ok = start ? playable(all) : [];
    if (!ok.length) {
      if (all.length) toast("Can't play this track");
      return;
    }
    // K6: at most BRIDGE_MAX_ITEMS, around the start track (shuffled: from the whole list).
    const shuffle = opts?.shuffle === true;
    const win = (shuffle ? bridgeSample : bridgeWindow)(ok, Math.max(0, ok.indexOf(start!)));
    const tracks = win.items;
    const i = win.start;
    this.remember(tracks);
    // Optimistic: show the mini player immediately; native state events follow. The new list
    // replaces the whole queue (S1); shuffled, native picks the order, so only the start shows.
    const queue = shuffle ? [tracks[i]] : tracks;
    const index = shuffle ? 0 : i;
    const context: PlayContext = { label: ctx.label, mode: ctx.mode, ...(ctx.key && { key: ctx.key }) };
    this.builtFrom = '';
    this.s.value = {
      ...this.s.value,
      queue,
      index,
      current: tracks[i],
      isPlaying: true,
      isBuffering: true,
      positionMs: 0,
      durationMs: 0,
      sampledAt: performance.now(),
      shuffle,
      upNext: queue.slice(index + 1, index + 1 + UP_NEXT_MAX).map((track, k) => ({ track, index: index + 1 + k })),
      queueKinds: queue.map((): QueueKind => 'l'),
      context,
      seed: tracks[i],
      currentAuto: false,
      waitingForNetwork: false,
      bufferedAheadMs: 0,
      nextLoaded: false,
    };
    this.expect = { id: tracks[i].id, until: performance.now() + EXPECT_MS };
    try {
      await JukePlayer.setQueue({
        tracks: tracks.map(toNative),
        startIndex: i,
        playWhenReady: true,
        shuffle,
        context: { label: ctx.label, mode: ctx.mode, ...(ctx.key ? { key: ctx.key } : {}) },
      });
    } catch (e) {
      // Native never took the list: show what it actually has again.
      this.expect = null;
      logError('player.playList', e);
      this.resync();
      throw e;
    }
  }

  play = () => JukePlayer.play();
  pause = () => JukePlayer.pause();
  /** An empty list (L4): native drops everything, the queued songs too. Shown at once. */
  async clear(): Promise<void> {
    this.expect = null;
    this.builtFrom = '';
    const s = this.s.value;
    this.s.value = { ...EMPTY_STATE, shuffle: s.shuffle, repeat: s.repeat };
    await JukePlayer.setQueue({ tracks: [], startIndex: 0, playWhenReady: false, shuffle: false });
  }
  /**
   * Shown at once (the position held where it is), so a quick second tap undoes the first
   * instead of repeating it before native's state comes back. Native's state is read back
   * after it (a play refused during a back-off changes nothing there, so sends no event).
   */
  toggle = () => {
    const s = this.s.value;
    const now = performance.now();
    const on = wantsPlay(s);
    // Either way the user took over: no "waiting" until native says so again (a pause calls its resume off).
    this.s.value = { ...s, isPlaying: !on, isBuffering: false, waitingForNetwork: false, positionMs: livePosition(s, now), sampledAt: now };
    return (on ? JukePlayer.pause() : JukePlayer.play()).finally(() => this.resync());
  };
  next = () => JukePlayer.skipToNext();
  prev = () => JukePlayer.skipToPrevious();

  async seek(positionMs: number): Promise<void> {
    this.s.value = { ...this.s.value, positionMs, sampledAt: performance.now() };
    await JukePlayer.seekTo({ positionMs: Math.round(positionMs) });
  }

  /** A tapped row plays, paused or not, as on the web; play() waits out a back-off (a stale index plays nothing). */
  skipTo = (index: number, expectId?: string) =>
    this.edit(async () => {
      await JukePlayer.skipToIndex({ index, ...(expectId != null && { expectId }) });
      await JukePlayer.play();
    });
  setShuffle = (enabled: boolean) => this.setMode({ shuffle: enabled }, () => JukePlayer.setShuffle({ enabled }));
  setRepeat = (mode: RepeatMode) => this.setMode({ repeat: mode }, () => JukePlayer.setRepeat({ mode }));

  /** Shown at once, like toggle; native's state is read back once it has answered. */
  private async setMode(shown: { shuffle: boolean } | { repeat: RepeatMode }, send: () => Promise<void>): Promise<void> {
    this.s.value = { ...this.s.value, ...shown };
    this.modes++;
    try {
      await send();
    } finally {
      if (--this.modes === 0) this.resync();
    }
  }

  move(from: number, to: number, expectId?: string): Promise<void> {
    return this.edit(
      () => JukePlayer.moveItem({ from, to, ...(expectId != null && { expectId }) }),
      () => this.showMoved(from, to, expectId),
    );
  }

  remove(index: number, expectId?: string): Promise<number> {
    return this.removing(
      () => JukePlayer.removeItem({ index, ...(expectId != null && { expectId }) }),
      () => this.showRemoved(index, expectId),
    );
  }

  clearQueued(): Promise<number> {
    return this.removing(
      () => JukePlayer.clearQueued(),
      () => this.showWithout((j) => this.s.value.queueKinds[j] === 'q'),
    );
  }

  /** An edit that takes songs out, resolved with native's Undo token, 0 for none. */
  private async removing(send: () => Promise<{ removal: number }>, local: () => void): Promise<number> {
    let removal = 0;
    await this.edit(async () => {
      removal = Number((await send())?.removal) || 0;
    }, local);
    return removal;
  }

  /** The move as native will make it, shown now (the queue is in play order, shuffled or not). */
  private showMoved(from: number, to: number, expectId?: string): void {
    const s = this.s.value;
    const n = s.queue.length;
    if (from === to || from < 0 || to < 0 || from >= n || to >= n) return;
    if (expectId != null && s.queue[from].id !== expectId) return;
    // The old places in their new order; then the queued songs right after the playing one, as native puts them (QB3, QB5).
    let order = [...s.queue.keys()];
    order.splice(to, 0, ...order.splice(from, 1));
    const queued = order.filter((j) => s.queueKinds[j] === 'q');
    if (queued.length && s.index >= 0) {
      order = order.filter((j) => s.queueKinds[j] !== 'q');
      order.splice(order.indexOf(s.index) + 1, 0, ...queued);
    }
    this.show(order);
  }

  /** A remove of an Up next row, shown now. */
  private showRemoved(index: number, expectId?: string): void {
    const s = this.s.value;
    if (index < 0 || index >= s.queue.length || index === s.index) return;
    if (expectId != null && s.queue[index].id !== expectId) return;
    this.showWithout((j) => j === index);
  }

  /** The queue without the rows at the places `gone` names, never the playing one's. */
  private showWithout(gone: (index: number) => boolean): void {
    this.show([...this.s.value.queue.keys()].filter((j) => !gone(j)));
  }

  /** The queue as `order`, its places now in their new order (those left out are gone), with what is next worked out from it. */
  private show(order: number[]): void {
    const s = this.s.value;
    const queue = order.map((j) => s.queue[j]);
    const queueKinds = order.map((j) => s.queueKinds[j]);
    const index = order.indexOf(s.index);
    const upNext = queue.slice(index + 1, index + 1 + UP_NEXT_MAX).map((track, k): UpNextItem => {
      const kind = queueKinds[index + 1 + k];
      return { track, index: index + 1 + k, ...(kind === 'a' && { auto: true }), ...(kind === 'q' && { queued: true }) };
    });
    this.builtFrom = '';
    this.s.value = { ...s, queue, queueKinds, index, current: queue[index] ?? null, upNext };
  }

  async removeIds(ids: string[], opts?: { autoOnly?: boolean }): Promise<void> {
    const unique = [...new Set(ids)];
    for (let k = 0; k < unique.length; k += BRIDGE_MAX_ITEMS)
      await JukePlayer.removeIds({ ids: unique.slice(k, k + BRIDGE_MAX_ITEMS), ...(opts?.autoOnly && { autoOnly: true }) });
  }

  /**
   * Add to queue: with nothing playing, a list of those songs (Q3). Before native's first state,
   * native decides (its own empty-queue branch): its queue may be a restored session.
   */
  async addToQueue(all: Track[]): Promise<void> {
    const tracks = playable(all).slice(0, BRIDGE_MAX_ITEMS);
    if (!tracks.length) {
      if (all.length) toast("Can't play this track");
      return;
    }
    if (isEmpty(this.s.value)) return this.playList(tracks, 0);
    this.remember(tracks);
    await JukePlayer.addToQueue({ tracks: tracks.map(toNative) });
  }

  async restore(removal: number): Promise<void> {
    if (removal) await JukePlayer.restore({ removal });
  }

  async addAutoplay(all: Track[], seedId: string): Promise<void> {
    const tracks = playable(all).slice(0, BRIDGE_MAX_ITEMS);
    if (!tracks.length) return;
    this.remember(tracks);
    await JukePlayer.addAutoplay({ tracks: tracks.map(toNative), seedId });
  }

  setAutoplay = (enabled: boolean) => JukePlayer.setAutoplay({ enabled });

  /**
   * A listener added after the last signal (autoplay starts once the settings are read, and
   * native repeats a signal the page missed as soon as this one listens) hears it too.
   */
  onQueueLow(cb: (e: QueueLow) => void): () => void {
    this.lowListeners.add(cb);
    const last = this.lastLow;
    if (last) queueMicrotask(() => this.lowListeners.has(cb) && cb(last));
    return () => this.lowListeners.delete(cb);
  }

  setQuality = (quality: Quality) => JukePlayer.setQuality({ quality });
  setCrossfade = (ms: CrossfadeMs) => JukePlayer.setCrossfade({ ms });
  setGapless = (enabled: boolean) => JukePlayer.setGapless({ enabled });
  setNormalise = (enabled: boolean) => JukePlayer.setNormalise({ enabled });
  setSleepTimer = (choice: SleepChoice | null) =>
    JukePlayer.setSleepTimer({ minutes: typeof choice === 'number' ? choice : 0, endOfTrack: choice === 'end' }).then(() => true);
  setNetworkPrefs = (prefs: { ipv4: Ipv4Mode }) => JukePlayer.setNetworkPrefs({ ipv4: prefs.ipv4 });
  retryNow = () => JukePlayer.retryNow();

  async netStatus(): Promise<NetStatus | null> {
    const s = await JukePlayer.getNetStatus();
    if (!s || typeof s !== 'object') return null;
    const l = s.lastLimit;
    return {
      family: s.family === 'IPv4' || s.family === 'IPv6' ? s.family : undefined,
      ipv4: IPV4_MODES.includes(s.ipv4 as Ipv4Mode) ? (s.ipv4 as Ipv4Mode) : 'auto',
      autoIpv4: s.autoIpv4 === true,
      lastLimit:
        l && Number.isFinite(Number(l.at)) && typeof l.reason === 'string'
          ? { at: Number(l.at), reason: l.reason, surface: l.surface === 'music' || l.surface === 'background' ? l.surface : 'playback' }
          : undefined,
    };
  }
}

/** A track native accepts (a valid 11-character video id or a Jukebox MP3, an id it takes). */
function isPlayable(t: Track): boolean {
  return hasAudio(t) && !!t.id && t.id.length <= BRIDGE_MAX_STRING;
}

function playable(tracks: Track[]): Track[] {
  return tracks.filter(isPlayable);
}

/** How long playList waits for native to report the new track before trusting events again. */
const EXPECT_MS = 4000;
