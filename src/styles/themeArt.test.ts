/// <reference types="node" />
/**
 * The launcher icon and splash art per theme (media/brand/make_icon.py --vectors) match the theme's
 * colours in themes.css: the jukebox's three layers are its ink, dim and accent, on its background. Soft colours
 * (`<theme>soft`) have their own, the jukebox in the theme's colour.
 * Every file draws the same pixels as Dark's splash. Dark keeps today's icon colours exactly.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isSoft, readThemes } from './readThemes';

const RES = new URL('../../android/app/src/main/res/', import.meta.url);
const res = (path: string) => readFileSync(new URL(path, RES), 'utf8');

/** Today's icon colours: Dark's art keeps them (its accent is a hair off the CSS one). */
const DARK = ['#FFEFE5C0', '#FFA89984', '#FFE8A040'];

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

const all = readThemes();
const splash = layers(res('drawable/ic_splash.xml'));
const others = [...all.keys()].filter((t) => t !== 'dark');

describe('theme art', () => {
  it("Dark's splash keeps today's colours", () => {
    expect(splash.map((l) => l.fill)).toEqual(DARK);
  });

  it('every theme has its soft colours, after all the plain ones', () => {
    const ids = [...all.keys()];
    expect(ids.slice(ids.length / 2)).toEqual(ids.slice(0, ids.length / 2).map((t) => `${t}soft`));
  });

  it.each(others)('%s has a splash and an icon in its ink, dim and accent (soft: accent, dim and ink)', (t) => {
    const v = all.get(t)!;
    const want = [v['--color-fg'], v['--color-fg-dim'], v['--color-accent']].map(argb);
    if (isSoft(t)) want.reverse();
    for (const file of [`drawable/ic_splash_${t}.xml`, `drawable/ic_launcher_foreground_${t}.xml`]) {
      expect(existsSync(new URL(file, RES)), file).toBe(true);
      const got = layers(res(file));
      expect(
        got.map((l) => l.fill),
        file,
      ).toEqual(want);
      expect(
        got.map((l) => l.data),
        file,
      ).toEqual(splash.map((l) => l.data));
    }
  });

  it.each(others)('%s has its background colour', (t) => {
    const m = res('values/theme_icons.xml').match(new RegExp(`<color name="theme_bg_${t}">(#[0-9A-F]{6})</color>`));
    expect(m && '#FF' + m[1].slice(1)).toBe(argb(all.get(t)!['--color-bg']));
  });
});

