/*
 * Adapted from Metrolist (https://github.com/MetrolistGroup/Metrolist), shared/src/commonMain/kotlin/com/metrolist/shared/playback/MusicQueue.kt at commit
 * 423bc68f69dbb505d2139c9b09a3ba76026d1457, GPL-3.0. Changed for CyberJuke (2026-11): translated to TypeScript with legacy shuffle only, each entry a list, queued or autoplay song, Undo tokens, the next, previous and repeat rules folded in, and a Queued by you
 * run as CyberJuke 1.4.0 had it (its keepQueuedNext, src/player/queue.ts at v1.4.0) in place of Metrolist's playNext and addToQueue.
 * next, prev, setRepeat and skipTo follow androidApp/src/main/kotlin/com/metrolist/android/playback/PlayerConnection.kt,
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

/**
 * A list song, a song queued by you (QB1), one of those once it played (QB4: it plays once) or an autoplay song:
 * Metrolist's generated sources (AUTO_MIX, RECOMMENDED).
 */
type Kind = 'list' | 'queued' | 'once' | 'auto';

/** An entry is known by identity: the same song can be in the queue twice. */
interface Entry<T> {
  item: T;
  kind: Kind;
  /** D25: it has been the playing song. Played shows only these. */
  heard: boolean;
}

/** Metrolist's QueueRemoval, for the one entry ✕ removes. */
interface Removal<T> {
  item: T;
  kind: Kind;
  heard: boolean;
  index: number;
  originalIndex: number;
  previousCurrentIndex: number;
  currentIndexAfterRemoval: number;
  wasShuffled: boolean;
  /** The queued entry that ✕ on the playing one made current: Undo queues it again. */
  requeue?: Entry<T>;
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
  const rest = list.filter((e) => !queued.includes(e));
  const from = rest.indexOf(current) + 1;
  return [...rest.slice(0, from), ...queued, ...rest.slice(from)];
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
  /** A played queued song ahead (Previous back onto another, D24) shows under Queued by you, as it was queued. */
  upNextItems(max = UP_NEXT_MAX): { item: T; index: number; auto?: true; queued?: true }[] {
    return this.entries.slice(this.i + 1, this.i + 1 + max).map((e, k) => ({ item: e.item, index: this.i + 1 + k, ...(e.kind === 'auto' && { auto: true }), ...(e.kind !== 'list' && e.kind !== 'auto' && { queued: true }) }));
  }
  /**
   * Played: the indices before the current one of the songs heard (D25), every played queued song (at the top, D24)
   * and the last `max` others.
   */
  previousIndices(max = UP_NEXT_MAX): number[] {
    const played = Array.from({ length: Math.max(0, this.i) }, (_, k) => k).filter((k) => this.entries[k].heard);
    const once = (k: number) => this.entries[k].kind === 'once';
    return [...played.filter(once), ...played.filter((k) => !once(k)).slice(-max)].sort((a, b) => a - b);
  }

