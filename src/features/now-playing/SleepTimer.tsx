import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { player, sleepTimer, type SleepChoice } from '../../player';
import { toast } from '../../stores/toast';
import { SheetCancel } from '../../ui/components/ConfirmSheet';
import { Icon } from '../../ui/icons';
import { useModal, useSheetContent } from '../../ui/useModal';
import { sleepChoiceText, sleepLeftText } from './sleepText';

/** The sleep timer's choices (P1), opened from Now Playing's ⋯ or its ☾. */
export const sleepSheetOpen = signal(false);

const CHOICES: readonly SleepChoice[] = [15, 30, 45, 60, 'end'];
const END = 'end of track';

/** What's left of the sleep timer, kept current while it runs (paused, no state comes to redraw it). */
export function useSleepLeft(): string | null {
  const s = sleepTimer.value;
  const [, redraw] = useState(0);
  useEffect(() => {
    if (s?.endsAt == null) return;
    const id = setInterval(() => redraw((n) => n + 1), 5_000);
    return () => clearInterval(id);
  }, [s]);
  return sleepLeftText(s, performance.now());
}

/** As YouTube Music's and Gramophone's: a few lengths or the end of the track, then it fades out and pauses (native counts it). */
export function SleepSheet() {
  const open = sleepSheetOpen.value;
  const sheet = useRef<HTMLDivElement>(null);
  // Its content stays while it closes, as the other sheets' (then goes: nothing of it to find while closed).
  const shown = useSheetContent(open || null, sheet);
  useModal(open, sheet);
  const left = useSleepLeft();
  const close = () => (sleepSheetOpen.value = false);
  const pick = (c: SleepChoice | null) => {
    close();
    void player.setSleepTimer(c);
    toast(c == null ? 'Sleep timer off' : `Sleep timer: ${c === 'end' ? END : sleepChoiceText(c)}`);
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
                {left && <div class="row-artist">{left === END ? 'Stops at the end of this track, fading out' : `Stops in ${left}, fading out`}</div>}
              </div>
            </div>
            {CHOICES.map((c) => (
              <button key={c} class="sheet-item" onClick={() => pick(c)}>
                <span class="sheet-text">{sleepChoiceText(c)}</span>
              </button>
            ))}
            {left && (
              <button class="sheet-item" onClick={() => pick(null)} data-testid="sleep-off">
                <span class="sheet-text">Turn off</span>
              </button>
            )}
            <SheetCancel onClose={close} />
          </>
        )}
      </div>
    </div>
  );
}

/** ☾ and what's left, between the seek bar's times while the sleep timer runs; a tap opens its choices. */
export function SleepChip() {
  const left = useSleepLeft();
  if (!left) return null;
  return (
    <button
      class="np-sleep"
      onClick={() => (sleepSheetOpen.value = true)}
      aria-label={left === END ? 'Sleep timer: stops at the end of this track' : `Sleep timer: ${left} left`}
      data-testid="np-sleep"
    >
      <Icon name="moon" size={12} />
      {left}
    </button>
  );
}
