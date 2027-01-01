/*
 * Adapted from Metrolist (https://github.com/MetrolistGroup/Metrolist), shared/src/commonMain/kotlin/com/metrolist/shared/playback/MusicQueue.kt at commit
 * 423bc68f69dbb505d2139c9b09a3ba76026d1457, GPL-3.0. Changed for CyberJuke (2026-11): translated to TypeScript with legacy shuffle only, each entry a list, queued or autoplay song, Undo tokens, the next, previous and repeat rules folded in, and a Queued by you
 * run as CyberJuke 1.4.0 had it (its keepQueuedNext, src/player/queue.ts at v1.4.0) in place of Metrolist's playNext and addToQueue.
 * next, prev and setRepeat follow androidApp/src/main/kotlin/com/metrolist/android/playback/PlayerConnection.kt,
 * ExoPlaybackPlayer.kt and AndroidPlaybackPolicies.kt (same folder), at the same commit.
 */
/**
 * The play queue: `entries` in play order (history, the current entry, Up next) and `original`, the
 * list order that shuffle off goes back to. The rules are in tests/spec/queue-rules.json.
 */
import { UP_NEXT_MAX } from '../core/guards';
import { shuffled } from '../core/shuffle';
import type { RepeatMode } from './native';
import type { QueueKind } from './types';

/** Played entries kept behind the current one by trimHistory. */
export const KEEP_PLAYED = 50;
/** P1: Metrolist's RESTART_CURRENT_ITEM_THRESHOLD_MS (ExoPlaybackPlayer.kt): Previous from then on restarts the song. */
export const RESTART_MS = 5000;
const UNDO_MAX = 20;

/**
 * A list song, a song queued by you (QB1), one of those once it played (QB4: it plays once) or an autoplay song:
 * Metrolist's generated sources (AUTO_MIX, RECOMMENDED).
 */
type Kind = 'list' | 'queued' | 'once' | 'auto';
const LETTER: Record<Kind, QueueKind> = { list: 'l', queued: 'q', once: 'o', auto: 'a' };

/** An entry is known by identity: the same song can be in the queue twice. */
interface Entry<T> {
  item: T;
  kind: Kind;
}

/** Metrolist's QueueRemoval, for the one entry ✕ removes. */
interface Removal<T> {
  item: T;
  kind: Kind;
  index: number;
  originalIndex: number;
  previousCurrentIndex: number;
  currentIndexAfterRemoval: number;
  wasShuffled: boolean;
  /** The queued entry that ✕ on the playing one made current: Undo queues it again. */
  requeue?: Entry<T>;
  /** The Shuffle (`shuffles`) in which it was one of `beforeTop`: Undo then makes the new entry one; else -1. */
  beforeTop: number;
}

/** `entry` inserted at `index`, or at the end: Metrolist's mergeRestoredEntries for one entry. */
const merged = <E>(retained: E[], index: number, entry: E): E[] => {
  const at = Math.min(index, retained.length);
  return [...retained.slice(0, at), entry, ...retained.slice(at)];
};

/** QB3: `list` with `queued` right after `current`, or `list` itself if they are there already. */
const queuedAfter = <T>(list: Entry<T>[], current: Entry<T>, queued: Entry<T>[]): Entry<T>[] => {
  const at = list.indexOf(current) + 1;
  if (queued.every((e, k) => list[at + k] === e)) return list;
  const rest = list.filter((e) => e.kind !== 'queued');
  const from = rest.indexOf(current) + 1;
  return [...rest.slice(0, from), ...queued, ...rest.slice(from)];
};

export class MusicQueue<T extends { id: string }> {
  // Arrays are replaced, never changed in place, as Metrolist's lists: `entries` and `original` may be one array.
  private entries: Entry<T>[] = [];
  private original: Entry<T>[] = [];
  private i = -1;
  private shuf = false;
  /** D28: the entries before the one Shuffle went on at, in list order (they played before it), and which Shuffle that was. */
  private beforeTop = new Set<Entry<T>>();
  private shuffles = 0;
  private rep: RepeatMode = 'off';
  /** Undo tokens of this queue (Metrolist's undoIdentity): setList clears them. */
  private removals = new Map<number, Removal<T>>();
  /** The songs the last Clear took (QB9) and its Undo token. They go back after the current song, so no places are kept. */
  private cleared: { token: number; items: T[] } | null = null;
  private nextToken = 1;