/** values/theme_styles.xml (generated): `name -> items` of a string-array or array, and the styles. */
const styles = () => res('values/theme_styles.xml');
function arrayItems(xml: string, name: string): string[] {
  const m = xml.match(new RegExp(`<(?:string-)?array name="${name}"[^>]*>([\\s\\S]*?)</(?:string-)?array>`));
  return m ? [...m[1].matchAll(/<item>([^<]*)<\/item>/g)].map((i) => i[1]) : [];
}
function style(xml: string, name: string): Record<string, string> | undefined {
  const m = xml.match(new RegExp(`<style name="${name.replace(/\./g, '\\.')}"[^>]*?(?:/>|>([\\s\\S]*?)</style>)`));
  if (!m) return undefined;
  return Object.fromEntries([...(m[1] ?? '').matchAll(/<item name="([^"]+)">([^<]*)<\/item>/g)].map((i) => [i[1], i[2]]));
}

describe('theme styles', () => {
  const ids = [...all.keys()];

  it('lists the themes in themes.css order, Dark first', () => {
    expect(arrayItems(styles(), 'theme_ids')).toEqual(ids);
    expect(ids[0]).toBe('dark');
  });

  it('has a splash style per theme, in the same order', () => {
    expect(arrayItems(styles(), 'theme_splash_styles')).toEqual(ids.map((t) => `@style/AppTheme.Splash.${t}`));
  });

  it("Dark's splash is its jukebox, on the launch splash's black", () => {
    expect(style(styles(), 'AppTheme.Splash.dark')).toEqual({ windowSplashScreenAnimatedIcon: '@drawable/ic_splash' });
  });

  it("the launch splash itself is no theme's: a grey jukebox (Android shows it, not the theme's, when it had closed the app)", () => {
    const launch = style(res('values/styles.xml'), 'AppTheme.NoActionBarLaunch')!;
    expect(launch.windowSplashScreenAnimatedIcon).toBe('@drawable/ic_splash_launch');
    const icon = (file: string) => res(file).match(/<item name="ic_splash_launch" type="drawable">([^<]*)</)?.[1];
    // Before Android 12 there is only this one: it stays Dark's.
    expect(icon('values/styles.xml')).toBe('@drawable/ic_splash');
    expect(icon('values-v31/splash.xml')).toBe('@drawable/ic_splash_grey');
    const grey = layers(res('drawable/ic_splash_grey.xml'));
    expect(grey.map((l) => l.data)).toEqual(splash.map((l) => l.data));
    // Dark greys, a jukebox switched off: light ones looked like Brutalist's.
    expect(grey.map((l) => l.fill)).toEqual(['#FF6E6E6E', '#FF3E3E3E', '#FF525252']);
  });

  it.each(others)("%s's splash is its background and its jukebox", (t) => {
    expect(style(styles(), `AppTheme.Splash.${t}`)).toEqual({
      windowSplashScreenBackground: `@color/theme_bg_${t}`,
      windowSplashScreenAnimatedIcon: `@drawable/ic_splash_${t}`,
    });
  });
});

describe('widget themes', () => {
  const ids = [...all.keys()];
  const kinds = ['widget_juke', 'widget_juke_row_empty', 'widget_juke_strip', 'widget_juke_song', 'widget_juke_square'];
  const hex = (c: string) => argb(c).replace('#FF', '#');

  it.each(ids)("%s's widget colours are its theme's", (t) => {
    const v = all.get(t)!;
    expect(style(styles(), `WidgetTheme.${t}`)).toEqual({
      widgetBg: hex(v['--color-bg']),
      widgetFg: hex(v['--color-fg']),
      widgetDim: hex(v['--color-fg-dim']),
      widgetBorder: hex(v[isSoft(t) ? '--color-frame' : '--color-border']),
      widgetAccent: hex(v['--color-accent']),
      widgetFrame: hex(v['--color-frame']),
      widgetFill: hex(v['--color-fill']),
      widgetOnFill: hex(v['--color-on-fill']),
      widgetPress: hex(v[isSoft(t) ? '--color-fg' : '--color-accent']),
      widgetArtTint: hex(v['--art-tint']),
      widgetArtBlend: v['--art-blend'],
    });
  });

  it("Dark's widget keeps today's colours", () => {
    expect(style(styles(), 'WidgetTheme.dark')).toEqual({
      widgetBg: '#000000',
      widgetFg: '#EFE5C0',
      widgetDim: '#A89984',
      widgetBorder: '#3A3A3A',
      widgetAccent: '#E0A044',
      widgetFrame: '#EFE5C0',
      widgetFill: '#EFE5C0',
      widgetOnFill: '#000000',
      widgetPress: '#E0A044',
      widgetArtTint: '#EFE5C0',
      widgetArtBlend: 'multiply',
    });
  });

  it.each(kinds)('%s has a layout per theme, in the theme order', (kind) => {
    expect(arrayItems(styles(), `widget_layouts_${kind}`)).toEqual(ids.map((t) => `@layout/${kind}_${t}`));
    for (const t of ids) {
      const xml = res(`layout/${kind}_${t}.xml`);
      expect(xml, `${kind}_${t}`).toContain(`android:theme="@style/WidgetTheme.${t}"`);
      expect(xml, `${kind}_${t}`).toContain(`<include layout="@layout/${kind}" />`);
    }
  });

  it("every widget layout, drawable and colour takes the theme's colours", () => {
    const files = [
      ...kinds.map((k) => `layout/${k}.xml`),
      ...['widget_frame', 'widget_art_frame', 'widget_bar_progress', 'widget_button', 'widget_button_on'].map((d) => `drawable/${d}.xml`),
      'drawable-v31/widget_frame.xml',
      'color/widget_button_text.xml',
    ];
    for (const f of files) expect(res(f), f).not.toMatch(/@color\/widget_(bg|fg|dim|border|accent|art_tint)\b|#[0-9A-Fa-f]{6}\b/);
  });

  it("covers take the theme's art tint, blended as the app blends it", () => {
    for (const k of ['widget_juke_strip', 'widget_juke_song', 'widget_juke_square']) {
      const art = res(`layout/${k}.xml`).match(/<ImageView[^>]*android:id="@\+id\/widget_art"[^>]*>/)?.[0] ?? '';
      expect(art, k).toContain('android:tint="?attr/widgetArtTint"');
      expect(art, k).toContain('android:tintMode="?attr/widgetArtBlend"');
    }
    expect([...new Set([...all.values()].map((v) => v['--art-blend']))].sort()).toEqual(['multiply', 'screen']);
  });

  it('the picker and a new widget show the Dark layout', () => {
    const info = res('xml/widget_juke_info.xml');
    expect(info).toContain('android:initialLayout="@layout/widget_juke_dark"');
    expect(info).toContain('android:previewLayout="@layout/widget_juke_dark"');
  });
});

describe('resource files', () => {
  it('have no "--" inside a comment (XML forbids it; the build fails)', () => {
    const bad: string[] = [];
    const walk = (dir: URL): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const url = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
        if (e.isDirectory()) walk(url);
        else if (e.name.endsWith('.xml')) {
          for (const m of readFileSync(url, 'utf8').matchAll(/<!--([\s\S]*?)-->/g)) if (m[1].includes('--')) bad.push(url.pathname);
        }
      }
    };
    walk(RES);
    expect(bad).toEqual([]);
  });
});

