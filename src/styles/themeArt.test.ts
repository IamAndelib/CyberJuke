/// <reference types="node" />
/**
 * The launcher icon and splash art per theme (media/brand/make_icon.py --vectors) match the theme's
 * colours in themes.css: the jukebox's three layers are its ink, dim and accent, on its background.
 * Every file draws the same pixels as Dark's splash. Dark keeps today's icon colours exactly.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';

const css = readFileSync(new URL('./themes.css', import.meta.url), 'utf8');
const RES = new URL('../../android/app/src/main/res/', import.meta.url);
const res = (path: string) => readFileSync(new URL(path, RES), 'utf8');

/** Today's icon colours: Dark's art keeps them (its accent is a hair off the CSS one). */
const DARK = ['#FFEFE5C0', '#FFA89984', '#FFE8A040'];

/** `name -> { token: value }` per `[data-theme='name']` block. */
function themes(): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const names = [...m[1].matchAll(/\[data-theme='([\w-]+)'\]/g)].map((n) => n[1]);
    const vars: Record<string, string> = {};
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[d[1]] = d[2].trim();
    for (const n of names) out.set(n, vars);
  }
  return out;
}

/** `#abc` or `#aabbcc` as Android's opaque `#FFAABBCC`. */
function argb(hex: string): string {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return '#FF' + h.toUpperCase();
}

/** Each `<path>`'s fill and path data, in order. */
function layers(xml: string): { fill: string; data: string }[] {
  return [...xml.matchAll(/android:fillColor="([^"]+)"\s+android:pathData="([^"]+)"/g)].map((m) => ({ fill: m[1], data: m[2] }));
}

/** The set of art pixels `"x,y"` a path data of `Mx,yhNv1h-Nz` runs covers. */
function pixels(data: string): Set<string> {
  const out = new Set<string>();
  for (const m of data.matchAll(/M(\d+),(\d+)h(\d+)v1h-\3z/g)) {
    for (let i = 0; i < Number(m[3]); i++) out.add(`${Number(m[1]) + i},${m[2]}`);
  }
  return out;
}

const all = themes();
const splash = layers(res('drawable/ic_splash.xml'));
const others = [...all.keys()].filter((t) => t !== 'dark');

describe('theme art', () => {
  it("Dark's splash keeps today's colours", () => {
    expect(splash.map((l) => l.fill)).toEqual(DARK);
  });

  it.each(others)('%s has a splash and an icon in its ink, dim and accent', (t) => {
    const v = all.get(t)!;
    const want = [v['--color-fg'], v['--color-fg-dim'], v['--color-accent']].map(argb);
    for (const file of [`drawable/ic_splash_${t}.xml`, `drawable/ic_launcher_foreground_${t}.xml`]) {
      expect(existsSync(new URL(file, RES)), file).toBe(true);
      const got = layers(res(file));
      expect(got.map((l) => l.fill), file).toEqual(want);
      expect(got.map((l) => l.data), file).toEqual(splash.map((l) => l.data));
    }
  });

  it.each(others)('%s has its background colour', (t) => {
    const m = res('values/theme_icons.xml').match(new RegExp(`<color name="theme_bg_${t}">(#[0-9A-F]{6})</color>`));
    expect(m && '#FF' + m[1].slice(1)).toBe(argb(all.get(t)!['--color-bg']));
  });

  it('the monochrome icon is every pixel of the art, in one colour', () => {
    const mono = layers(res('drawable/ic_launcher_monochrome.xml'));
    expect(mono).toHaveLength(1);
    const want = new Set(splash.flatMap((l) => [...pixels(l.data)]));
    expect(pixels(mono[0].data)).toEqual(want);
    expect(want.size).toBeGreaterThan(100);
  });

  it('the launcher icons carry the monochrome layer', () => {
    for (const f of ['mipmap-anydpi-v26/ic_launcher.xml', 'mipmap-anydpi-v26/ic_launcher_round.xml']) {
      expect(res(f), f).toContain('<monochrome android:drawable="@drawable/ic_launcher_monochrome"/>');
    }
  });
});
