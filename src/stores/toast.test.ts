import { signal } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import { dismissToast, dropToastActions, holdToast, releaseToast, runToastAction, toast, toasts } from './toast';

describe('toast actions', () => {
  it('an Undo goes (the text stays) once it is stale', async () => {
    const ctx = signal('a');
    let ran = 0;
    const id = toast('Removed from queue', undefined, { label: 'Undo', run: () => ran++, stale: () => ctx.value !== 'a' });
    expect(toasts.value.find((t) => t.id === id)?.action).toBeDefined();
    ctx.value = 'b';
    await Promise.resolve();
    const t = toasts.value.find((x) => x.id === id);
    expect(t?.text).toBe('Removed from queue');
    expect(t?.action).toBeUndefined();
    runToastAction(id);
    expect(ran).toBe(0);
  });

  it('signing out drops the Undo of members-only items', () => {
    const a = toast('Removed from Liked', undefined, { label: 'Undo', run: () => {}, membersOnly: true });
    const b = toast('Removed from Liked', undefined, { label: 'Undo', run: () => {} });
    dropToastActions((x) => x.membersOnly === true);
    expect(toasts.value.find((t) => t.id === a)?.action).toBeUndefined();
    expect(toasts.value.find((t) => t.id === b)?.action).toBeDefined();
  });
});

describe('one toast at a time', () => {
  it('a new toast replaces the one showing, whatever it was about (and its Undo)', () => {
    for (const t of toasts.peek()) dismissToast(t.id);
    toast('Added to Liked songs');
    toast('Removed from Liked', undefined, { label: 'Undo', run: () => {} });
    expect(toasts.value.map((t) => t.text)).toEqual(['Removed from Liked']);
    const last = toast('Shoegaze added to Favourites');
    expect(toasts.value.map((t) => t.id)).toEqual([last]);
  });
});

describe('a held toast', () => {
  it("doesn't time out while held; let go, the rest of its time runs (1.5 s at least)", () => {
    vi.useFakeTimers();
    try {
      for (const t of toasts.peek()) dismissToast(t.id);
      const id = toast('Removed from Liked', undefined, { label: 'Undo', run: () => {} });
      // 1 s of its 4 s left.
      vi.advanceTimersByTime(3000);
      holdToast(id);
      vi.advanceTimersByTime(10_000);
      expect(toasts.value.some((t) => t.id === id)).toBe(true);
      releaseToast(id);
      vi.advanceTimersByTime(1400);
      expect(toasts.value.some((t) => t.id === id)).toBe(true);
      vi.advanceTimersByTime(200);
      expect(toasts.value.some((t) => t.id === id)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('what an Undo holds back', () => {
  it('runs once when the toast goes untapped (timed out, replaced, or its button dropped), never after Undo', () => {
    vi.useFakeTimers();
    let done = 0;
    const action = () => ({ label: 'Undo', run: () => {}, done: () => done++ });
    toast('Removed Music', undefined, action());
    vi.advanceTimersByTime(4000);
    expect(done).toBe(1);
    toast('Removed Music', undefined, action());
    toast('Something else');
    expect(done).toBe(2);
    toast('Removed Music', undefined, { ...action(), membersOnly: true });
    dropToastActions((a) => a.membersOnly === true);
    vi.advanceTimersByTime(4000);
    expect(done).toBe(3);
    runToastAction(toast('Removed Music', undefined, action()));
    vi.advanceTimersByTime(4000);
    expect(done).toBe(3);
    vi.useRealTimers();
  });
});

describe('how long a toast stays', () => {
  it('stays 3 s, 4 s with an Undo, and a wait (dismissed when done) 30 s at most', () => {
    vi.useFakeTimers();
    try {
      const shows = [
        ['plain', () => toast('Signed out of Cyberspace'), 3000],
        ['undo', () => toast('Removed from Liked', undefined, { label: 'Undo', run: () => {} }), 4000],
        ['wait', () => toast('Loading tracks…', 'wait'), 30_000],
      ] as const;
      for (const [name, show, ms] of shows) {
        show();
        vi.advanceTimersByTime(ms - 100);
        expect(toasts.peek(), name).toHaveLength(1);
        vi.advanceTimersByTime(200);
        expect(toasts.peek(), name).toHaveLength(0);
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

