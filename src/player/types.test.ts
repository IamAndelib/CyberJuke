import { describe, expect, it } from 'vitest';
import type { Track } from '../data/model';
import { EMPTY_STATE, nextRepeat, nsfwAutoplayIds, placeOf, wantsMore, type PlayerState, type UpNextItem } from './types';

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
});

describe('placeOf', () => {
  const tracks = (n: number, p: string) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}`, nsfw: false }) as Track);
  const at = (list: Track[], auto: Track[], index: number): PlayerState => {
    const queue = [...list, ...auto];
    const upNext = queue.slice(index + 1, index + 51).map((track, i) => ({ track, index: index + 1 + i, ...(i + index + 1 >= list.length && { auto: true }) }));
    return { ...EMPTY_STATE, queue, index, upNext };
  };

  it('counts the list you started, not autoplay, however many autoplay songs are past Up next\'s 50', () => {
    expect(placeOf(at(tracks(12, 'l'), tracks(60, 'a'), 3))).toBe('4 of 12');
    expect(placeOf(at(tracks(12, 'l'), [], 3))).toBe('4 of 12');
    expect(placeOf(at(tracks(80, 'l'), [], 0))).toBe('1 of 80');
    expect(placeOf(at(tracks(1, 'l'), tracks(30, 'a'), 0))).toBe('Single track');
  });
});
