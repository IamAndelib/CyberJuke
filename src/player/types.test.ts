import { describe, expect, it } from 'vitest';
import type { Track } from '../data/model';
import { nextRepeat, sectionsOf, wantsMore } from './types';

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

describe('sectionsOf', () => {
  it('QB6: the songs queued by you are a run of their own, under "Queued by you", before the list and Autoplay', () => {
    const t = (id: string) => ({ id }) as Track;
    const sec = sectionsOf([
      { track: t('q1'), index: 1, queued: true },
      { track: t('q2'), index: 2, queued: true },
      { track: t('l1'), index: 3 },
      { track: t('a1'), index: 4, auto: true },
    ]);
    expect(sec.runs.map((r) => [r.kind, r.items.map((u) => u.track.id)])).toEqual([
      ['queued', ['q1', 'q2']],
      ['list', ['l1']],
      ['autoplay', ['a1']],
    ]);
    expect(sec.queued.map((u) => u.index)).toEqual([1, 2]);
    expect(sec.list.map((u) => u.index)).toEqual([3]);
  });
});
