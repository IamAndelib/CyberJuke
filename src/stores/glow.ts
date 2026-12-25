import { signal } from '@preact/signals';

/**
 * The rows that glow for a moment: a song just moved in the queue or a playlist, or put back by Undo there; the song
 * that starts, in Up next ("started"); the new posts a pull or the pill brought to Home ("home"). One glow at a time:
 * a new one takes it over at once. `scope` names the list ("queue", "playlist:<id>"). The queue can hold a song
 * twice: `section` is the heading it is under (a QueueRun's), `to` the place it went.
 */
export interface Glow {
  scope: string;
  ids: ReadonlySet<string>;
  section?: string;
  to?: number;
}

export const glow = signal<Glow | null>(null);

/** As long as the CSS fade (`row-glow`). */
const GLOW_MS = 1500;
let timer: ReturnType<typeof setTimeout> | undefined;

export function glowRow(scope: string, id: string | string[], section?: string, to?: number): void {
  clearTimeout(timer);
  glow.value = { scope, ids: new Set(typeof id === 'string' ? [id] : id), ...(section != null && { section }), ...(to != null && { to }) };
  timer = setTimeout(() => (glow.value = null), GLOW_MS);
}