  constructor(private readonly rand: () => number = Math.random) {}

  get items(): T[] {
    return this.entries.map((e) => e.item);
  }
  get index(): number {
    return this.i;
  }
  get current(): T | null {
    return this.entries[this.i]?.item ?? null;
  }
  get length(): number {
    return this.entries.length;
  }
  get shuffle(): boolean {
    return this.shuf;
  }
  get repeat(): RepeatMode {
    return this.rep;
  }
  /** Entries after the current one. */
  get ahead(): number {
    return this.entries.length - 1 - this.i;
  }
  /** Each entry's kind as the player state says it (PlayerState.queueKinds). */
  get kinds(): QueueKind[] {
    return this.entries.map((e) => LETTER[e.kind]);
  }
  /** Autoplay entries after the current one. */
  get autoAhead(): number {
    return this.entries.slice(this.i + 1).filter((e) => e.kind === 'auto').length;
  }
  isAuto(index: number): boolean {
    return this.entries[index]?.kind === 'auto';
  }
  isQueued(index: number): boolean {
    return this.entries[index]?.kind === 'queued';
  }
  originalIds(): string[] {
    return this.original.map((e) => e.item.id);
  }
  upNextItems(max = UP_NEXT_MAX): { item: T; index: number; auto?: true; queued?: true }[] {
    return this.entries
      .slice(this.i + 1, this.i + 1 + max)
      .map((e, k) => ({ item: e.item, index: this.i + 1 + k, ...(e.kind === 'auto' && { auto: true }), ...(e.kind === 'queued' && { queued: true }) }));
  }

  private entry(item: T, kind: Kind): Entry<T> {
    return { item, kind };
  }

  /**
   * setQueue: a new queue, unshuffled, at `start`, the queued songs kept right after it (D20) but the start song's,
   * which plays once (D22); `shuffled` is a Shuffle button's start (Metrolist's shuffleQueue).
   */
  setList(items: T[], start: number, opts?: { shuffled?: boolean }): T | null {
    this.i = Math.min(Math.max(start, -1), items.length - 1);
    const queued = this.entries.filter((e) => e.kind === 'queued' && e.item.id !== items[this.i]?.id);
    const list = items.map((x) => this.entry(x, 'list'));
    this.removals.clear();
    this.cleared = null;
    this.original = this.entries = this.i < 0 ? list : [...list.slice(0, this.i + 1), ...queued, ...list.slice(this.i + 1)];
    this.shuf = false;
    if (opts?.shuffled) this.toggleShuffle();
    return this.current;
  }

  /**
   * addToQueue(recs) and appendPage unshuffled: appended at the end of both lists. Under repeat all an
   * autoplay batch is dropped, as Metrolist strips autoplay songs again whenever the queue changes then.
   */
  addBatch(items: T[], auto: boolean): void {
    if (auto && this.rep === 'all') return;
    const added = items.map((x) => this.entry(x, auto ? 'auto' : 'list'));
    this.entries = [...this.entries, ...added];
    this.original = [...this.original, ...added];
  }

  /**
   * QB1, QB2: at the bottom of the queued songs, in their order. The list stays whole: a song in it is added as a new
   * entry, and plays again when the list gets there. A copy already waiting, or a suggestion, moves there instead (the
   * first one). With nothing playing they start a list (Q3). A copy this call queued is never moved again (D21): the
   * same song twice in one call is queued twice.
   */
  addToQueue(items: T[]): void {
    if (!this.current) {
      this.setList(items, 0);
      return;
    }
    const ahead = this.entries.slice(this.i + 1);
    for (const item of items) {
      const k = ahead.findIndex((x) => x.kind !== 'list' && x.item.id === item.id);
      const e = k >= 0 ? ahead.splice(k, 1)[0] : this.entry(item, 'queued');
      e.kind = 'queued';
      // To the end of both lists: keepQueuedNext then puts it last of the queued ones.
      const last = (xs: Entry<T>[]) => [...xs.filter((x) => x !== e), e];
      this.entries = last(this.entries);
      this.original = this.shuf ? last(this.original) : this.entries;
    }
    this.keepQueuedNext();
  }

