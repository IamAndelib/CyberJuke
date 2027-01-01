/**
 * "↑ 3 new tracks" pill at the top of Home. Shown when the freshness check found posts
 * newer than the feed; tapping it scrolls to the top, and once the scroll has ended
 * (`scrollend`, or a timeout where that never comes) reloads the Latest list and goes,
 * at once (no animations). The list never changes under a moving scroll, and the feed never changes on its
 * own. Mount it as the first child of Home; [toLatest] first shows the list the new posts
 * land in (Latest, every genre), as X's "new posts" pill does.
 */
import { useRef, useState } from 'preact/hooks';
import { freshness, lightNew, refreshLatest } from '../../stores/newTracks';
import { FRESHNESS_LIMIT } from '../../data/cyberspace';
import { SMOOTH_SCROLL_MS, scrollAnimating } from '../../ui/clickGuard';
import { online } from '../../core/network';
import { Icon } from '../../ui/icons';
import { reducedMotion } from '../../core/motion';
import { plural } from '../../core/text';
import { sayRefreshFailed } from '../../ui/refresh';

function newTracksLabel(count: number): string {
  if (count >= FRESHNESS_LIMIT) return `${FRESHNESS_LIMIT}+ new tracks`;
  return plural(count, 'new track');
}

/** Resolve once `el` has stopped scrolling: at its `scrollend`, or after `ms`. Immediately if it isn't moving. */
function scrollEnded(el: Element, moving: boolean, ms: number): Promise<void> {
  if (!moving) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      el.removeEventListener('scrollend', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    el.addEventListener('scrollend', done, { passive: true });
  });
}

export function NewTracksPill({ toLatest }: { toLatest: () => void }) {
  const p = freshness.pending.value;
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (busy || !p) return;
    setBusy(true);
    try {
      await lightNew(async () => {
        toLatest();
        const screen = ref.current?.closest('.screen');
        // Latest's own scroll position comes back as it renders: scroll up after that.
        await new Promise(requestAnimationFrame);
        if (screen) {
          const moving = screen.scrollTop > 0 && !reducedMotion();
          screen.scrollTo({ top: 0, behavior: moving ? 'smooth' : 'auto' });
          // A tap on the list while it glides up only stops it (clickGuard).
          const done = scrollAnimating(screen);
          await scrollEnded(screen, moving, SMOOTH_SCROLL_MS * 2);
          done();
        }
        sayRefreshFailed(await refreshLatest());
      });
    } finally {
      setBusy(false);
    }
  };
  // Offline the new posts can't load: the pill waits, and shows again once back.
  const count = online.value ? (p?.count ?? null) : null;
  return (
    <div class="ntp-dock" ref={ref}>
      {count != null && (
        <button class="ntp" onClick={go} aria-busy={busy} data-testid="new-tracks-pill" data-count={count}>
          <Icon name="up" size={16} />
          <span>{newTracksLabel(count)}</span>
        </button>
      )}
    </div>
  );
}
