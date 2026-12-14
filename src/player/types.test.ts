import { describe, expect, it } from 'vitest';
import type { Track } from '../data/model';
import {
  dropOnAutoplayOff,
  endless,
  moreCanCome,
  nextRepeat,
  queueViewOf,
  wantsMore,
  wrapsToOf,
  type PlayContext,
  type PlayerState,
  type QueueView,
} from './types';

const STATION: PlayContext = { label: 'Signal Radio · CIPHER', mode: 'radio' };
const SONG: PlayContext = { label: 'Home · Latest', mode: 'song' };
const LIST: PlayContext = { label: 'Liked', mode: 'list' };

describe('wantsMore', () => {
  it('an endless queue loads at 5 or fewer ahead (A2); a list with Autoplay on keeps 10 suggestions ahead from its start (A1); repeat stops both (R2, R3)', () => {
    expect(wantsMore({ ahead: 5, autoAhead: 0, repeat: 'off', ctx: STATION, autoplay: false })).toBe(true);
    expect(wantsMore({ ahead: 6, autoAhead: 0, repeat: 'off', ctx: STATION, autoplay: true })).toBe(false);
    expect(wantsMore({ ahead: 40, autoAhead: 0, repeat: 'off', ctx: LIST, autoplay: true })).toBe(true);
    expect(wantsMore({ ahead: 40, autoAhead: 10, repeat: 'off', ctx: LIST, autoplay: true })).toBe(false);
    expect(wantsMore({ ahead: 0, autoAhead: 0, repeat: 'one', ctx: STATION, autoplay: true })).toBe(false);
    expect(wantsMore({ ahead: 0, autoAhead: 0, repeat: 'off', ctx: LIST, autoplay: false })).toBe(false);
  });

  it("D28: a song's radio keeps going only while Autoplay is on; a station and Home's Shuffle whatever the setting", () => {
    expect(wantsMore({ ahead: 0, autoAhead: 0, repeat: 'off', ctx: SONG, autoplay: true })).toBe(true);
    expect(wantsMore({ ahead: 6, autoAhead: 0, repeat: 'off', ctx: SONG, autoplay: true })).toBe(false);
    expect(wantsMore({ ahead: 0, autoAhead: 0, repeat: 'off', ctx: SONG, autoplay: false })).toBe(false);
    expect(wantsMore({ ahead: 6, autoAhead: 0, repeat: 'off', ctx: SONG, autoplay: false, reserve: true })).toBe(false);
    expect(wantsMore({ ahead: 0, autoAhead: 0, repeat: 'off', ctx: STATION, autoplay: false })).toBe(true);
    expect(wantsMore({ ahead: 6, autoAhead: 0, repeat: 'off', ctx: SONG, autoplay: true, reserve: true })).toBe(true);
    // Still endless with Autoplay off: Repeat goes off ↔ one (R1).
    expect(endless(SONG)).toBe(true);
  });

  it("A3, D28: Autoplay off drops a list's suggestions, a song's radio its similar songs, and nothing of a station or Home's Shuffle", () => {
    expect(dropOnAutoplayOff(LIST)).toBe('auto');
    expect(dropOnAutoplayOff(null)).toBe('auto');
    expect(dropOnAutoplayOff(SONG)).toBe('list');
    expect(dropOnAutoplayOff(STATION)).toBeNull();
  });
});

describe('moreCanCome (an empty Up next says "Loading…" only then)', () => {
  const jukebox = { id: 'post1' } as Track;
  const global = { source: 'ytmusic' } as Track;
  const local = { source: 'local' } as Track;
  const ok = { seed: jukebox, repeat: 'off', ctx: LIST, autoplay: true, online: true, blocked: false, signedIn: true } as const;

  it("while Autoplay is on, or on a station or Home's Shuffle whatever the setting", () => {
    expect(moreCanCome(ok)).toBe(true);
    expect(moreCanCome({ ...ok, ctx: SONG })).toBe(true);
    expect(moreCanCome({ ...ok, seed: global })).toBe(true);
    expect(moreCanCome({ ...ok, autoplay: false })).toBe(false);
    // A station or Home's Shuffle still loading says "Loading…", not "Autoplay is off".
    expect(moreCanCome({ ...ok, autoplay: false, ctx: STATION })).toBe(true);
  });

  it('never when nothing can come: no track, Repeat on, a local list, offline, or a Global seed while YouTube is limiting (Y1)', () => {
    expect(moreCanCome({ ...ok, seed: null })).toBe(false);
    expect(moreCanCome({ ...ok, repeat: 'one' })).toBe(false);
    expect(moreCanCome({ ...ok, repeat: 'all' })).toBe(false);
    expect(moreCanCome({ ...ok, seed: local })).toBe(false);
    expect(moreCanCome({ ...ok, online: false })).toBe(false);
    expect(moreCanCome({ ...ok, seed: global, blocked: true })).toBe(false);
    // The Jukebox's picks come from the catalog on the phone: a limit doesn't stop them.
    expect(moreCanCome({ ...ok, blocked: true })).toBe(true);
  });

  it("signed out, only after a Global song or on a station: the Jukebox's picks need the login", () => {
    const out = { ...ok, signedIn: false };
    const signal = { source: 'signal' } as Track;
    expect(moreCanCome(out)).toBe(false);
    expect(moreCanCome({ ...out, ctx: SONG })).toBe(false);
    expect(moreCanCome({ ...out, ctx: STATION })).toBe(false); // Home's Shuffle
    expect(moreCanCome({ ...out, seed: global })).toBe(true);
    expect(moreCanCome({ ...out, seed: signal, ctx: STATION, autoplay: false })).toBe(true);
    expect(moreCanCome({ ...out, seed: signal })).toBe(false); // a station's song in Liked
  });
});

