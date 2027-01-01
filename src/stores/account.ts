/**
 * The Cyberspace login (../data/auth) wired to the app's data: signing in or out drops
 * the source cache, the Jukebox feeds, the new-tracks baseline and the saved catalog, and
 * signing in fetches the whole catalog. Signing out (and starting signed out) also drops
 * members-only tracks' lyrics; the ones liked, played or in playlists only hide (./library).
 * Genre pages read the catalog (exact genre match), which needs no request of its own.
 */
import { effect, signal, untracked } from '@preact/signals';
import { auth } from '../data/auth';
import { source } from '../data';
import { CyberspaceError } from '../data/cyberspace';
import type { Track } from '../data/model';
import { feeds, JUKEBOX_FEED_PREFIXES } from './feed';
import { lyrics } from '../data/lyrics';
import { whenIdle } from '../core/idle';
import { kv } from '../core/storage';
import { catalog } from './catalog';
import { freshness } from './newTracks';
import { forgetSeenGenres } from './genres';
import { dropToastActions, toast } from './toast';

/**
 * One genre's tracks from the catalog (NSFW included; the source filters), waiting for it
 * to load just after signing in.
 */
async function catalogGenreTracks(genre: string): Promise<Track[]> {
  if (!catalog.all.value.length) await catalog.refresh();
  const all = catalog.all.value;
  const err = catalog.error.value;
  if (!all.length && err) throw new CyberspaceError(err.message, 0, err.offline, err.code);
  return all.filter((t) => t.genre === genre);
}

source.genreTracks = catalogGenreTracks;

// A genre opened while the Jukebox was still being read has only its newest songs: now the rest. One with none yet
// looks again as each part comes.
effect(() => {
  const whole = catalog.complete.value;
  if (!whole) void catalog.all.value;
  untracked(() => {
    for (const [key, feed] of feeds.entries()) {
      if (!/^(genre:|home:[^:])/.test(key) || (!whole && feed.snapshot.items.length)) continue;
      if (feed.watched) void feed.refresh();
      else feeds.delete(key);
    }
  });
});

/** Forget everything loaded in the other sign-in state and load the catalog again. */
async function resetForSignIn(): Promise<void> {
  source.invalidateAll();
  feeds.deletePrefix(...JUKEBOX_FEED_PREFIXES);
  forgetSeenGenres();
  freshness.reset();
  await catalog.reset();
}

/**
 * The login expired (the server refused it): Settings → Account says so until a sign-in or Dismiss, after a
 * restart too (a flag in Preferences; it says nothing about the account).
 */
export const loginExpired = signal(false);
const K_EXPIRED = 'account.loginExpired';

function setLoginExpired(on: boolean): void {
  loginExpired.value = on;
  (on ? kv.set(K_EXPIRED, '1') : kv.remove(K_EXPIRED)).catch(() => {});
}

export function dismissLoginExpired(): void {
  setLoginExpired(false);
}

let started = false;

/**
 * Follow sign-ins and sign-outs (call once at startup, right after auth.restore(), which
 * may already be refreshing the login).
 */
export function startAccount(openSignIn?: () => void): void {
  if (started) return;
  started = true;
  // Said before this start: still so, unless signed in (or told otherwise) since.
  const seen = loginExpired.peek();
  kv.get(K_EXPIRED)
    .then((v) => {
      if (v === '1' && loginExpired.peek() === seen && !auth.signedIn()) loginExpired.value = true;
    })
    .catch(() => {});
  // Signed out because the saved login couldn't be read: it is still there (the next start reads it), so what's
  // kept for it stays.
  if (!auth.signedIn() && !auth.loginUnread()) {
    // Left by a sign-out the app didn't live to finish.
    void catalog.reset();
    // It reads the whole lyrics cache: not while the app starts (a sign-out dropped them already).
    whenIdle(() => void lyrics.dropMembersOnly(), 1500, 300);
  }
  auth.onChange((signedIn, reason) => {
    if (!signedIn) {
      // No Undo on screen brings a members-only track back after signing out (S8).
      dropToastActions((a) => a.membersOnly === true);
      void lyrics.dropMembersOnly();
    }
    void resetForSignIn();
    setLoginExpired(reason === 'expired');
    if (reason === 'expired') {
      const text = 'Your Cyberspace login expired.';
      // Its button opens the form (the app hands in how).
      if (openSignIn) toast(text, undefined, { label: 'Sign in', run: openSignIn });
      else toast(text);
    }
  });
}
