import {
  CACHE_SIZES,
  CHECK_EVERY_LABELS,
  CHECK_EVERY_OPTIONS,
  CROSSFADES,
  THEME_LABELS,
  IPV4_MODES,
  QUALITIES,
  THEMES,
  settings,
  updateSettings,
  type CrossfadeMs,
  type Ipv4Mode,
  type Quality,
  type ThemeId,
} from '../../stores/library';
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { player } from '../../player';
import { clearListeningCache } from '../../player/listeningCache';
import { block, netStatusText } from '../../stores/block';
import { AuthError, SIGN_UP_URL, auth, authErrorText } from '../../data/auth';
import { dismissLoginExpired, loginExpired } from '../../stores/account';
import { RELEASES_URL, REPO_URL } from '../../data/model';
import { BRIEF_TOAST_MS, LONG_TOAST_MS, toast } from '../../stores/toast';
import { app, checkFailed, checkForUpdates, checking, installUnknown, lastCheck, updateAvailable } from '../../stores/updates';
import { Screen } from '../../ui/components/Screen';
import { Icon } from '../../ui/icons';
import { openExternal } from '../../ui/links';
import { arrowChoice } from '../../ui/arrowChoice';
import { askConfirm, closeSettings, usePageActive } from '../../ui/nav';
import { BackButton } from '../../ui/components/BackButton';
import { Toggle } from '../../ui/components/Toggle';
import { localAvailable, type LocalFolder } from '../../data/local';
import { addFolder, localFolderList, localScan, removeFolder, turnOff, turnOn } from '../../stores/local';
import { plural } from '../../core/text';

function Swatch({ id }: { id: ThemeId }) {
  const on = settings.value.theme === id;
  return (
    <button
      class={'swatch' + (on ? ' on' : '')}
      aria-pressed={on}
      aria-label={`${THEME_LABELS[id]} theme`}
      onClick={() => updateSettings({ theme: id })}
      data-testid={`theme-${id}`}
    >
      <span class="swatch-preview" data-theme={id} aria-hidden="true">
        <span class="swatch-art" />
        <span class="swatch-lines">
          <span class="l1" />
          <span class="l2" />
        </span>
      </span>
      <span class="swatch-name">{THEME_LABELS[id]}</span>
    </button>
  );
}

/** One chosen folder: its name, how many songs (or the look in progress, or that it's out of reach), ✕. */
function LocalFolderRow({ f }: { f: LocalFolder }) {
  const scan = localScan.value;
  const looking = scan?.folder === f.id;
  return (
    <li class="local-folder" data-testid="local-folder">
      <Icon name="folder" size={20} />
      <div class="setting-text">
        <div class="local-folder-name">{f.name}</div>
        <div class="setting-desc" data-testid="local-folder-state">
          {looking ? `Looking… ${plural(scan.found, 'track')} so far` : f.state === 'gone' ? "Can't reach this folder" : plural(f.songs, 'track')}
        </div>
        {f.state === 'gone' && !looking && (
          <button class="link-btn local-again" onClick={() => void addFolder(f.id)} data-testid="local-again">
            [Choose it again]
          </button>
        )}
      </div>
      <button class="icon-btn" onClick={() => removeFolder(f)} aria-label={`Remove ${f.name}`} data-testid="local-remove">
        <Icon name="close" size={20} />
      </button>
    </li>
  );
}

/** Settings → Local music: on opens the picker; off asks first. Only the folders chosen here are read. */
function LocalMusicSetting() {
  const on = settings.value.localMusic;
  const list = localFolderList.value;
  const setOn = (v: boolean) => {
    if (v) return void turnOn();
    askConfirm({
      title: 'Turn off local music?',
      body: 'CyberJuke forgets your folders and its list of their tracks. Your files stay as they are.',
      confirm: 'Turn off',
      run: () => void turnOff(),
    });
  };
  return (
    <section class="card" data-testid="local-card">
      <h2 class="card-title">Local music</h2>
      <div class="setting">
        <div class="setting-text">
          <div class="setting-name">Play music from this phone</div>
          <div class="setting-desc" id="local-desc">
            Only from folders you choose.
          </div>
        </div>
        <Toggle on={on} onChange={setOn} label="Play music from this phone" describedBy="local-desc" testid="local-toggle" />
      </div>
      {on && (
        <div class="setting stack">
          {list.length > 0 && (
            <ul class="local-folders" aria-label="Folders">
              {list.map((f) => (
                <LocalFolderRow key={f.id} f={f} />
              ))}
            </ul>
          )}
          <button class="btn" onClick={() => void addFolder()} data-testid="local-add-folder">
            Add folder
          </button>
        </div>
      )}
    </section>
  );
}

