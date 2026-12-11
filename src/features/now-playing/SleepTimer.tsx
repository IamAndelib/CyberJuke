import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { player, sleepTimer, type SleepChoice } from '../../player';
import { settings } from '../../stores/library';
import { toast } from '../../stores/toast';
import { Icon } from '../../ui/icons';
import { nowPlayingOpen, sleepSheetOpen } from '../../ui/nav';
import { positionNow, useTickValue } from '../../ui/useTick';
import { useModal, useSheetContent } from '../../ui/useModal';
import { SLEEP_CHOICES, sleepChoiceText, sleepCountdown } from './sleepText';

/** A wheel row's height (px): three show, the middle one is the choice. */
const ROW = 48;
const FIRST = SLEEP_CHOICES.indexOf(30);

/**
 * The sleep timer's countdown, null when off; redrawn each second it changes (the shared ticker) while
 * [shown] (a closed menu or sheet doesn't tick).
 */
export function useSleepCountdown(shown: boolean): string | null {
  const s = sleepTimer.value;
  return useTickValue(s != null && shown, () => {
    const dur = player.state.peek().durationMs;
    return sleepCountdown(s, performance.now(), dur > 0 ? dur - positionNow() : null);
  });
}

/** What a screen reader says for the countdown. */
const spoken = (text: string) =>
  sleepTimer.peek()?.endsAt === null ? `Sleep timer: stops at the end of this track, ${text} left` : `Sleep timer: ${text} left`;

/**
 * The sleep timer's choices on a wheel (maintainer, 2026-12-10): it snaps a choice to the middle,
 * a tap on one brings it there, [Start] sets it (native counts it, then fades out and pauses).
 * Its strip: [Cancel] left, [Turn off] in the middle while one runs, [Start] right, each in its own place.
 */
export function SleepSheet() {
  const open = sleepSheetOpen.value;
  const sheet = useRef<HTMLDivElement>(null);
  const wheel = useRef<HTMLDivElement>(null);
  // Its content stays while it closes, as the other sheets' (then goes: nothing of it to find while closed).
  const shown = useSheetContent(open || null, sheet);
  useModal(open, sheet);
  const left = useSleepCountdown(open);
  const [at, setAt] = useState(FIRST);
  // Opened: on End of track if that runs, else on 30 min.
  useLayoutEffect(() => {
    if (!open) return;
    const i = sleepTimer.peek()?.endsAt === null ? SLEEP_CHOICES.length - 1 : FIRST;
    setAt(i);
    if (wheel.current) wheel.current.scrollTop = i * ROW;
  }, [open]);
  const close = () => (sleepSheetOpen.value = false);
  // Said once the player has it (a failure says so instead).
  const choose = (c: SleepChoice | null) => {
    close();
    void player
      .setSleepTimer(c)
      .then((set) => set && toast(c == null ? 'Sleep timer off' : `Sleep timer: ${c === 'end' ? 'end of track' : sleepChoiceText(c)}`));
  };
  // Only a swipe (touch, a mouse wheel) chooses by scrolling: not the scroll that focus moving along the rows makes
  // (TalkBack, a keyboard), so [Start] never sets a time no one chose.
  const swiping = useRef(false);
  const pick = (i: number) => {
    setAt(i);
    if (wheel.current) wheel.current.scrollTop = i * ROW;
  };
  return (
    <div class={'sheet-wrap' + (open ? ' open' : '')} aria-hidden={!open} inert={!open}>
      <div class="scrim" onClick={close} />
      <div class="sheet" ref={sheet} role="dialog" aria-modal="true" aria-label="Sleep timer" data-testid="sleep-sheet">
        {shown && (
          <>
            <div class="sheet-head confirm-head">
              <div class="row-text">
                <div class="row-title">Sleep timer</div>
                {/* It fades over the Crossfade setting's length; Off, it just stops (native SleepTimer). */}
                {left && (
                  <div class="row-artist">
                    {(sleepTimer.value?.endsAt === null ? 'Stops at the end of this track' : `Stops in ${left}`) +
                      (settings.value.crossfadeMs > 0 ? ', fading out' : '')}
                  </div>
                )}
              </div>
            </div>
            <div
              class="sleep-wheel"
              ref={wheel}
              role="radiogroup"
              aria-label="Stop after"
              onPointerDown={() => (swiping.current = true)}
              onWheel={() => (swiping.current = true)}
              onFocusIn={() => (swiping.current = false)}
              onScroll={(e) => swiping.current && setAt(Math.min(SLEEP_CHOICES.length - 1, Math.max(0, Math.round(e.currentTarget.scrollTop / ROW))))}
              data-testid="sleep-wheel"
            >
              {SLEEP_CHOICES.map((c, i) => (
                <button
                  key={c}
                  class={'sleep-choice' + (i === at ? ' on' : '')}
                  role="radio"
                  aria-checked={i === at}
                  onClick={() => pick(i)}
                  data-testid="sleep-choice"
                >
                  {sleepChoiceText(c)}
                </button>
              ))}
            </div>
            <div class="sheet-cancel sleep-actions">
              <button class="link-btn sleep-cancel" onClick={close}>
                [Cancel]
              </button>
              {left && (
                <button class="link-btn sleep-off" onClick={() => choose(null)} data-testid="sleep-off">
                  [Turn off]
                </button>
              )}
              <button class="link-btn sleep-start" onClick={() => choose(SLEEP_CHOICES[at])} data-autofocus data-testid="sleep-start">
                [Start]
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** zZ and the countdown, right-aligned in the genre row while the sleep timer runs; a tap opens its choices. */
export function SleepChip() {
  const left = useSleepCountdown(nowPlayingOpen.value);
  if (!left) return null;
  return (
    <button class="np-sleep" onClick={() => (sleepSheetOpen.value = true)} aria-label={spoken(left)} aria-haspopup="dialog" data-testid="np-sleep">
      <Icon name="sleep" size={12} />
      {left}
    </button>
  );
}

/**
 * The mini player's, on the cover's corner (maintainer, 2026-12-10): zZ in steps (z, then zZ), no time
 * (that's in Now Playing), so the title keeps its room. Part of the cover's tap area: it opens Now Playing.
 */
export function MiniSleep() {
  if (!sleepTimer.value) return null;
  return (
    <span class="mini-sleep" data-testid="mini-sleep">
      <span class="zz">
        <Icon name="sleepZ" size={14} />
        <Icon name="sleep" size={14} class="zz-full" />
      </span>
    </span>
  );
}
