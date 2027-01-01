/**
 * The native listening cache: the audio of recently played and next tracks, on the phone only,
 * up to the size chosen in Settings. Liked songs are saved so they play offline (`savedOffline`),
 * in a space of their own that the size doesn't cover. This wires the page's side of it:
 *  - the liked songs (newest like first) and which are members-only, sent at start and when
 *    Liked changes (a burst of likes sends once); none while Liked couldn't be read (native
 *    keeps the Liked it has rather than hear that this session's likes are all of it);
 *  - the size and Save liked tracks on mobile data settings, sent at start and on change, and Clear cache;
 *  - signing out (and starting signed out): Liked at once, then `signedOut()`, so native drops
 *    every members-only track's audio and caches none until a sign-in;
 *  - which liked songs are saved: asked at start, then native says when that changes; their
 *    lyrics are kept with them (data/lyrics keepSaved), once the page is idle.
 * In the browser there is no cache: nothing is saved (dev/test builds expose
 * `window.__cyberjukeCache` so the e2e suite can say what is, and record the calls).
 */
import { Capacitor } from '@capacitor/core';
import { computed, effect } from '@preact/signals';
import { audioIdOf } from '../core/guards';
import { whenIdle } from '../core/idle';
import { online } from '../core/network';
import { logError } from '../core/log';
import { exposeForTests, record } from '../core/testHooks';
import { auth } from '../data/auth';
import { lyrics } from '../data/lyrics';
import { isCoverUrl, type Track } from '../data/model';
import { liked, likedIds, likedUnreadable, settings, type CacheMb } from '../stores/library';
import { savedLiked, setSavedOffline } from '../stores/savedOffline';
import { BRIDGE_MAX_ITEMS, JukePlayer } from './native';

/** A burst of likes sends the list once, this long after the last change. */
export const LIKED_SEND_DELAY_MS = 1000;

const native = Capacitor.isNativePlatform();
const fail = (where: string) => (e: unknown) => logError(where, e);

/**
 * The audio ids of `tracks` native takes (audioIdOf: a video id, or `mp3:<file>` for a Jukebox
 * MP3): valid, each once, in order, at most BRIDGE_MAX_ITEMS.
 */
export function audioIdsOf(tracks: readonly Track[]): string[] {
  return [...new Set(tracks.map(audioIdOf).filter((id) => !!id))].slice(0, BRIDGE_MAX_ITEMS) as string[];
}

type LikedPayload = { ytIds: string[]; membersOnly: string[]; covers: Record<string, string> };

/**
 * What setLikedIds sends for `tracks`: their audio ids (in `ytIds`, the bridge's name), the
 * members-only ones among them, and a Jukebox MP3's cover by its audio id (native keeps it with
 * the saved song, so it shows offline; a video's frames it knows from its id).
 */
export function likedPayload(tracks: readonly Track[]): LikedPayload {
  const ytIds = audioIdsOf(tracks);
  const sent = new Set(ytIds);
  const membersOnly = audioIdsOf(tracks.filter((t) => t.membersOnly && sent.has(audioIdOf(t))));
  const covers: Record<string, string> = {};
  for (const t of tracks) {
    const id = audioIdOf(t);
    if (id && !t.ytId && sent.has(id) && isCoverUrl(t.artworkUrl)) covers[id] ??= t.artworkUrl;
  }
  return { ytIds, membersOnly, covers };
}

/** Native's `name` call, or in the browser a record of it (with `shown`, what the e2e suite checks). */
function send(name: string, call: () => Promise<unknown>, ...shown: unknown[]): void {
  if (native) call().catch(fail(`cache.${name}`));
  else record([name, ...shown]);
}