  /**
   * QB3, QB4 (CyberJuke 1.4.0's keepQueuedNext): the current entry is no longer queued, a queued song that played leaves
   * the queue as soon as another entry is current, as in Spotify (D31), and the queued ones are right after the current
   * one, in their order, in both lists. R2: under repeat all, so does a suggestion that was playing as it went on.
   */
  private keepQueuedNext(): void {
    const current = this.entries[this.i];
    if (!current) return;
    if (current.kind === 'queued') current.kind = 'once';
    if (this.drop(this.entries.filter((e) => (e.kind === 'once' || (this.rep === 'all' && e.kind === 'auto')) && e !== current))) return;
    const queued = this.entries.filter((e) => e.kind === 'queued');
    this.entries = queuedAfter(this.entries, current, queued);
    this.original = this.shuf ? queuedAfter(this.original, current, queued) : this.entries;
    this.i = this.entries.indexOf(current);
  }

  /**
   * The next entry, or null at the end. `auto` is the song ending by itself: repeat one replays it
   * (AndroidPlaybackPolicies.repeatedQueueIndex). Repeat all wraps to the first entry, also for Next
   * (PlayerConnection.skipToNextInternal).
   */
  next(auto = false): T | null {
    if (!this.current) return null;
    if (auto && this.rep === 'one') return this.current;
    if (this.i < this.entries.length - 1) this.i++;
    else if (this.rep === 'all') this.i = 0;
    else return null;
    this.keepQueuedNext();
    return this.current;
  }

  /** ExoPlaybackPlayer.skipToPrevious with its repeat all wrap (shouldWrapToLastItem, shouldRestartCurrentItem). */
  prev(positionMs: number): 'restart' | 'moved' {
    const last = this.entries.length - 1;
    if (this.rep === 'all' && this.i === 0 && last > 0 && positionMs < RESTART_MS) this.i = last;
    else if (positionMs >= RESTART_MS || this.i <= 0) return 'restart';
    else this.i--;
    this.keepQueuedNext();
    return 'moved';
  }

  /** J1 (D31): the tapped entry plays where it is, an autoplay one too; the queued songs stay next (QB3). */
  skipTo(index: number): T | null {
    const e = this.entries[index];
    if (!e) return null;
    this.i = index;
    this.keepQueuedNext();
    return e.item;
  }

  /** toggleShuffle with legacyShuffle = true, where preserveHistory doesn't matter. */
  setShuffle(on: boolean): void {
    if (on !== this.shuf) this.toggleShuffle();
  }

  private toggleShuffle(): void {
    if (!this.entries.length) return;
    const current = this.entries[this.i];
    if (this.shuf) {
      this.entries = this.original;
      this.shuf = false;
      this.i = this.entries.indexOf(current);
      this.keepQueuedNext();
      return;
    }
    const prefix = current ? [current] : [];
    const upcoming = (kind: Kind) => this.original.filter((e) => e !== current && e.kind === kind);
    const top = this.original.indexOf(current); // -1 with nothing playing: no song before it
    this.beforeTop = new Set(this.original.slice(0, Math.max(0, top)));
    this.shuffles++;
    // A song ✕ took away before Shuffle and Undo brings back before the top was one of them.
    for (const r of this.removals.values()) r.beforeTop = r.originalIndex <= top ? this.shuffles : -1;
    this.shuf = true;
    // SH1, QB3: the queued songs stay next, unshuffled (QB4: a played queued song is only ever the current one).
    this.entries = [...prefix, ...upcoming('queued'), ...shuffled(upcoming('list'), this.rand), ...upcoming('auto')];
    this.i = prefix.length - 1;
    this.keepQueuedNext();
  }

  /**
   * R2: repeat all removes every autoplay entry but the current one (AndroidPlaybackPolicies.generatedQueueIndicesToRemoveForRepeat).
   */
  setRepeat(mode: RepeatMode): void {
    this.rep = mode;
    if (mode === 'all') this.drop(this.entries.filter((e, j) => j !== this.i && e.kind === 'auto'));
    this.keepQueuedNext();
  }

  /** Our addition: Autoplay turned off removes the upcoming autoplay entries. Returns how many went. */
  dropAuto(): number {
    return this.drop(this.entries.slice(this.i + 1).filter((e) => e.kind === 'auto'));
  }

