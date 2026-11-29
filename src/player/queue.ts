/*
 * Adapted from Metrolist (https://github.com/MetrolistGroup/Metrolist), shared/src/commonMain/kotlin/com/metrolist/shared/playback/MusicQueue.kt at commit
 * 423bc68f69dbb505d2139c9b09a3ba76026d1457, GPL-3.0. Changed for CyberJuke (2026-11): translated to TypeScript with legacy shuffle only, one autoplay flag, Undo tokens, the next, previous and repeat rules folded in, and Play next and Add to queue
 * while shuffled keeping their places for shuffle off.
 * next, prev, setRepeat, skipTo and insert follow androidApp/src/main/kotlin/com/metrolist/android/playback/PlayerConnection.kt,
 * ExoPlaybackPlayer.kt and AndroidPlaybackPolicies.kt (same folder), at the same commit.
 */
/**
 * The play queue: `entries` in play order (history, the current entry, Up next) and `original`, the
 * list order that shuffle off goes back to. The rules are in tests/spec/queue-rules.json.
 */
import { UP_NEXT_MAX } from '../core/guards';
import { shuffled } from '../core/shuffle';
import type { RepeatMode } from './native';

/** Played entries kept behind the current one by trimHistory. */
export const KEEP_PLAYED = 50;
/** P1: Metrolist's RESTART_CURRENT_ITEM_THRESHOLD_MS (ExoPlaybackPlayer.kt): Previous from then on restarts the song. */
export const RESTART_MS = 5000;
const UNDO_MAX = 20;

/** An entry is known by identity: the same song can be in the queue twice. */
interface Entry<T> {
  item: T;
  /** An autoplay song: Metrolist's generated sources (AUTO_MIX, RECOMMENDED). */
  auto: boolean;
}

/** Metrolist's QueueRemoval, for the one entry ✕ removes. */
interface Removal<T> {
  item: T;
  auto: boolean;
  index: number;
  originalIndex: number;
  previousCurrentIndex: number;
  currentIndexAfterRemoval: number;
  wasShuffled: boolean;
}

/** `entry` inserted at `index`, or at the end: Metrolist's mergeRestoredEntries for one entry. */
const merged = <E>(retained: E[], index: number, entry: E): E[] => {
  const at = Math.min(index, retained.length);
  return [...retained.slice(0, at), entry, ...retained.slice(at)];
};

/** Q2's place in `list`: before the first autoplay entry after `current`, else at the end. */
const queuedAt = <T>(list: Entry<T>[], current: Entry<T>): number => {
  const from = list.indexOf(current);
  const k = list.findIndex((e, j) => j > from && e.auto);
  return k >= 0 ? k : list.length;
};

export class MusicQueue<T extends { id: string }> {
  // Arrays are replaced, never changed in place, as Metrolist's lists: `entries` and `original` may be one array.
  private entries: Entry<T>[] = [];
  private original: Entry<T>[] = [];
  private i = -1;
  private shuf = false;
  private rep: RepeatMode = 'off';
  /** Undo tokens of this queue (Metrolist's undoIdentity): setList clears them. */
  private removals = new Map<number, Removal<T>>();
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
  /** Autoplay entries after the current one. */
  get autoAhead(): number {
    return this.entries.slice(this.i + 1).filter((e) => e.auto).length;
  }
  isAuto(index: number): boolean {
    return this.entries[index]?.auto ?? false;
  }
  originalIds(): string[] {
    return this.original.map((e) => e.item.id);
  }
  upNextItems(max = UP_NEXT_MAX): { item: T; index: number; auto?: true }[] {
    return this.entries.slice(this.i + 1, this.i + 1 + max).map((e, k) => (e.auto ? { item: e.item, index: this.i + 1 + k, auto: true } : { item: e.item, index: this.i + 1 + k }));
  }
  /** History: the indices before the current one, the last `max`. */
  previousIndices(max = UP_NEXT_MAX): number[] {
    const from = Math.max(0, this.i - max);
    return Array.from({ length: Math.max(0, this.i - from) }, (_, k) => from + k);
  }