describe('nextRepeat', () => {
  it('R1: a list goes off → all → one → off; an endless queue off ↔ one, never all (ModeButtons.nextRepeat)', () => {
    expect(nextRepeat('off', false)).toBe('all');
    expect(nextRepeat('all', false)).toBe('one');
    expect(nextRepeat('one', false)).toBe('off');
    expect(nextRepeat('off', true)).toBe('one');
    expect(nextRepeat('one', true)).toBe('off');
  });
});

describe('queueViewOf (Up next shows the whole queue, the playing track marked in its row)', () => {
  const t = (id: string) => ({ id }) as Track;
  const state = (ids: string, kinds: string, index: number, filling = false) =>
    ({ queue: [...ids].map(t), queueKinds: [...kinds], index, filling }) as unknown as PlayerState;
  const runs = (v: QueueView) => v.runs.map((r) => [r.heading, r.rows.map((x) => `${x.track.id}${x.playing ? '*' : ''}`).join(' ')]);

  it('a list playing in its middle: one run with every row, the playing one marked at its place', () => {
    const v = queueViewOf(state('abcde', 'lllll', 2), false);
    expect(runs(v)).toEqual([['list', 'a b c* d e']]);
    expect(v.runs[0].rows.map((r) => r.index)).toEqual([0, 1, 2, 3, 4]);
    expect(v.runs[0].rows[2]).toEqual({ track: v.runs[0].rows[2].track, index: 2, kind: 'l', playing: true });
  });

  it("as Spotify's: the tracks you queued on top, then the list whole and unsplit, the playing row in it; Autoplay at the end", () => {
    expect(runs(queueViewOf(state('abqrcxy', 'llqqlaa', 1), false))).toEqual([
      ['queued', 'q r'],
      ['list', 'a b* c'],
      ['autoplay', 'x y'],
    ]);
  });

  it('a queued track playing (o) stays under Queued by you, first, marked; the list around it stays one run', () => {
    expect(runs(queueViewOf(state('aobc', 'loll', 1), false))).toEqual([
      ['queued', 'o*'],
      ['list', 'a b c'],
    ]);
    expect(runs(queueViewOf(state('aoqrbc', 'loqqll', 1), false))).toEqual([
      ['queued', 'o* q r'],
      ['list', 'a b c'],
    ]);
    expect(runs(queueViewOf(state('abxoy', 'llaoa', 3), false))).toEqual([
      ['queued', 'o*'],
      ['list', 'a b'],
      ['autoplay', 'x y'],
    ]);
  });

  it('says "Loading…" only while more is actually loading, nothing is after the playing row, and more can come', () => {
    expect(queueViewOf(state('ab', 'll', 1, true), true).loading).toBe(true);
    expect(queueViewOf(state('ab', 'll', 1, false), true).loading).toBe(false);
    expect(queueViewOf(state('ab', 'll', 0, true), true).loading).toBe(false);
    expect(queueViewOf(state('ab', 'll', 1, true), false).loading).toBe(false);
  });
});

describe('wrapsToOf (Repeat all\'s "Then from the top")', () => {
  const t = (id: string) => ({ id }) as Track;
  const state = (ids: string, kinds: string, repeat: 'off' | 'all') => ({ queue: [...ids].map(t), queueKinds: [...kinds], repeat }) as unknown as PlayerState;

  it('names the top of the queue under Repeat all only', () => {
    expect(wrapsToOf(state('abc', 'lll', 'all'))?.id).toBe('a');
    expect(wrapsToOf(state('abc', 'lll', 'off'))).toBeNull();
  });

  it('past a queued track playing at the top: it leaves the queue once the next one plays, so the wrap never reaches it', () => {
    expect(wrapsToOf(state('qbc', 'oll', 'all'))?.id).toBe('b');
  });
});
