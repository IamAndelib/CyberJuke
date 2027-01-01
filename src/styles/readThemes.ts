/// <reference types="node" />
/** For the tests: themes.css read as colours per theme. */
import { readFileSync } from 'node:fs';

// Read from disk: Vitest turns CSS imports (even ?raw) into empty strings.
const css = readFileSync(new URL('./themes.css', import.meta.url), 'utf8');

/**
 * `name -> { token: value }` per `[data-theme='name']` block (`:root` counts as dark), over what `[data-theme]` gives all of them;
 * a theme's soft colours are `<name>soft`, over the theme's own. A token that is another one (`var(--x)`) has its value.
 */
export function readThemes(): Map<string, Record<string, string>> {
  const out = new Map<string, Record<string, string>>();
  let shared: Record<string, string> = {};
  let sharedSoft: Record<string, string> = {};
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const names = [...m[1].matchAll(/\[data-theme='([\w-]+)'\]/g)].map((n) => n[1]);
    const soft = m[1].includes('[data-soft]');
    const vars: Record<string, string> = {};
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[d[1]] = d[2].trim();
    if (names.length) for (const n of names) out.set(soft ? n + 'soft' : n, soft ? { ...out.get(n), ...sharedSoft, ...vars } : { ...shared, ...vars });
    else if (soft) sharedSoft = vars;
    else if (m[1].includes('[data-theme]')) shared = vars;
  }
  for (const vars of out.values()) for (const k in vars) vars[k] = vars[k].replace(/^var\((--[\w-]+)\)$/, (v, x: string) => vars[x] ?? v);
  return out;
}

export const isSoft = (theme: string) => theme.endsWith('soft');
