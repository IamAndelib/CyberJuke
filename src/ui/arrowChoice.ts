/** Where an arrow, Home or End key from choice `i` of `n` lands, or null for any other key. */
export function arrowIndex(key: string, i: number, n: number): number | null {
  if (key === 'ArrowRight' || key === 'ArrowDown') return (i + 1) % n;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (i - 1 + n) % n;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  return null;
}

/**
 * Keys for a row of choices (role radio or tab): the arrows (and Home, End) choose the next
 * one and move focus to it, so the group is one stop for Tab. Each choice carries
 * `data-value` and `tabIndex` 0 when chosen, else -1.
 */
export function arrowChoice<T extends string | number>(options: readonly T[], value: T, choose: (v: T) => void) {
  return (e: KeyboardEvent): void => {
    const j = arrowIndex(e.key, options.indexOf(value), options.length);
    if (j === null) return;
    e.preventDefault();
    choose(options[j]);
    (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-value="${String(options[j])}"]`)?.focus();
  };
}
