/**
 * Y1's toasts, on every screen. Unlike a message (Toasts.tsx) they stay until swiped away or over:
 * - YouTube is limiting this network: when CyberJuke tries again by itself (a countdown in whole
 *   minutes, updated as the minute changes) and "Try now". Swiped away, it is back with the next
 *   block, or when a play is refused.
 * - YouTube changed something: only an app update helps; links to the releases (F-Droid installs: update in F-Droid).
 * They wait under an open menu, and sit clear of the buttons at the bottom of the page (ui/ui.css).
 */
import { useEffect, useState } from 'preact/hooks';
import { player } from '../../player';
import { RELEASES_URL } from '../../data/model';
import { block, blockedText, brokenLine, msToNextMinute } from '../../stores/block';
import { app } from '../../stores/updates';
import { openExternal } from '../links';
import { nowPlayingOpen } from '../nav';
import { playerShown } from '../playerShown';
import { ToastItem } from './Toasts';

function Blocked({ until }: { until: number }) {
  const now = Date.now();
  // Re-renders when the minute shown changes (one timer a minute, no frame loop).
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setTick((n) => n + 1), msToNextMinute(until, Date.now()) + 20);
    return () => clearTimeout(t);
  });
  return (
    <ToastItem
      stays
      testid="block-toast"
      text={blockedText(until, now)}
      action="Try now"
      actionTestid="block-retry"
      // Native lifts the back-off at once and says so with `unblocked` (which hides this),
      // then resumes playback it stopped; if YouTube still refuses, a new `blocked` event
      // brings the toast back. If the call fails, the toast stays.
      onAction={() => void player.retryNow()}
      onDismiss={() => block.dismiss()}
    />
  );
}

function Broken() {
  const line = brokenLine(app.value.fdroid);
  return (
    <ToastItem
      stays
      testid="broken-toast"
      text={line.text}
      action={line.releases ? 'Releases' : undefined}
      actionTestid="broken-releases"
      onAction={() => openExternal(RELEASES_URL)}
      onDismiss={() => block.dismissBroken()}
    />
  );
}

export function BlockToasts() {
  const b = block.banner.value;
  const over = nowPlayingOpen.value ? ' over-np' : playerShown.value ? ' over-mini' : '';
  // Always there, so a screen reader hears what comes into it; only what changed, not both toasts each minute.
  return (
    <div class={'toasts block-toasts' + over} role="status" aria-atomic="false">
      {block.brokenBanner.value && <Broken />}
      {b && <Blocked until={b.until} />}
    </div>
  );
}
