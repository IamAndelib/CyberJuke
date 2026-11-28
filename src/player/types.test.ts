import { describe, expect, it } from 'vitest';
import type { Track } from '../data/model';
import { nextRepeat, nsfwAutoplayIds, wantsMore, type UpNextItem } from './types';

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