  private entry(item: T, auto: boolean): Entry<T> {
    return { item, auto };
  }

  /** setQueue: a new queue, unshuffled, at `start`; `shuffled` is a Shuffle button's start (Metrolist's shuffleQueue). */
  setList(items: T[], start: number, opts?: { shuffled?: boolean }): T | null {
    this.removals.clear();
    this.original = this.entries = items.map((x) => this.entry(x, false));
    this.shuf = false;
    this.i = Math.min(Math.max(start, -1), items.length - 1);
    if (opts?.shuffled) this.toggleShuffle();
    return this.current;
  }

  /**
   * addToQueue(recs) and appendPage unshuffled: appended at the end of both lists. Under repeat all an
   * autoplay batch is dropped, as Metrolist strips autoplay songs again whenever the queue changes then.
   */
  addBatch(items: T[], auto: boolean): void {
    if (auto && this.rep === 'all') return;
    const added = items.map((x) => this.entry(x, auto));
    this.entries = [...this.entries, ...added];
    this.original = [...this.original, ...added];
  }

  /** Q1. Several play last-first; with nothing playing they start a list (enqueueOrStartQueue). */
  playNext(items: T[]): void {
    if (!this.current) {
      this.setList(items, 0);
      return;
    }
    // PlayerConnection.addToQueue walks Play next in reverse, so each lands right after the current entry.
    for (const item of [...items].reverse()) this.insert(item, this.i + 1, true);
  }

  /** Q2. Before the first upcoming autoplay song, else at the end; with nothing playing they start a list. */
  addToQueue(items: T[]): void {
    if (!this.current) {
      this.setList(items, 0);
      return;
    }
    for (const item of items) this.insert(item, queuedAt(this.entries, this.entries[this.i]), false);
  }

  /**
   * MusicQueue.playNext / addToQueue for one song at `at` (after the current entry). An upcoming
   * autoplay song is moved there as a list song (PlayerConnection.playNextQueueEntry /
   * addQueueEntry), any other song copied. While shuffled it goes in `original` right after the
   * current entry for Play next (`next`), else before the first autoplay entry after it: the
   * maintainer's decision, where Metrolist leaves a moved song's list place and appends Add to queue.
   */
  private insert(item: T, at: number, next: boolean): void {
    const e = this.entries.find((x, j) => j > this.i && x.auto && x.item.id === item.id) ?? this.entry(item, false);
    e.auto = false;
    const others = (xs: Entry<T>[]) => xs.filter((x) => x !== e);
    const current = this.entries[this.i];
    this.entries = merged(others(this.entries), at, e);
    if (!this.shuf) {
      this.original = this.entries;
      return;
    }
    const listed = others(this.original);
    this.original = merged(listed, next ? listed.indexOf(current) + 1 : queuedAt(listed, current), e);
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
    return this.current;
  }

  /** ExoPlaybackPlayer.skipToPrevious with its repeat all wrap (shouldWrapToLastItem, shouldRestartCurrentItem). */
  prev(positionMs: number): 'restart' | 'moved' {
    const last = this.entries.length - 1;
    if (this.rep === 'all' && this.i === 0 && last > 0 && positionMs < RESTART_MS) this.i = last;
    else if (positionMs >= RESTART_MS || this.i <= 0) return 'restart';
    else this.i--;
    return 'moved';
  }

