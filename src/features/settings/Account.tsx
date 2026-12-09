/** Settings → Account: signing in to Cyberspace, signed in, and a login that expired. */
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { AuthError, SIGN_UP_URL, auth, authErrorText } from '../../data/auth';
import { dismissLoginExpired, loginExpired } from '../../stores/account';
import { toast } from '../../stores/toast';
import { askConfirm } from '../../ui/nav';

import { A } from './A';

/**
 * The sign-in form's email, progress and error, kept outside the form: Settings is a page, and
 * Back closes it while a sign-in may still be out. Reopened, it shows that sign-in (and doesn't
 * start a second one) and then its error.
 */
const signInEmail = signal('');
const signInBusy = signal(false);
const signInError = signal<string | null>(null);
/** Signed out, Account shows "[+] Sign in to Cyberspace (optional)"; tapped, the form below it, until tapped again or signed in. */
const signInOpen = signal(false);

/** Settings → Account, signed out: "Sign in to Cyberspace". The password is never kept. */
function SignInForm() {
  const email = signInEmail.value;
  const busy = signInBusy.value;
  const error = signInError.value;
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const emailField = useRef<HTMLInputElement>(null);
  // Opened by its button: ready to type (not when Settings reopens on it).
  useEffect(() => {
    if (focusEmail) emailField.current?.focus();
    focusEmail = false;
  }, []);
  const submit = async (e: Event) => {
    e.preventDefault();
    if (signInBusy.peek()) return;
    signInBusy.value = true;
    signInError.value = null;
    try {
      const user = await auth.signIn(email, password);
      setPassword('');
      signInOpen.value = false;
      toast(
        user.saved
          ? `Signed in as ${user.name}`
          : `Signed in as ${user.name} until you close the app: couldn't save the login`,
      );
    } catch (err) {
      signInError.value = err instanceof AuthError ? err.message : authErrorText('UNKNOWN');
    } finally {
      signInBusy.value = false;
    }
  };
  return (
    <form id="signin-form" class="signin" onSubmit={submit} noValidate data-testid="signin-form">
      <p class="setting-desc signin-lead">
        Shows members-only tracks too, marked <span class="mtag">[members]</span>.
      </p>
      <div class="field">
        <label class="field-label" for="signin-email">
          Email
        </label>
        <input
          id="signin-email"
          class="field-input"
          type="email"
          name="email"
          autocomplete="username"
          inputMode="email"
          autocapitalize="off"
          spellcheck={false}
          value={email}
          ref={emailField}
          onInput={(e) => (signInEmail.value = (e.currentTarget as HTMLInputElement).value)}
          disabled={busy}
          data-testid="signin-email"
        />
      </div>
      <div class="field">
        <label class="field-label" for="signin-password">
          Password
        </label>
        <span class="field-row">
          <input
            id="signin-password"
            class="field-input"
            // "text" while [Show] is on; typed as one variant for Preact's input unions.
            type={(show ? 'text' : 'password') as 'password'}
            name="password"
            autocomplete="current-password"
            autocapitalize="off"
            spellcheck={false}
            value={password}
            onInput={(e) => setPassword((e.currentTarget as HTMLInputElement).value)}
            disabled={busy}
            data-testid="signin-password"
          />
          <button
            type="button"
            class="field-reveal"
            // A toggle: one name and label, its state in aria-pressed (lit while the password shows).
            aria-pressed={show}
            aria-label="Show password"
            onClick={() => setShow(!show)}
            data-testid="signin-reveal"
          >
            [Show]
          </button>
        </span>
      </div>
      {error && (
        <p class="signin-error" role="alert" data-testid="signin-error">
          ! {error}
        </p>
      )}
      <button type="submit" class="btn primary signin-submit" disabled={busy} aria-busy={busy} data-testid="signin-submit">
        {busy ? <span class="spinner" aria-hidden="true" /> : null}
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <p class="setting-desc signin-note" data-testid="signin-note">
        Your password goes only to Cyberspace.
      </p>
      <p class="setting-desc signin-note">
        No account? <A href={SIGN_UP_URL}>Create one on cyberspace.online</A>
      </p>
    </form>
  );
}

/** Settings → Account, signed in. Signing out asks first (M3). */
function SignedIn({ name }: { name: string }) {
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    try {
      await auth.signOut();
      toast('Signed out of Cyberspace');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="setting stack account-in" data-testid="signed-in">
      <div class="setting-text">
        <div class="setting-name">
          Signed in as <span data-testid="account-name">{name}</span>
        </div>
        <div class="setting-desc">
          Members-only tracks are marked <span class="mtag">[members]</span>.
        </div>
      </div>
      <button
        class="btn"
        disabled={busy}
        onClick={() =>
          askConfirm({
            title: 'Sign out of Cyberspace?',
            body: 'Members-only tracks will be hidden.',
            confirm: 'Sign out',
            run: signOut,
          })
        }
        data-testid="signout"
      >
        Sign out
      </button>
    </div>
  );
}

let focusEmail = false;

/** Signed out: signing in is optional, so its form folds away under a [+]/[-] disclosure, as How it works does. */
function SignIn() {
  const open = signInOpen.value;
  const toggle = () => {
    focusEmail = !open;
    signInOpen.value = !open;
  };
  return (
    <>
      <button class="disclosure signin-open" aria-expanded={open} aria-controls={open ? 'signin-form' : undefined} onClick={toggle} data-testid="signin-open">
        Sign in to Cyberspace (optional)
      </button>
      {open && <SignInForm />}
    </>
  );
}

/** Signed out because the login expired: said here until a sign-in or Dismiss (the toast is easy to miss). */
function LoginExpired() {
  if (!loginExpired.value) return null;
  const dismiss = () => {
    dismissLoginExpired();
    // Focus stays in the card, on what to do next.
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="signin-open"], #signin-email')?.focus());
  };
  return (
    <p class="setting-desc login-expired" role="status" data-testid="login-expired">
      Your Cyberspace login expired. Sign in again.{' '}
      <button class="link-btn" onClick={dismiss} data-testid="login-expired-dismiss">
        [Dismiss]
      </button>
    </p>
  );
}

export function Account() {
  const st = auth.state.value;
  return (
    <section class="card" data-testid="account">
      <h2 class="card-title">Account</h2>
      <LoginExpired />
      {st.status === 'signedIn' && st.user ? <SignedIn name={st.user.name} /> : <SignIn />}
    </section>
  );
}

