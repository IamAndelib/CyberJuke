/**
 * The Jukebox needs the Cyberspace login. Signed out, these stand where it would be, and
 * lead to the form in Settings → Account, which comes back here once signed in.
 */
import type { ComponentChildren } from 'preact';
import { SIGN_UP_URL, isSignedIn } from '../../data/auth';
import { loginExpired } from '../../stores/account';
import { Icon } from '../icons';
import { openExternal } from '../links';
import { openSignIn } from '../nav';
import { afterPress } from '../press';

const createAccount = () => openExternal(SIGN_UP_URL);

/** In place of a list that needs the login. `fill`: alone on its screen; `more`: another way on, under it. */
export function SignInState({ fill, more }: { fill?: boolean; more?: ComponentChildren }) {
  const expired = loginExpired.value;
  return (
    <div class={'state' + (fill ? ' fill' : '')} data-testid="signin-state">
      <div class="state-glyph" aria-hidden="true">
        [ LOGIN ]
      </div>
      <div class="state-title">{expired ? 'Your login expired' : 'Sign in to Cyberspace'}</div>
      <div class="state-body">{expired ? 'Sign in again to play the Jukebox.' : 'The Jukebox needs a Cyberspace account. It is free.'}</div>
      <button class="btn primary" onClick={(e) => afterPress(e.currentTarget, openSignIn)} data-testid="signin-go">
        Sign in
      </button>
      {!expired && (
        <button class="link-btn" onClick={createAccount} data-testid="signin-create">
          [Create an account]
        </button>
      )}
      {more}
    </div>
  );
}

/** `children` while signed in, else the prompt. */
export function SignInGate({ children, fill }: { children: ComponentChildren; fill?: boolean }) {
  return isSignedIn.value ? <>{children}</> : <SignInState fill={fill} />;
}

/** Home's card, where Shuffle the Jukebox is once signed in. */
export function SignInHero() {
  const expired = loginExpired.value;
  return (
    <>
      <div class="dos">
        <button class="hero dos-frame" onClick={(e) => afterPress(e.currentTarget, openSignIn)} data-testid="signin-hero">
          <span class="hero-text">
            <span class="hero-kicker">{expired ? 'Login expired' : 'Login needed'}</span>
            <span class="hero-title">{expired ? 'Sign in again' : 'Sign in to Cyberspace'}</span>
            <span class="hero-sub">{expired ? 'Your likes and playlists are still here' : 'To play the Jukebox. It is free.'}</span>
          </span>
          <span class="hero-btn" aria-hidden="true">
            <Icon name="chevron" size={32} />
          </span>
        </button>
        <div class="dos-shadow" aria-hidden="true" />
      </div>
      {!expired && (
        <p class="section-note signin-new">
          <span class="dim">No account?</span>{' '}
          <button class="link-btn" onClick={createAccount} data-testid="signin-create">
            [Create one]
          </button>
        </p>
      )}
    </>
  );
}