  /**
   * Our addition (D28): Autoplay turned off on a song's radio removes its upcoming list entries, its similar songs.
   * Shuffled, those before the song Shuffle went on at (SH1, `beforeTop`: it may be gone since) in `original` played
   * before it: they move to the front, in list order, as history, and stay; the songs heard since keep their order
   * after them. Pending Undo tokens go then, as their places no longer hold. Returns how many went.
   */
  dropList(): number {
    const current = this.entries[this.i];
    if (!current) return 0;
    const before = this.shuf ? this.beforeTop : new Set<Entry<T>>();
    const ahead = this.entries.slice(this.i + 1);
    const played = new Set(ahead.filter((e) => e.kind === 'list' && before.has(e)));
    if (played.size) {
      this.entries = [...this.original.filter((e) => played.has(e)), ...this.entries.slice(0, this.i), current, ...ahead.filter((e) => !played.has(e))];
      this.i = this.entries.indexOf(current);
      this.removals.clear();
    }
    return this.drop(this.entries.slice(this.i + 1).filter((e) => e.kind === 'list'));
  }

  /**
   * J3, QB5. A queued song stays among the queued ones, and another song stays out of them: they are put back right
   * after the current one. Returns whether the queue changed: a move they put back is none.
   */
  move(from: number, to: number): boolean {
    const [entries, original] = [this.entries, this.original];
    this.reorder(from, to);
    this.keepQueuedNext();
    if (this.entries.every((e, k) => e === entries[k])) [this.entries, this.original] = [entries, original];
    return this.entries !== entries;
  }

  /** MusicQueue.move: unshuffled, the move becomes the list order. */
  private reorder(from: number, to: number): void {
    const n = this.entries.length;
    if (from < 0 || from >= n || to < 0 || to >= n || from === to) return;
    const current = this.entries[this.i];
    const moved = [...this.entries];
    moved.splice(to, 0, ...moved.splice(from, 1));
    this.entries = moved;
    if (!this.shuf) this.original = moved;
    this.i = moved.indexOf(current);
  }

  /** Whether removing `index` stops the player: the playing last entry, unless repeat all wraps (J2). */
  stopsAt(index: number): boolean {
    return index === this.i && index === this.entries.length - 1 && this.rep !== 'all';
  }

  /**
   * J2. MusicQueue.removeAt for one entry: the next one slides into its place. The playing last one goes to the first, as
   * Media3 does (removeMediaItemsInternal): under repeat all the wrap plays it, else the player stops there
   * (stopsAt). Returns an Undo token, or 0.
   */
  remove(index: number): number {
    const e = this.entries[index];
    if (!e) return 0;
    const next = index === this.i ? this.entries[index + 1] : undefined;
    const requeue = next?.kind === 'queued' ? next : undefined;
    const r = {
      item: e.item,
      kind: e.kind,
      index,
      originalIndex: this.original.indexOf(e),
      previousCurrentIndex: this.i,
      wasShuffled: this.shuf,
      requeue,
      beforeTop: this.shuf && this.beforeTop.has(e) ? this.shuffles : -1,
    };
    const last = index === this.i && index === this.entries.length - 1;
    this.drop([e]);
    if (last && this.entries.length) this.i = 0;
    const token = this.nextToken++;
    this.removals.set(token, { ...r, currentIndexAfterRemoval: this.i });
    for (const old of this.removals.keys()) if (this.removals.size > UNDO_MAX) this.removals.delete(old);
    return token;
  }

