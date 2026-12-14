/**
 * The Cyberspace login (../data/auth) wired to the app's data: signing in or out drops
 * the source cache, the Jukebox feeds, the new-tracks baseline and the saved catalog, and
 * signing in fetches the whole catalog. Signing out (and starting signed out) also drops
 * members-only tracks from Liked, history and the lyrics cache; each account's
 * members-only likes and plays come back when it signs in again. Genre pages read the
 * catalog (exact genre match), which needs no request of its own.
 */
import { effect, signal, untracked } from '@preact/signals';
import { auth } from '../data/auth';
import { source } from '../data';
import { CyberspaceError } from '../data/cyberspace';
import type { Track } from '../data/model';
import { feeds, JUKEBOX_FEED_PREFIXES } from './feed';
import { lyrics } from '../data/lyrics';
import { whenIdle } from '../core/idle';
import { kv, textFile } from '../core/storage';
import { catalog } from './catalog';
import { dropMembersOnly, returnMembersOnly } from './library';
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

// A genre opened while the Jukebox was still being read has only its newest songs: now the rest.
effect(() => {
  if (!catalog.complete.value) return;
  untracked(() => {
    for (const [key, feed] of feeds.entries()) {
      if (!/^(genre:|home:[^:])/.test(key)) continue;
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

/**
 * Whose members-only tracks Liked and history hold: the account signed in last, until it signs
 * out. A start that finds no login, or can't read it, knows by this whose they are. A file
 * outside backups, like Liked.
 */
const ownerFile = textFile('data', 'account-owner');

/** They are `uid`'s now, whatever the file held (or couldn't be read). */
const own = (uid: string): Promise<void> =>
  ownerFile
    .remove()
    .then(() => ownerFile.write(uid))
    .catch(() => {});

let started = false;

/**
 * Follow sign-ins and sign-outs (call once at startup, right after auth.restore(), which
 * may already be refreshing the login). Signed out at startup, members-only tracks are
 * put away too, for the account they belong to if that is known (ownerFile). What this
 * changes in Liked and history waits for `libraryRead` (they are read alongside the first
 * render), in the order it happened.
 */
export function startAccount(libraryRead: Promise<unknown> = Promise.resolve(), openSignIn?: () => void): void {
  if (started) return;
  started = true;
  // Said before this start: still so, unless signed in (or told otherwise) since.
  const seen = loginExpired.peek();
  kv.get(K_EXPIRED)
    .then((v) => {
      if (v === '1' && loginExpired.peek() === seen && !auth.signedIn()) loginExpired.value = true;
    })
    .catch(() => {});
  /** Whose members-only tracks are in the lists: at a sign-out, they are kept for that account. */
  let uid = auth.state.value.user?.uid ?? null;
  const owner = uid ? own(uid) : ownerFile.read().then((o) => void (uid ??= o || null));
  const ready = Promise.allSettled([libraryRead, owner]);
  const afterRead = (fn: () => unknown) => void ready.then(fn);
  // Signed out because the saved login couldn't be read: it is still there (the next start reads it), so its
  // members-only likes, plays and saved audio stay.
  if (!auth.signedIn() && !auth.loginUnread()) {
    afterRead(putAway);
    // Left by a sign-out the app didn't live to finish.
    void catalog.reset();
    // It reads the whole lyrics cache: not while the app starts (a sign-out dropped them already).
    whenIdle(() => void lyrics.dropMembersOnly(), 1500, 300);
  } else if (uid) {
    const was = uid;
    afterRead(() => returnMembersOnly(was));
  }
  function putAway(): void {
    dropMembersOnly(uid);
    uid = null;
    ownerFile.remove().catch(() => {});
  }
  auth.onChange((signedIn, reason) => {
    if (!signedIn) {
      // Members-only posts leave the app after signing out (S8), and no Undo on screen
      // brings them back; only that account's likes and plays wait, out of sight, for its next sign-in.
      dropToastActions((a) => a.membersOnly === true);
      afterRead(putAway);
      void lyrics.dropMembersOnly();
    } else {
      const now = auth.state.value.user?.uid;
      if (now)
        afterRead(() => {
          // After a start that couldn't read the login, they may still be another account's.
          if (uid && uid !== now) putAway();
          uid = now;
          void own(now);
          return returnMembersOnly(now);
        });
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
