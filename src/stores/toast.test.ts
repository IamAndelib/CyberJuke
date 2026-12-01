/// <reference types="node" />
import { signal } from '@preact/signals';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { dismissToast, dropToastActions, holdToast, releaseToast, runToastAction, toast, toasts } from './toast';

describe('toast actions', () => {
  it('an Undo goes (the text stays) once it is stale', async () => {
    const ctx = signal('a');
    let ran = 0;
    const id = toast('Removed from queue', 4000, { label: 'Undo', run: () => ran++, stale: () => ctx.value !== 'a' });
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
    toast('Added to Liked songs', 1800);
    toast('Removed from Liked', undefined, { label: 'Undo', run: () => {} });
    expect(toasts.value.map((t) => t.text)).toEqual(['Removed from Liked']);
    const last = toast('Shoegaze added to Favourites', 1800);
    expect(toasts.value.map((t) => t.id)).toEqual([last]);
  });
});

describe('a held toast', () => {
  it("doesn't time out while held; let go, the rest of its time runs (1.5 s at least)", () => {
    vi.useFakeTimers();
    try {
      for (const t of toasts.peek()) dismissToast(t.id);
      const id = toast('Removed from Liked', 4000, { label: 'Undo', run: () => {} });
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
    toast('Removed Music', 4000, action());
    vi.advanceTimersByTime(4000);
    expect(done).toBe(1);
    toast('Removed Music', 4000, action());
    toast('Something else');
    expect(done).toBe(2);
    toast('Removed Music', 4000, { ...action(), membersOnly: true });
    dropToastActions((a) => a.membersOnly === true);
    vi.advanceTimersByTime(4000);
    expect(done).toBe(3);
    runToastAction(toast('Removed Music', 4000, action()));
    vi.advanceTimersByTime(4000);
    expect(done).toBe(3);
    vi.useRealTimers();
  });
});

describe('how long a toast stays', () => {
  it('one with a button stays 6 s, long enough to scroll and check before Undo; a plain one 3.2 s', () => {
    vi.useFakeTimers();
    try {
      toast('Removed from Liked', undefined, { label: 'Undo', run: () => {} });
      vi.advanceTimersByTime(5900);
      expect(toasts.peek()).toHaveLength(1);
      vi.advanceTimersByTime(200);
      expect(toasts.peek()).toHaveLength(0);
      toast('Added to Liked');
      vi.advanceTimersByTime(3100);
      expect(toasts.peek()).toHaveLength(1);
      vi.advanceTimersByTime(200);
      expect(toasts.peek()).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

/** The second argument of each `toast(` call in `src` (the length), as written. */
function lengthsGiven(src: string): string[] {
  const out: string[] = [];
  for (let at = src.indexOf('toast('); at >= 0; at = src.indexOf('toast(', at + 1)) {
    if (/[\w.]/.test(src[at - 1] ?? '') && src[at - 1] !== ' ') continue;
    // The call's top-level arguments: commas outside brackets and quotes.
    const args: string[] = [];
    let depth = 0;
    let quote = '';
    let arg = '';
    for (let i = at + 'toast('.length; i < src.length; i++) {
      const c = src[i];
      if (quote) {
        if (c === quote && src[i - 1] !== '\\') quote = '';
      } else if (c === '"' || c === "'" || c === '`') quote = c;
      else if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) {
        if (depth-- === 0) break;
      } else if (c === ',' && depth === 0) {
        args.push(arg);
        arg = '';
        continue;
      }
      arg += c;
    }
    args.push(arg);
    if (args.length > 1) out.push(args[1].trim());
  }
  return out;
}

describe('toast lengths', () => {
  it('every toast takes the default or a named length, never a number of its own', () => {
    const root = new URL('../', import.meta.url);
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !/\.test\.ts$/.test(f));
    const adHoc = files.flatMap((f) => lengthsGiven(readFileSync(new URL(f, root), 'utf8')).filter((a) => /\d/.test(a)).map((a) => `${f}: ${a}`));
    expect(adHoc).toEqual([]);
  });
});