  /**
   * J2, QB5. MusicQueue.restore: back at its places, a queued song among the queued ones, and the same song current
   * if nothing moved on, with the queued song it made current queued again. False
   * for an unknown token, for an autoplay song under repeat all or without `autoplay` (the
   * Autoplay setting off), which would remove it again, and for a list song without `list` (a song's radio's
   * similar song with Autoplay off, D28).
   */
  restore(token: number, autoplay = true, list = true): boolean {
    if (token && token === this.cleared?.token) return this.restoreCleared(this.cleared.items);
    const r = this.removals.get(token);
    if (!r) return false;
    this.removals.delete(token);
    if ((r.kind === 'auto' && (!autoplay || this.rep === 'all')) || (r.kind === 'list' && !list)) return false;
    const e = this.entry(r.item, r.kind);
    if (r.beforeTop === this.shuffles) this.beforeTop.add(e);
    const before = this.i;
    const current = this.entries[before];
    const canonical = merged(this.original, r.originalIndex, e);
    let restored: Entry<T>[];
    if (!this.shuf && r.wasShuffled) {
      const kept = this.entries.slice(0, before + 1);
      const prefix = r.index <= r.previousCurrentIndex ? merged(kept, r.index, e) : kept;
      const inPrefix = new Set(prefix);
      restored = [...prefix, ...canonical.filter((x) => !inPrefix.has(x))];
    } else {
      restored = merged(this.entries, this.shuf ? r.index : r.originalIndex, e);
    }
    this.entries = restored;
    const same = this.shuf === r.wasShuffled && before === r.currentIndexAfterRemoval;
    const index = same ? r.previousCurrentIndex : restored.indexOf(current);
    this.i = Math.min(Math.max(index, -1), restored.length - 1);
    this.original = this.shuf ? canonical : restored;
    // Decided by Metrolist's index-only "nothing moved on" check (same), as is which song plays.
    if (same && current && r.requeue === current) current.kind = 'queued';
    this.keepQueuedNext();
    return true;
  }

  /** QB9: every queued song still to come goes, the playing one stays. Returns an Undo token for all of them, or 0. */
  clearQueued(): number {
    const queued = this.entries.filter((e) => e.kind === 'queued');
    if (!this.drop(queued)) return 0;
    this.cleared = { token: this.nextToken++, items: queued.map((e) => e.item) };
    return this.cleared.token;
  }

  /** QB9: Undo of Clear. First of the queued songs; keepQueuedNext does the list order. */
  private restoreCleared(items: T[]): boolean {
    this.cleared = null;
    if (!this.current) return false;
    const next = this.i + 1;
    this.entries = [...this.entries.slice(0, next), ...items.map((x) => this.entry(x, 'queued')), ...this.entries.slice(next)];
    this.keepQueuedNext();
    return true;
  }

  /**
   * Every entry with one of these ids goes (with `autoOnly`, every autoplay one), the current one too (then the next
   * slides in), and so does a pending Undo of one. Callers send the ids still queued: a ✕'d song with no copy left keeps
   * its Undo, and signing out dismisses those toasts (stores/account). Returns whether the current entry changed.
   */
  removeIds(ids: ReadonlySet<string>, autoOnly = false): boolean {
    const current = this.entries[this.i];
    const hit = (e: { item: T; kind: Kind }) => ids.has(e.item.id) && (!autoOnly || e.kind === 'auto');
    for (const [token, r] of this.removals) if (hit(r)) this.removals.delete(token);
    if (this.cleared) this.cleared.items = this.cleared.items.filter((item) => !hit({ item, kind: 'queued' }));
    this.drop(this.entries.filter(hit));
    return this.entries[this.i] !== current;
  }

  /** Our addition, for endless queues: keeps at most KEEP_PLAYED played autoplay entries, or played entries of any kind when `all`. */
  trimHistory(all: boolean): void {
    const played = this.entries.slice(0, Math.max(0, this.i)).filter((e) => all || e.kind === 'auto');
    this.drop(played.slice(0, Math.max(0, played.length - KEEP_PLAYED)));
  }

  /**
   * Removes entries from both lists; the current index follows as in MusicQueue.removeAt, and the queued songs
   * stay next (QB3, QB4). Returns how many went.
   */
  private drop(gone: Entry<T>[]): number {
    if (!gone.length) return 0;
    const set = new Set(gone);
    // Pending Undo tokens move down with the entries, so each still lands between the same neighbours.
    const at = (xs: Entry<T>[]) => xs.flatMap((e, k) => (set.has(e) ? [k] : []));
    const shown = at(this.entries);
    const listed = at(this.original);
    const shift = (dropped: number[], k: number) => k - dropped.filter((x) => x < k).length;
    for (const r of this.removals.values()) {
      r.index = shift(shown, r.index);
      r.originalIndex = shift(listed, r.originalIndex);
      r.previousCurrentIndex = shift(shown, r.previousCurrentIndex);
      r.currentIndexAfterRemoval = shift(shown, r.currentIndexAfterRemoval);
    }
    this.entries = this.entries.filter((e) => !set.has(e));
    this.original = this.original.filter((e) => !set.has(e));
    this.i = Math.min(Math.max(shift(shown, this.i), -1), this.entries.length - 1);
    this.keepQueuedNext();
    return set.size;
  }
}