  /** J1. A tapped upcoming autoplay song moves right after the current one first (PlayerConnection.queueSelectionTargetIndex). */
  skipTo(index: number): T | null {
    const e = this.entries[index];
    if (!e) return null;
    const target = e.auto && index > this.i ? this.i + 1 : index;
    this.move(index, target);
    this.i = target;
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
      return;
    }
    const prefix = current ? [current] : [];
    const upcoming = this.original.filter((e) => e !== current);
    this.shuf = true;
    this.entries = [...prefix, ...shuffled(upcoming.filter((e) => !e.auto), this.rand), ...upcoming.filter((e) => e.auto)];
    this.i = prefix.length - 1;
  }

  /** R2: repeat all removes every autoplay entry but the current one (AndroidPlaybackPolicies.generatedQueueIndicesToRemoveForRepeat). */
  setRepeat(mode: RepeatMode): void {
    this.rep = mode;
    if (mode === 'all') this.drop(this.entries.filter((e, j) => j !== this.i && e.auto));
  }

  /** Our addition: Autoplay turned off removes the upcoming autoplay entries. Returns how many went. */
  dropAuto(): number {
    return this.drop(this.entries.slice(this.i + 1).filter((e) => e.auto));
  }

  /** J3. MusicQueue.move: unshuffled, the move becomes the list order. */
  move(from: number, to: number): void {
    const n = this.entries.length;
    if (from < 0 || from >= n || to < 0 || to >= n || from === to) return;
    const current = this.entries[this.i];
    const moved = [...this.entries];
    moved.splice(to, 0, ...moved.splice(from, 1));
    this.entries = moved;
    if (!this.shuf) this.original = moved;
    this.i = moved.indexOf(current);
  }

  /** J2. MusicQueue.removeAt for one entry: the next one slides into its place. Returns an Undo token, or 0. */
  remove(index: number): number {
    const e = this.entries[index];
    if (!e) return 0;
    const r = { item: e.item, auto: e.auto, index, originalIndex: this.original.indexOf(e), previousCurrentIndex: this.i, wasShuffled: this.shuf };
    this.drop([e]);
    const token = this.nextToken++;
    this.removals.set(token, { ...r, currentIndexAfterRemoval: this.i });
    for (const old of this.removals.keys()) if (this.removals.size > UNDO_MAX) this.removals.delete(old);
    return token;
  }

  /**
   * J2. MusicQueue.restore: back at its places, and the same song current if nothing moved on. False
   * for an unknown token, and for an autoplay song under repeat all or without `autoplay` (the
   * Autoplay setting off), which would remove it again.
   */
  restore(token: number, autoplay = true): boolean {
    const r = this.removals.get(token);
    if (!r) return false;
    this.removals.delete(token);
    if (r.auto && (!autoplay || this.rep === 'all')) return false;
    const e = this.entry(r.item, r.auto);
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
    const index = this.shuf === r.wasShuffled && before === r.currentIndexAfterRemoval ? r.previousCurrentIndex : restored.indexOf(current);
    this.i = Math.min(Math.max(index, -1), restored.length - 1);
    this.original = this.shuf ? canonical : restored;
    return true;
  }

  /**
   * Every entry with one of these ids goes (with `autoOnly`, every autoplay one), the current one too (then the next
   * slides in), and so does a pending Undo of one. Callers send the ids still queued: a ✕'d song with no copy left keeps
   * its Undo, and signing out dismisses those toasts (stores/account). Returns whether the current entry changed.
   */
  removeIds(ids: ReadonlySet<string>, autoOnly = false): boolean {
    const current = this.entries[this.i];
    const hit = (e: { item: T; auto: boolean }) => ids.has(e.item.id) && (!autoOnly || e.auto);
    for (const [token, r] of this.removals) if (hit(r)) this.removals.delete(token);
    this.drop(this.entries.filter(hit));
    return this.entries[this.i] !== current;
  }

  /** Our addition, for endless queues: keeps at most KEEP_PLAYED played autoplay entries, or played entries of any kind when `all`. */
  trimHistory(all: boolean): void {
    const played = this.entries.slice(0, Math.max(0, this.i)).filter((e) => all || e.auto);
    this.drop(played.slice(0, Math.max(0, played.length - KEEP_PLAYED)));
  }

  /** Removes entries from both lists; the current index follows as in MusicQueue.removeAt. Returns how many went. */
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
    return set.size;
  }
}
