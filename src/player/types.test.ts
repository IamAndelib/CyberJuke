import { describe, expect, it } from 'vitest';
import type { Track } from '../data/model';
import { nextRepeat, nsfwAutoplayIds, rowsOf, wantsMore, type UpNextItem } from './types';

const t = (id: string, nsfw: boolean) => ({ id, nsfw }) as Track;

describe('wantsMore', () => {
  it('an endless queue loads at 5 or fewer ahead (A2); a list with Autoplay on keeps 10 suggestions ahead from its start (A1); repeat stops both (R2, R3)', () => {
    expect(wantsMore({ ahead: 5, autoAhead: 0, repeat: 'off', endless: true, autoplay: false })).toBe(true);
    expect(wantsMore({ ahead: 6, autoAhead: 0, repeat: 'off', endless: true, autoplay: true })).toBe(false);
    expect(wantsMore({ ahead: 40, autoAhead: 0, repeat: 'off', endless: false, autoplay: true })).toBe(true);
    expect(wantsMore({ ahead: 40, autoAhead: 10, repeat: 'off', endless: false, autoplay: true })).toBe(false);
    expect(wantsMore({ ahead: 0, autoAhead: 0, repeat: 'one', endless: true, autoplay: true })).toBe(false);
    expect(wantsMore({ ahead: 0, autoAhead: 0, repeat: 'off', endless: false, autoplay: false })).toBe(false);
  });
});

describe('rowsOf', () => {
  /** Up next from kinds: l a list song, a an autoplay song, after the playing song at index 1; `more` songs after them not shown. */
  const up = (kinds: string): UpNextItem[] => [...kinds].map((k, i) => ({ track: t(`${k}${i}`, false), index: 2 + i, ...(k === 'a' && { auto: true }) }));
  const st = (kinds: string, more = 0) => ({ previous: [], upNext: up(kinds), index: 1, context: null, queue: Array.from({ length: 2 + kinds.length + more }, (_, i) => t(`q${i}`, false)) });

  it('rowsOf puts the Autoplay row right after the last list song (D8)', () => {
    const rows = rowsOf({ ...st('llaa'), previous: [{ track: t('p', false), index: 0 }] });
    expect(rows.history).toEqual([{ track: t('p', false), index: 0 }]);
    expect(rows.upcoming.map((u) => [u.track.id, u.index, u.auto])).toEqual([['l0', 2, false], ['l1', 3, false], ['a2', 4, true], ['a3', 5, true]]);
    expect(rows.autoplayAt).toBe(2);
    expect(rows.more).toBe(0);
    // An autoplay song before a list song (Previous from a tapped suggestion, or ↑) shows in the list: no list song under the row.
    expect(rowsOf(st('lal')).autoplayAt).toBe(3);
    expect(rowsOf(st('alla')).autoplayAt).toBe(3);
    // No list song ahead: at the top; no suggestion: at the end.
    expect(rowsOf(st('aa')).autoplayAt).toBe(0);
    expect(rowsOf(st('ll')).autoplayAt).toBe(2);
    expect(rowsOf(st('')).autoplayAt).toBe(0);
  });

  it('a full window of list songs with more after it: no Autoplay row yet, and how many more (D9)', () => {
    const full = rowsOf(st('l'.repeat(50), 27));
    expect(full.autoplayAt).toBeNull();
    expect(full.more).toBe(27);
    // The list's end in the window: the Autoplay row, and no count (the songs after it are suggestions).
    const end = rowsOf(st('l'.repeat(45) + 'aaaaa', 20));
    expect(end.autoplayAt).toBe(45);
    expect(end.more).toBe(0);
  });

  it("an endless queue keeps loading: no count and no Autoplay row past its 50 rows (D12)", () => {
    const radio = rowsOf({ ...st('l'.repeat(50), 27), context: { label: 'Home · Latest', mode: 'radio' } });
    expect(radio.more).toBe(0);
    expect(radio.autoplayAt).toBeNull();
  });

  it('nothing current yet (index -1) in a queue: no count, with no rows to end', () => {
    const none = rowsOf({ previous: [], upNext: [], index: -1, queue: [t('a', false), t('b', false)], context: null });
    expect(none.more).toBe(0);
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

describe('nsfwAutoplayIds', () => {
  it('lists only NSFW autoplay picks, once each; what you added or chose stays', () => {
    const upNext: UpNextItem[] = [
      { track: t('a', true), index: 1 },
      { track: t('b', true), index: 2 },
      { track: t('c', true), index: 3, auto: true },
      { track: t('d', false), index: 4, auto: true },
      { track: t('c', true), index: 5, auto: true },
    ];
    expect(nsfwAutoplayIds(upNext)).toEqual(['c']);
    expect(nsfwAutoplayIds([])).toEqual([]);
  });

  it('on an endless queue, every NSFW song still to come goes: the app lined them all up (S2)', () => {
    const upNext: UpNextItem[] = [
      { track: t('a', true), index: 1 },
      { track: t('b', false), index: 2 },
      { track: t('a', true), index: 3 },
      { track: t('c', true), index: 4, auto: true },
    ];
    expect(nsfwAutoplayIds(upNext, true)).toEqual(['a', 'c']);
  });
});
