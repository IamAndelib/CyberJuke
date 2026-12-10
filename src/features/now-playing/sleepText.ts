import type { PlayerState, SleepChoice } from '../../player/types';

/** What's left of the sleep timer at [now] (performance.now): whole minutes, rounded up so it never says 0 while it runs. */
export function sleepLeftText(sleep: PlayerState['sleep'], now: number): string | null {
  if (!sleep) return null;
  if (sleep.endsAt == null) return 'end of track';
  return `${Math.max(1, Math.ceil((sleep.endsAt - now) / 60_000))} min`;
}

/** A choice as the sheet and its toast name it. */
export const sleepChoiceText = (c: SleepChoice): string => (c === 'end' ? 'End of track' : c === 60 ? '1 hour' : `${c} min`);