describe('theme icons', () => {
  const ids = [...all.keys()];
  const manifest = readFileSync(new URL('../../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  /** Each `<activity-alias …>…</activity-alias>`'s attributes and whether it has the launcher filter. */
  const aliases = [...manifest.matchAll(/<activity-alias([^>]*)>([\s\S]*?)<\/activity-alias>/g)].map((m) => ({
    attr: Object.fromEntries([...m[1].matchAll(/android:(\w+)="([^"]*)"/g)].map((a) => [a[1], a[2]])),
    launcher: m[2].includes('android.intent.category.LAUNCHER'),
  }));
  const alias = (t: string) => (t === 'dark' ? '.MainActivity' : `.MainActivity_${t}`);

  it.each(others)('%s has an adaptive icon in its colours', (t) => {
    const f = `mipmap-anydpi-v26/ic_launcher_${t}.xml`;
    expect(existsSync(new URL(f, RES)), f).toBe(true);
    expect(res(f), f).toContain(`@color/theme_bg_${t}`);
    expect(res(f), f).toContain(`@drawable/ic_launcher_foreground_${t}`);
  });

  it("Dark's icon has its colours, and the jukebox at the size of every other theme's", () => {
    for (const f of ['ic_launcher', 'ic_launcher_round']) expect(res(`mipmap-anydpi-v26/${f}.xml`), f).toContain('@drawable/ic_launcher_foreground_dark');
    const icon = (t: string) => res(`drawable/ic_launcher_foreground_${t}.xml`);
    expect(layers(icon('dark')).map((l) => l.fill)).toEqual(DARK);
    // The drawing without its colours (the theme's name is in the comment above it).
    const shape = (t: string) =>
      icon(t)
        .split('<vector')[1]
        .replace(/#[0-9A-F]{8}/g, '');
    for (const t of others) expect(shape(t), t).toBe(shape('dark'));
  });

  it('every theme has a launcher alias to the app, and only Dark is on', () => {
    expect(aliases.map((a) => a.attr.name)).toEqual(ids.map(alias));
    for (const a of aliases) {
      expect(a.attr.targetActivity, a.attr.name).toBe('.AppActivity');
      expect(a.attr.exported, a.attr.name).toBe('true');
      expect(a.launcher, a.attr.name).toBe(true);
      expect(a.attr.enabled, a.attr.name).toBe(a.attr.name === '.MainActivity' ? 'true' : 'false');
    }
  });

  it("each alias shows its theme's icon; Dark keeps today's", () => {
    for (const t of ids) {
      const a = aliases.find((x) => x.attr.name === alias(t))!;
      const want = t === 'dark' ? ['@mipmap/ic_launcher', '@mipmap/ic_launcher_round'] : [`@mipmap/ic_launcher_${t}`, `@mipmap/ic_launcher_${t}`];
      expect([a.attr.icon, a.attr.roundIcon], t).toEqual(want);
    }
  });

  it("the icon switch names the aliases in the app's namespace (a release build's classes can't tell it)", () => {
    const gradle = readFileSync(new URL('../../android/app/build.gradle', import.meta.url), 'utf8');
    const ns = gradle.match(/namespace = "([^"]+)"/)![1];
    const kt = readFileSync(new URL('../../android/app/src/main/java/io/github/iamandelib/cyberjuke/IconSwitch.kt', import.meta.url), 'utf8');
    expect(kt).toContain(`private const val NAMESPACE = "${ns}"`);
    expect(kt).not.toContain('::class.java.`package`');
  });

  it('the app itself is no launcher entry: only the aliases are', () => {
    const app = manifest.match(/<activity\b[^>]*android:name="\.AppActivity"[^>]*?(\/>|>[\s\S]*?<\/activity>)/);
    expect(app).not.toBeNull();
    expect(app![1]).not.toContain('intent-filter');
  });
});