const QUALITY_LABELS: Record<Quality, string> = { auto: 'Auto', high: 'High', low: 'Low' };
const QUALITY_DESCS: Record<Quality, string> = {
  auto: 'Best quality the connection can keep up with',
  high: 'Always the best audio',
  low: 'Uses the least data',
};

const CROSSFADE_LABELS: Record<CrossfadeMs, string> = { 0: 'Off', 3000: '3 s', 6000: '6 s', 10000: '10 s' };

/** The maintainer's Ko-fi page (Support's button; README's Support, the repository's Sponsor button). */
const KOFI_URL = 'https://ko-fi.com/iamandelib';

/** Where the code and the releases are (opened in the browser; github.com is allowlisted). */
function A({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        openExternal(href);
      }}
    >
      {children}
    </a>
  );
}

/** "Check for new tracks": how often Home asks whether anything new was posted. */
function CheckEverySetting() {
  const cur = settings.value.checkEvery;
  const onKey = arrowChoice(CHECK_EVERY_OPTIONS, cur, (v) => updateSettings({ checkEvery: v }));
  return (
    <div class="setting stack">
      <div class="setting-text">
        <div class="setting-name" id="check-every-label">
          Check for new tracks
        </div>
        <div class="setting-desc">Shows a button on Home when new tracks are posted.</div>
      </div>
      <div class="seg-grid" role="radiogroup" aria-labelledby="check-every-label" onKeyDown={onKey} data-testid="check-every">
        {CHECK_EVERY_OPTIONS.map((v) => (
          <button
            key={v}
            role="radio"
            aria-checked={cur === v}
            tabIndex={cur === v ? 0 : -1}
            class={(cur === v ? 'on' : '') + (v === 0 ? ' wide' : '')}
            onClick={() => updateSettings({ checkEvery: v })}
            data-value={v}
            data-testid={`check-every-${v}`}
          >
            {CHECK_EVERY_LABELS[v]}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * "Recent songs cache": how much recently played and next music the phone keeps, and Clear
 * cache. Saved liked songs have a space of their own, outside it (not shown: the app looks
 * after it).
 */
function ListeningCacheSetting() {
  const cur = settings.value.cacheMb;
  const onKey = arrowChoice(CACHE_SIZES, cur, (mb) => updateSettings({ cacheMb: mb }));
  // M3: it asks first.
  const clear = () =>
    askConfirm({
      title: 'Clear the Audio cache?',
      body: 'The audio kept for recently played tracks goes. Recently played and saved liked tracks stay.',
      confirm: 'Clear cache',
      run: () =>
        clearListeningCache().then(
          () => void toast('Cache cleared'),
          () => void toast("Couldn't clear the cache"),
        ),
    });
  return (
    <div class="setting stack" data-testid="listening-cache">
      <div class="setting-text">
        <div class="setting-name" id="cache-label">
          Audio cache
        </div>
        <div class="setting-desc" id="cache-desc">
          Keeps music playing when the signal drops.
        </div>
      </div>
      <div class="seg-grid three" role="radiogroup" aria-labelledby="cache-label" aria-describedby="cache-desc" onKeyDown={onKey}>
        {CACHE_SIZES.map((mb) => (
          <button
            key={mb}
            role="radio"
            aria-checked={cur === mb}
            tabIndex={cur === mb ? 0 : -1}
            data-value={mb}
            class={cur === mb ? 'on' : ''}
            onClick={() => updateSettings({ cacheMb: mb })}
            data-testid={`cache-${mb}`}
          >
            {mb} MB
          </button>
        ))}
      </div>
      <button class="btn" onClick={clear} data-testid="cache-clear">
        Clear cache
      </button>
    </div>
  );
}

/** "Crossfade": Off, or how long the end of a track blends into the next (on the phone). */
function CrossfadeSetting() {
  const cur = settings.value.crossfadeMs;
  const onKey = arrowChoice(CROSSFADES, cur, (ms) => updateSettings({ crossfadeMs: ms }));
  return (
    <div class="setting stack">
      <div class="setting-text">
        <div class="setting-name" id="crossfade-label">
          Crossfade
        </div>
        <div class="setting-desc" id="crossfade-desc">
          Blends the end of a track into the next.
        </div>
      </div>
      <div class="seg-grid" role="radiogroup" aria-labelledby="crossfade-label" aria-describedby="crossfade-desc" onKeyDown={onKey}>
        {CROSSFADES.map((ms) => (
          <button
            key={ms}
            role="radio"
            aria-checked={cur === ms}
            tabIndex={cur === ms ? 0 : -1}
            data-value={ms}
            class={cur === ms ? 'on' : ''}
            onClick={() => updateSettings({ crossfadeMs: ms })}
            data-testid={`crossfade-${ms}`}
          >
            {CROSSFADE_LABELS[ms]}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The sign-in form's email, progress and error, kept outside the form: Settings is a page, and
 * Back closes it while a sign-in may still be out. Reopened, it shows that sign-in (and doesn't
 * start a second one) and then its error.
 */
const signInEmail = signal('');
const signInBusy = signal(false);
const signInError = signal<string | null>(null);
/** Signed out, Account shows one button until it's tapped; then the form, until signed in. */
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
          : `Signed in as ${user.name} for this session only: the login couldn't be saved on this phone`,
        user.saved ? BRIEF_TOAST_MS : LONG_TOAST_MS,
      );
    } catch (err) {
      signInError.value = err instanceof AuthError ? err.message : authErrorText('UNKNOWN');
    } finally {
      signInBusy.value = false;
    }
  };
  return (
    <form class="signin" onSubmit={submit} noValidate data-testid="signin-form">
      <div class="setting-name">Sign in to Cyberspace</div>
      <p class="setting-desc signin-lead">
        Optional. Signed in, the Jukebox also shows members-only shared tracks, marked <span class="mtag">[members]</span>.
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
      toast('Signed out of Cyberspace', BRIEF_TOAST_MS);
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

/** Signed out and not asked for yet: one button, as signing in is optional. */
function SignInButton() {
  const open = () => {
    focusEmail = true;
    signInOpen.value = true;
  };
  return (
    <button class="btn signin-open" onClick={open} data-testid="signin-open">
      Sign in to Cyberspace (optional)
    </button>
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
      Your Cyberspace login expired. Sign in again to see members-only tracks.{' '}
      <button class="link-btn" onClick={dismiss} data-testid="login-expired-dismiss">
        [Dismiss]
      </button>
    </p>
  );
}

function Account() {
  const st = auth.state.value;
  return (
    <section class="card" data-testid="account">
      <h2 class="card-title">Account</h2>
      <LoginExpired />
      {st.status === 'signedIn' && st.user ? <SignedIn name={st.user.name} /> : signInOpen.value ? <SignInForm /> : <SignInButton />}
    </section>
  );
}

/** The full third-party license texts, bundled with the app; loaded when opened. */
function LicenseTexts() {
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const load = (open: boolean) => {
    if (!open || text != null) return;
    setFailed(false);
    fetch('./licenses/THIRD-PARTY.txt')
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setText)
      .catch(() => setFailed(true));
  };
  return (
    <details onToggle={(e) => load((e.currentTarget as HTMLDetailsElement).open)} data-testid="license-texts">
      <summary>Full license texts</summary>
      {text != null ? (
        <pre class="license-text">{text}</pre>
      ) : failed ? (
        <p>Couldn't open them. They are also in the source repository.</p>
      ) : (
        <p class="dim">Loading…</p>
      )}
    </details>
  );
}

const IPV4_LABELS: Record<Ipv4Mode, string> = { auto: 'Auto', always: 'Always', off: 'Off' };

/** How the app reaches YouTube, for bug reports ("Tracks stopped playing" asks for it). */
function NetStatusLine() {
  const [text, setText] = useState<string | null>(null);
  const ipv4 = settings.value.ipv4;
  const blocked = block.blocked.value;
  // Ask each time Settings is in view (Auto may have switched meanwhile, without a block).
  const active = usePageActive();
  useEffect(() => {
    if (!active) return;
    let live = true;
    void player.netStatus().then((s) => {
      if (live) setText(netStatusText(s, Date.now()));
    });
    return () => {
      live = false;
    };
  }, [ipv4, blocked, active]);
  if (!text) return null;
  return (
    <p class="setting-desc net-status" data-testid="net-status">
      {text}
    </p>
  );
}

/** "Checked 9 Oct, 14:02": a date and time, which stay true however long the card shows. */
function checkedText(at: number): string {
  const d = new Date(at);
  return `Checked ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

/** A newer release is out: at the top of Settings (Home's Settings button shows a dot meanwhile). */
function UpdateBanner() {
  const r = updateAvailable.value;
  if (!r) return null;
  return (
    <section class="card update-banner" role="status" data-testid="update-banner">
      <div class="setting">
        <div class="setting-text">
          <div class="setting-name">CyberJuke v{r.version} is available</div>
          <div class="setting-desc">You have v{app.value.version}. Download and install it to update.</div>
        </div>
        <button class="btn primary" onClick={() => openExternal(r.url)} data-testid="update-download">
          Download
        </button>
      </div>
    </section>
  );
}

/** Settings → Updates: check by itself (daily at most), or now. F-Droid installs: F-Droid's job. */
function Updates() {
  const a = app.value;
  const s = settings.value;
  if (a.fdroid) {
    return (
      <section class="card" data-testid="updates">
        <h2 class="card-title">Updates</h2>
        <p class="setting-desc" data-testid="updates-fdroid">
          Installed from F-Droid: updates come through F-Droid.
        </p>
      </section>
    );
  }
  const r = updateAvailable.value;
  const last = lastCheck.value;
  const status = installUnknown.value
    ? "CyberJuke couldn't tell how it was installed, so it doesn't check."
    : checking.value
      ? 'Checking…'
      : checkFailed.value
        ? "Couldn't check. Try again later."
        : r
          ? `CyberJuke v${r.version} is available.`
          : last.checkedAt
            ? `Up to date (v${a.version}). ${checkedText(last.checkedAt)}.`
            : 'Not checked yet.';
  return (
    <section class="card" data-testid="updates">
      <h2 class="card-title">Updates</h2>
      <div class="setting">
        <div class="setting-text">
          <div class="setting-name">Check for updates automatically</div>
          <div class="setting-desc">Checks once a day.</div>
        </div>
        <Toggle on={s.checkUpdates} onChange={(v) => updateSettings({ checkUpdates: v })} label="Check for updates automatically" testid="updates-auto" />
      </div>
      <div class="setting">
        <div class="setting-text">
          <div class="setting-desc" aria-live="polite" data-testid="updates-status">
            {status}
          </div>
        </div>
        {r ? (
          <button class="btn primary" onClick={() => openExternal(r.url)} data-testid="updates-download">
            Download
          </button>
        ) : (
          <button class="btn" disabled={checking.value || a.fdroid !== false} onClick={() => void checkForUpdates()} data-testid="updates-check">
            Check now
          </button>
        )}
      </div>
    </section>
  );
}

export function Settings() {
  const s = settings.value;
  return (
    <Screen
      testid="screen-settings"
      title="Settings"
      subtitle={`CyberJuke v${__APP_VERSION__}`}
      scrollKey="settings"
      backToTop={false}
      left={
        <BackButton testid="settings-back" onBack={closeSettings} />
      }
    >
      <UpdateBanner />
      <Account />

      <section class="card">
        <h2 class="card-title">Theme</h2>
        <div class="swatches" data-testid="theme-picker">
          {THEMES.map((id) => (
            <Swatch key={id} id={id} />
          ))}
        </div>
      </section>

      <section class="card">
        <h2 class="card-title">Playback</h2>
        <div class="setting stack">
          <div class="setting-text">
            <div class="setting-name">Audio quality</div>
            <div class="setting-desc" id="quality-desc" data-testid="quality-desc">
              {QUALITY_DESCS[s.quality]}
            </div>
          </div>
          <div
            class="seg-grid three"
            role="radiogroup"
            aria-label="Audio quality"
            aria-describedby="quality-desc"
            onKeyDown={arrowChoice(QUALITIES, s.quality, (q) => updateSettings({ quality: q }))}
          >
            {QUALITIES.map((q) => (
              <button
                key={q}
                role="radio"
                aria-checked={s.quality === q}
                tabIndex={s.quality === q ? 0 : -1}
                data-value={q}
                class={s.quality === q ? 'on' : ''}
                onClick={() => updateSettings({ quality: q })}
                data-testid={`quality-${q}`}
              >
                {QUALITY_LABELS[q]}
              </button>
            ))}
          </div>
        </div>
        <div class="setting">
          <div class="setting-text">
            <div class="setting-name">Autoplay</div>
            <div class="setting-desc" id="autoplay-desc">
              When a list ends, similar tracks keep playing. Off: a track you tap on Home or in Search plays alone, and lists stop at their end. Stations and Shuffle the Jukebox always keep going.
            </div>
          </div>
          <Toggle on={s.autoplay} onChange={(v) => updateSettings({ autoplay: v })} label="Autoplay" describedBy="autoplay-desc" testid="autoplay-toggle" />
        </div>
        <div class="setting">
          <div class="setting-text">
            <div class="setting-name">Gapless playback</div>
            <div class="setting-desc" id="gapless-desc">
              Tracks follow each other without a pause.
            </div>
          </div>
          <Toggle on={s.gapless} onChange={(v) => updateSettings({ gapless: v })} label="Gapless playback" describedBy="gapless-desc" testid="gapless-toggle" />
        </div>
        <CrossfadeSetting />
      </section>

      <section class="card">
        <h2 class="card-title">Content</h2>
        <div class="setting">
          <div class="setting-text">
            <div class="setting-name">Show NSFW tracks</div>
            <div class="setting-desc" id="nsfw-desc">
              Hidden by default.
            </div>
          </div>
          <Toggle on={s.showNsfw} onChange={(v) => updateSettings({ showNsfw: v })} label="Show NSFW tracks" describedBy="nsfw-desc" testid="nsfw-toggle" />
        </div>
        <CheckEverySetting />
      </section>

      {localAvailable() && <LocalMusicSetting />}

      <section class="card">
        <h2 class="card-title">Storage</h2>
        <ListeningCacheSetting />
        <div class="setting">
          <div class="setting-text">
            <div class="setting-name">Save liked tracks on mobile data</div>
            <div class="setting-desc" id="mobile-data-desc">
              Off: they save on Wi-Fi only.
            </div>
          </div>
          <Toggle on={s.downloadOnMobileData} onChange={(v) => updateSettings({ downloadOnMobileData: v })} label="Save liked tracks on mobile data" describedBy="mobile-data-desc" testid="mobile-data-toggle" />
        </div>
      </section>

      <section class="card">
        <h2 class="card-title">Network</h2>
        <div class="setting stack">
          <div class="setting-text">
            <div class="setting-name">IPv4</div>
            <div class="setting-desc">If tracks often fail to play, try Always.</div>
          </div>
          <div class="seg-grid three" role="radiogroup" aria-label="IPv4" onKeyDown={arrowChoice(IPV4_MODES, s.ipv4, (m) => updateSettings({ ipv4: m }))}>
            {IPV4_MODES.map((m) => (
              <button
                key={m}
                role="radio"
                aria-checked={s.ipv4 === m}
                tabIndex={s.ipv4 === m ? 0 : -1}
                data-value={m}
                class={s.ipv4 === m ? 'on' : ''}
                onClick={() => updateSettings({ ipv4: m })}
                data-testid={`ipv4-${m}`}
              >
                {IPV4_LABELS[m]}
              </button>
            ))}
          </div>
        </div>
        <NetStatusLine />
      </section>

      <Updates />

      <section class="card prose" data-testid="about">
        <h2 class="card-title">About</h2>
        <p>
          <b>CyberJuke</b> v{__APP_VERSION__} is an <b>unofficial</b> player for the{' '}
          <A href="https://beta.cyberspace.online/jukebox">Cyberspace Jukebox</A>, not made or endorsed by Cyberspace.
        </p>
        {/* The rest folds away, as Licenses does: what it reads and plays, then who made it possible. */}
        <details data-testid="about-how">
          <summary>How it works</summary>
          <p>
            <b>Data:</b> public posts with music, read as the site shows them. Nothing is posted. Signing in adds
            members-only tracks.
          </p>
          <p>
            <b>Audio:</b> streamed from where each poster linked it, so some tracks may be skipped.
          </p>
          <p>
            <b>Global:</b> Global search and artist pages look beyond the Jukebox. What they find is never added to it.
          </p>
        </details>
        <details data-testid="about-credits">
          <summary>Credits</summary>
          <p>
            Cyberspace and <A href="https://beta.cyberspace.online/genghis_khan">@genghis_khan</A> for the Jukebox and
            its look, and everyone who shares music.
          </p>
          <p>
            <A href="https://github.com/TeamNewPipe/NewPipeExtractor">NewPipeExtractor</A> (GPL-3.0) for playback and
            Global search.
          </p>
          <p data-testid="about-signal">
            <A href="https://github.com/hyphen8d/signal">SIGNAL by hyphen8d (MIT)</A>: the stations Cyberspace's Jukebox
            plays as Signal Radio, bundled with the app.
          </p>
          <p data-testid="about-metrolist">
            <A href="https://github.com/MetrolistGroup/Metrolist">Metrolist</A> (GPL-3.0): the player's queue model, with its
            shuffle and Undo.
          </p>
          <p data-testid="about-musicbrainz">
            <A href="https://musicbrainz.org">MusicBrainz</A> and <A href="https://listenbrainz.org">ListenBrainz</A> (CC0): artist
            names that contain a comma, bundled with the app.
          </p>
        </details>
      </section>

      <section class="card prose" data-testid="support">
        <h2 class="card-title">Support</h2>
        <p>CyberJuke is free, with no ads. If you enjoy it, you can buy me a coffee on Ko-fi.</p>
        <button class="btn primary support-btn" onClick={() => openExternal(KOFI_URL)} data-testid="support-coffee">
          <Icon name="coffee" size={20} /> Buy me a coffee
        </button>
      </section>

      <section class="card prose" data-testid="licenses">
        <h2 class="card-title">Licenses</h2>
        <details>
          <summary>CyberJuke: GPL-3.0</summary>
          <p>
            Copyright © 2026 IamAndelib. This program is free software: you can redistribute it and/or modify it under
            the terms of the GNU General Public License, version 3, as published by the Free Software Foundation. It
            is distributed WITHOUT ANY WARRANTY. See <A href="https://www.gnu.org/licenses/gpl-3.0.html">gnu.org/licenses/gpl-3.0</A>.
          </p>
        </details>
        <details>
          <summary>Fonts: SIL Open Font License 1.1</summary>
          <p>
            <b>JetBrains Mono</b>, Copyright 2020 The JetBrains Mono Project Authors.
            <br />
            <b>Departure Mono</b>, Copyright 2022–2024 Helena Zhang.
            <br />
            Both are used under the SIL Open Font License 1.1; full text in <code>fonts/OFL.txt</code> and at{' '}
            <A href="https://openfontlicense.org">openfontlicense.org</A>.
          </p>
        </details>
        <details>
          <summary>Libraries</summary>
          <p data-testid="libraries">
            NewPipeExtractor (GPL-3.0); AndroidX Media3 and other AndroidX libraries, OkHttp, Okio, Kotlin,
            kotlinx.coroutines, Guava, nanojson and Apache Cordova (Apache-2.0); Preact, @preact/signals, Capacitor, the
            Ionic filesystem library, jsoup and the Signal Radio stations by hyphen8d (MIT); Rhino (MPL-2.0); Protocol Buffers and JSR 305 (BSD-3-Clause);
            desugar_jdk_libs (GPL-2.0 with the Classpath Exception); MusicBrainz and ListenBrainz data (CC0).
          </p>
        </details>
        <LicenseTexts />
      </section>

      <section class="card prose" data-testid="source-code">
        <h2 class="card-title">Source code</h2>
        <p>CyberJuke is free software. The code, issues and every release are on GitHub:</p>
        <p data-testid="source-repo">
          <A href={REPO_URL}>github.com/IamAndelib/CyberJuke</A>
        </p>
        <p data-testid="source-releases">
          <A href={`${RELEASES_URL}/latest`}>Latest release</A>
        </p>
      </section>
    </Screen>
  );
}
