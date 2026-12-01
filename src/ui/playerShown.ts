/**
 * The mini player swiped away (N1), or closed from Now Playing's ⋯: paused, it hides at once, with Undo.
 * The close is settled (the session cleared, so the notification and the session the app would reopen on
 * go too) once the Undo is gone (its time is up, another message comes), the app goes to the background,
 * or the queue is changed meanwhile (settleClose). Playing again (headphones, the notification) or another
 * song brings the player back and takes the message away.
 */
import { App } from '@capacitor/app';
import { computed, effect, signal } from '@preact/signals';
import { currentId, hasCurrent, playWanted, player } from '../player';
import { dismissToast, toast } from '../stores/toast';

/** The track whose player was closed, and its message, until Undo, a play, another song or the clear. */
const closed = signal<{ id: string; toast: number } | null>(null);

effect(() => {
  const c = closed.value;
  if (!c || (!playWanted.value && currentId.value === c.id)) return;
  // Back by itself: no close to settle, and no message about one.
  closed.value = null;
  queueMicrotask(() => dismissToast(c.toast));
});

/** The mini player shows: something is loaded and it wasn't closed. */
export const playerShown = computed(() => hasCurrent.value && closed.value == null);

/** Close the player (paused only): hidden now, Undo brings it back as it was, else it's cleared. */
export function closePlayer(): void {
  const id = currentId.peek();
  if (!id || playWanted.peek()) return;
  const c = { id, toast: 0 };
  c.toast = toast('Player closed', undefined, {
    label: 'Undo',
    run: () => (closed.value = null),
    done: () => {
      if (closed.peek() !== c) return;
      void player.clear();
      closed.value = null;
    },
  });
  closed.value = c;
}

/** A close still waiting for its Undo to go is settled now: the session cleared (before a queue edit, or leaving the app). */
export function settleClose(): void {
  const c = closed.peek();
  if (c) dismissToast(c.toast);
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && settleClose());
  App.addListener('pause', settleClose).catch(() => {});
}