  private entry(item: T, kind: Kind, heard = false): Entry<T> {
    return { item, kind, heard };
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
    this.original = this.entries = this.i < 0 ? list : [...list.slice(0, this.i + 1), ...queued, ...list.slice(this.i + 1)];
    this.shuf = false;
    // D25: a new list has nothing heard but the start song, now playing.
    if (opts?.shuffled) this.toggleShuffle();
    else this.keepQueuedNext();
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
   * QB1, QB2: at the bottom of the queued songs, in their order. The first upcoming copy of a song moves there,
   * any other song is added; with nothing playing they start a list (Q3). A copy this call queued is never moved
   * again (D21): the same song twice in one call is queued twice.
   */
  addToQueue(items: T[]): void {
    if (!this.current) {
      this.setList(items, 0);
      return;
    }
    const ahead = this.entries.slice(this.i + 1);
    for (const item of items) {
      const k = ahead.findIndex((x) => x.item.id === item.id);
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
   * QB3, QB4 (CyberJuke 1.4.0's keepQueuedNext): the current entry is no longer queued, a queued song that played
   * (it plays once) stays among the played ones, at their top (D24), and the queued ones are right after it, in their
   * order, in both lists. Repeat all's wrap starts Played over (`wrapped`), and while the last song plays its next is
   * the first: the player loads it ahead, so the played queued ones at the top go then. `kept` is the run to keep
   * after the current one, if it was taken before a move (J3).
   */
  private keepQueuedNext(wrapped = false, kept?: Entry<T>[]): void {
    const current = this.entries[this.i];
    if (!current) return;
    current.heard = true;
    if (current.kind === 'queued') current.kind = 'once';
    // D24: back on a played queued song, the played queued ones in the run right after it stay, to go forward
    // through as they played; any other ahead goes to the top of Played.
    const run = kept ?? this.queuedRun();
    this.tuck(this.entries.slice(this.i + 1).filter((e) => e.kind === 'once' && !run.includes(e)));
    const top = this.rep === 'all' && this.i === this.entries.length - 1 ? this.entries.findIndex((e) => e.kind !== 'once' || e === current) : 0;
    if (this.drop(wrapped ? this.entries.filter((e) => e.kind === 'once' && e !== current) : this.entries.slice(0, top))) return;
    const queued = this.entries.filter((e) => e.kind === 'queued' || run.includes(e));
    this.entries = queuedAfter(this.entries, current, queued);
    this.original = this.shuf ? queuedAfter(this.original, current, queued) : this.entries;
    this.i = this.entries.indexOf(current);
  }

  /** D24: with a played queued song current, the queued and played queued songs in the run right after it. */
  private queuedRun(): Entry<T>[] {
    if (this.entries[this.i]?.kind !== 'once') return [];
    const ahead = this.entries.slice(this.i + 1);
    const end = ahead.findIndex((e) => e.kind !== 'queued' && e.kind !== 'once');
    return end < 0 ? ahead : ahead.slice(0, end);
  }

  /**
   * The next entry, or null at the end. `auto` is the song ending by itself: repeat one replays it
   * (AndroidPlaybackPolicies.repeatedQueueIndex). Repeat all wraps to the first entry, also for Next
   * (PlayerConnection.skipToNextInternal).
   */
  next(auto = false): T | null {
    if (!this.current) return null;
    if (auto && this.rep === 'one') return this.current;
    const wrapped = this.i === this.entries.length - 1;
    if (!wrapped) this.i++;
    else if (this.rep === 'all') this.i = 0;
    else return null;
    this.keepQueuedNext(wrapped);
    return this.current;
  }

  /**
   * ExoPlaybackPlayer.skipToPrevious with its repeat all wrap (shouldWrapToLastItem, shouldRestartCurrentItem), onto
   * the nearest song heard (D25): with none, it restarts the song.
   */
  prev(positionMs: number): 'restart' | 'moved' {
    const to = this.previousIndex();
    if (positionMs >= RESTART_MS || to < 0) return 'restart';
    this.i = to;
    this.keepQueuedNext();
    return 'moved';
  }

  /** Where Previous goes: the nearest song heard before the current one (D25), else under repeat all from the first song the last, else -1. */
  private previousIndex(): number {
    for (let k = this.i - 1; k >= 0; k--) if (this.entries[k].heard) return k;
    return this.rep === 'all' && this.i === 0 && this.entries.length > 1 ? this.entries.length - 1 : -1;
  }

  /**
   * J1. A tapped upcoming autoplay song moves right after the current one first (PlayerConnection.queueSelectionTargetIndex);
   * the queued songs stay next (QB3).
   */
  skipTo(index: number): T | null {
    const e = this.entries[index];
    if (!e) return null;
    const target = e.kind === 'auto' && index > this.i ? this.i + 1 : index;
    this.reorder(index, target);
    this.i = target;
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
    // SH1, QB3: the queued songs stay next, unshuffled, with the run after a played queued song (D24); QB4: the other
    // played queued ones stay played, before the playing song (with nothing playing, nothing has played).
    const run = this.queuedRun();
    const upcoming = (kind: Kind) => this.original.filter((e) => e !== current && e.kind === kind && !run.includes(e));
    const prefix = current ? [...upcoming('once'), current] : [];
    this.shuf = true;
    this.entries = [...prefix, ...run, ...upcoming('queued'), ...shuffled(upcoming('list'), this.rand), ...upcoming('auto')];
    this.i = prefix.length - 1;
    this.keepQueuedNext();
  }

  /**
   * R2: repeat all removes every autoplay entry but the current one (AndroidPlaybackPolicies.generatedQueueIndicesToRemoveForRepeat);
   * at the last song, the played queued songs at the top go too (QB4).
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
   * J3, QB5. A queued song stays among the queued ones, and another song stays out of them: they are put back right
   * after the current one. A played queued song moved from the played ones past it is queued again, to hear it again
   * (QB4). Returns whether the queue changed: a move they put back is none.
   */
  move(from: number, to: number): boolean {
    const [entries, original] = [this.entries, this.original];
    const e = this.entries[from];
    const played = from < this.i;
    // Taken before the move, so a song moved into the run lands after it (J3), not cutting it short (D24).
    const run = this.queuedRun();
    this.reorder(from, to);
    if (e?.kind === 'once' && played && this.entries.indexOf(e) > this.i) e.kind = 'queued';
    this.keepQueuedNext(false, run);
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

  /** J2. MusicQueue.removeAt for one entry: the next one slides into its place. Returns an Undo token, or 0. */
  remove(index: number): number {
    const e = this.entries[index];
    if (!e) return 0;
    const next = index === this.i ? this.entries[index + 1] : undefined;
    const requeue = next?.kind === 'queued' ? next : undefined;
    const r = { item: e.item, kind: e.kind, heard: e.heard, index, originalIndex: this.original.indexOf(e), previousCurrentIndex: this.i, wasShuffled: this.shuf, requeue };
    this.drop([e]);
    const token = this.nextToken++;
    this.removals.set(token, { ...r, currentIndexAfterRemoval: this.i });
    for (const old of this.removals.keys()) if (this.removals.size > UNDO_MAX) this.removals.delete(old);
    return token;
  }

  /**
   * J2, QB5. MusicQueue.restore: back at its places, a queued song among the queued ones, and the same song current
   * if nothing moved on, with the queued song it made current queued again. False
   * for an unknown token, and for an autoplay song under repeat all or without `autoplay` (the
   * Autoplay setting off), which would remove it again.
   */
  restore(token: number, autoplay = true): boolean {
    const r = this.removals.get(token);
    if (!r) return false;
    this.removals.delete(token);
    if (r.kind === 'auto' && (!autoplay || this.rep === 'all')) return false;
    const e = this.entry(r.item, r.kind, r.heard);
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
    if (same && r.requeue === current) current.kind = 'queued';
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
    this.drop(this.entries.filter(hit));
    return this.entries[this.i] !== current;
  }

  /**
   * Our addition, for endless queues: keeps at most KEEP_PLAYED played autoplay entries, or played entries of any kind
   * when `all`, but the played queued ones, which Played always shows (QB4).
   */
  trimHistory(all: boolean): void {
    const played = this.entries.slice(0, Math.max(0, this.i)).filter((e) => (all ? e.kind !== 'once' : e.kind === 'auto'));
    this.drop(played.slice(0, Math.max(0, played.length - KEEP_PLAYED)));
  }

  /**
   * D24: played queued entries after the current one go to the top of both lists, in their order, before those moved
   * there already: walking back, the latest goes first, so they stay in the order heard.
   */
  private tuck(back: Entry<T>[]): void {
    if (!back.length) return;
    const set = new Set(back);
    const current = this.entries[this.i];
    const tucked = (xs: Entry<T>[]) => {
      const out = xs.flatMap((e, k) => (set.has(e) ? [k] : []));
      // A place between two of them stays between them; any other shifts as drop shifts it, then past them, the top
      // included: an Undo there lands after them.
      const place = (k: number) => (out.includes(k - 1) && out.includes(k) ? out.indexOf(k) : k - out.filter((x) => x < k).length + set.size);
      return { list: [...xs.filter((e) => set.has(e)), ...xs.filter((e) => !set.has(e))], place };
    };
    const shown = tucked(this.entries);
    const listed = tucked(this.original);
    // Pending Undo tokens move with the entries, so each still lands between the same neighbours.
    for (const r of this.removals.values()) {
      r.index = shown.place(r.index);
      r.originalIndex = listed.place(r.originalIndex);
      r.previousCurrentIndex = shown.place(r.previousCurrentIndex);
      r.currentIndexAfterRemoval = shown.place(r.currentIndexAfterRemoval);
    }
    this.entries = shown.list;
    this.original = this.shuf ? listed.list : this.entries;
    this.i = this.entries.indexOf(current);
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
