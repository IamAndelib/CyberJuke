import type { PlayerState, SleepChoice } from '../../player/types';

/** The wheel's choices (maintainer, 2026-12-10): 5, 10, 15, then quarter hours to an hour, 1 h 30, 2 hours, End of track. */
export const SLEEP_CHOICES: readonly SleepChoice[] = [5, 10, 15, 30, 45, 60, 90, 120, 'end'];

/** A choice as the wheel and its toast name it. */
export function sleepChoiceText(c: SleepChoice): string {
  if (c === 'end') return 'End of track';
  if (c === 60) return '1 hour';
  if (c === 90) return '1 h 30';
  if (c === 120) return '2 hours';
  return `${c} min`;
}

/**
 * The sleep timer's countdown at [now] (performance.now): mm:ss, h:mm:ss past an hour, rounded up so
 * 00:00 shows only at its end; for End of track, what's left of the song ([trackLeftMs], null unknown).
 */
export function sleepCountdown(sleep: PlayerState['sleep'], now: number, trackLeftMs: number | null): string | null {
  if (!sleep) return null;
  const ms = sleep.endsAt == null ? trackLeftMs : sleep.endsAt - now;
  if (ms == null) return '--:--';
  const s = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  // Minutes in two digits, as the widget's countdown (Android's Chronometer) writes them.
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${two(m)}:${two(s % 60)}`;
}
