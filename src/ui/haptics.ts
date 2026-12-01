/**
 * A light touch cue for a gesture, as Android's own views give one: the `JukeHaptics` plugin
 * (android/.../bridge/HapticsPlugin.kt, whose contract this follows), which follows the phone's
 * Touch feedback setting. Fire-and-forget, and it never throws. Native only, so a mouse in the
 * browser feels nothing; dev/test builds record the kinds as `window.__cyberjukeHaptics` so e2e
 * can check them on the web.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { logError } from '../core/log';
import { TEST_HOOKS, exposeForTests } from '../core/testHooks';

/** A row held until its menu opens, Up next's row picked up and dropped, the A–Z scroller's letter changing. */
export type HapticKind = 'hold' | 'pickUp' | 'drop' | 'tick';

const JukeHaptics = registerPlugin<{ perform(o: { kind: HapticKind }): Promise<void> }>('JukeHaptics');

const calls: HapticKind[] = [];
exposeForTests('__cyberjukeHaptics', calls);

export function haptic(kind: HapticKind): void {
  if (TEST_HOOKS) calls.push(kind);
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('JukeHaptics')) return;
  try {
    JukeHaptics.perform({ kind }).catch((e: unknown) => logError('haptic', e));
  } catch (e) {
    logError('haptic', e);
  }
}