const sendLiked = (o: LikedPayload) => send('setLikedIds', () => JukePlayer.setLikedIds(o), o.ytIds);
const sendLimit = (mb: CacheMb) => send('setCacheLimit', () => JukePlayer.setCacheLimit({ mb }), { mb });
const sendMobileData = (enabled: boolean) => send('setDownloadOnMobileData', () => JukePlayer.setDownloadOnMobileData({ enabled }), { enabled });
const sendSignedOut = () => send('signedOut', () => JukePlayer.signedOut());
const sendSignedIn = () => send('signedIn', () => JukePlayer.signedIn());

/** Settings' Clear cache: the recent songs go, the saved liked songs stay; playback goes on. */
export function clearListeningCache(): Promise<void> {
  if (!native) {
    record(['clearCache']);
    return Promise.resolve();
  }
  return JukePlayer.clearCache();
}

let started = false;

/** Call once at startup, after the library has loaded (so native never gets an empty Liked first). */
export function startListeningCache(): void {
  if (started) return;
  started = true;

  // Liked, newest like first: at once, then a short while after the last change.
  let sent: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const sendNow = (o: LikedPayload, key: string) => {
    if (timer) clearTimeout(timer);
    timer = null;
    sent = key;
    sendLiked(o);
  };
  const keyOf = (o: LikedPayload) => o.ytIds.join(',') + '|' + o.membersOnly.join(',') + '|' + Object.values(o.covers).join(',');
  effect(() => {
    if (likedUnreadable.value) return;
    const o = likedPayload(liked.value);
    const key = keyOf(o);
    if (key === sent) {
      if (timer) clearTimeout(timer);
      timer = null;
      return;
    }
    if (sent === null) return sendNow(o, key);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => sendNow(o, key), LIKED_SEND_DELAY_MS);
  });

  // The saved songs' lyrics: kept, and those missing looked up, once the page is idle (it reads
  // the lyrics files: not while the app starts).
  let cancelKeep: (() => void) | null = null;
  effect(() => {
    // Read so the lookups resume once the connection is back.
    if (likedUnreadable.value || !online.value) return;
    const saved = savedLiked.value;
    const ids = likedIds.value;
    cancelKeep?.();
    cancelKeep = whenIdle(() => void lyrics.keepSaved(saved, ids), 5000, 2000);
  });

  const cacheMb = computed(() => settings.value.cacheMb);
  effect(() => sendLimit(cacheMb.value));
  const mobileData = computed(() => settings.value.downloadOnMobileData);
  effect(() => sendMobileData(mobileData.value));

  const likedNow = () => {
    if (likedUnreadable.peek()) return;
    const o = likedPayload(liked.peek());
    sendNow(o, keyOf(o));
  };
  // Signed out (or starting signed out): native hears Liked without the members-only tracks first, at once, then
  // drops all members-only audio.
  const signedOut = () => {
    likedNow();
    sendSignedOut();
  };
  // The saved login couldn't be read: it may still be there, so its audio stays. Whoever signs in next may be
  // another account: the audio goes then, before their Liked.
  let unknown = auth.loginUnread();
  if (auth.signedIn()) sendSignedIn();
  else if (!unknown) signedOut();
  auth.onChange((signedIn) => {
    if (!signedIn) return signedOut();
    if (unknown) sendSignedOut();
    unknown = false;
    sendSignedIn();
    likedNow();
  });

  if (!native) {
    exposeForTests('__cyberjukeCache', { saved: (audioIds: string[]) => setSavedOffline(audioIds) });
    return;
  }
  // Each report is the whole set. The first answer can be read before a change and arrive
  // after its `cacheChanged`: then it is older, and dropped (a later change sends the set again).
  let changed = false;
  const take = (r: { ytIds: string[]; lowSpace: boolean }) => setSavedOffline(Array.isArray(r?.ytIds) ? r.ytIds : [], r?.lowSpace === true);
  JukePlayer.addListener('cacheChanged', (e) => {
    changed = true;
    take(e);
  }).catch(fail('cache.listen'));
  JukePlayer.cachedIds()
    .then((r) => changed || take(r))
    .catch(fail('cache.cachedIds'));
}
