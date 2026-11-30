/**
 * The mini player swiped away (N1): paused, a sideways swipe hides it at once, with Undo; once the Undo is
 * gone (its time is up, another message comes) the session is cleared, so the notification and the
 * session the app would reopen on go too. Playing again meanwhile (headphones, the notification) or
 * another song brings the player back.
 */
import { computed, effect, signal } from '@preact/signals';
import { currentId, hasCurrent, playWanted, player } from '../player';
import { toast } from '../stores/toast';

/** The track whose player was swiped away, until Undo, a play, another song or the clear. */
const closed = signal<string | null>(null);

effect(() => {
  const id = closed.value;
  if (id && (playWanted.value || currentId.value !== id)) closed.value = null;
});

/** The mini player shows: something is loaded and it wasn't swiped away. */
export const playerShown = computed(() => hasCurrent.value && closed.value == null);

/** Close the player (paused only): hidden now, Undo brings it back as it was, else it's cleared. */
export function closePlayer(): void {
  const id = currentId.peek();
  if (!id || playWanted.peek()) return;
  closed.value = id;
  toast('Player closed', undefined, {
    label: 'Undo',
    run: () => (closed.value = null),
    stale: () => closed.value !== id,
    done: () => {
      if (closed.peek() === id) void player.clear();
    },
  });
}
