/** The first of each key, in order. */
export function uniqueBy<T>(xs: Iterable<T>, key: (x: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const x of xs) {
    const k = key(x);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(x);
  }
  return out;
}

/** `ids` as a set: `old` itself while it holds exactly these ids, so a computed returning it changes only when they do. */
export function keepSet(old: ReadonlySet<string>, ids: readonly string[]): ReadonlySet<string> {
  const next = new Set(ids);
  return next.size === old.size && ids.every((id) => old.has(id)) ? old : next;
}
