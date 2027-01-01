/**
 * The app's new-tracks check (see ./freshness), wired to the Cyberspace source, the
 * catalog, the Home feeds and the "Check for new tracks" setting.
 */
import { effect } from '@preact/signals';
import { exposeForTests } from '../core/testHooks';
import type { LoadError } from '../core/errors';
import { source } from '../data';
import type { Track } from '../data/model';
import { JUKEBOX_FEED_PREFIXES, feedKey, feeds } from './feed';
import { glowRow } from './glow';
import { catalog } from './catalog';
import { createFreshness } from './freshness';
import { settings, showNsfw } from './library';
import { online, onReconnect } from '../core/network';

export const freshness = createFreshness({
  newerThan: (since) => source.newerThan(since),
  fallbackBaseline: () => catalog.all.value[0]?.createdAt ?? null,
  // New posts show up everywhere: the catalog (search, Artists, Top picks) adds them.
  onFound: () => void catalog.refresh({ force: true }),
  intervalMs: () => (settings.value.checkEvery > 0 ? settings.value.checkEvery * 60_000 : null),
  isVisible: () => typeof document === 'undefined' || document.visibilityState !== 'hidden',
  isOnline: () => online.value,
});

source.onLatest = (newest) => freshness.seen(newest);

/**
 * The pill was tapped: drop the source cache, reload the Jukebox lists on screen (Home's, a
 * genre's) and Latest, which the pill shows (maybe before Home watches it), drop the others'
 * pages, which reload when shown, and hide the pill. What went wrong, if anything did: the pill stays.
 */
export async function refreshLatest(): Promise<LoadError | null> {
  source.invalidateAll();
  const latest = feedKey.home(null, showNsfw.value);
  const jobs: Promise<LoadError | null>[] = [];
  for (const prefix of JUKEBOX_FEED_PREFIXES)
    for (const [key, feed] of feeds.entries(prefix)) {
      if (feed.watched || key === latest) jobs.push(feed.refresh());
      else feeds.delete(key);
    }
  const failed = (await Promise.all(jobs)).find((e) => e) ?? null;
  if (!failed) freshness.dismiss();
  return failed;
}

/** Runs [refresh] (a pull or the pill on Home), then the posts newer than the newest seen before it glow a moment there (only rows on screen show it). */
export async function lightNew<R>(refresh: () => Promise<R>): Promise<R> {
  const since = freshness.since();
  const out = await refresh();
  if (since) {
    const ids = feeds
      .entries('home:')
      .flatMap(([, f]) => (f.snapshot.items as Track[]).filter((t) => Date.parse(t.createdAt) > Date.parse(since)).map((t) => t.id));
    if (ids.length) glowRow('home', ids);
  }
  return out;
}

/** Start the timer and follow foreground/background, connectivity and the setting. */
export function startFreshness(): void {
  freshness.start();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') freshness.resume();
    else freshness.pause();
  });
  onReconnect(() => freshness.resume());
  let last = settings.value.checkEvery;
  effect(() => {
    const v = settings.value.checkEvery;
    if (v !== last) {
      last = v;
      freshness.reschedule();
    }
  });
  // Dev/e2e hook: run a check without waiting for the timer.
  exposeForTests('__cyberjukeFreshness', { check: () => freshness.check(), refreshLatest });
}
