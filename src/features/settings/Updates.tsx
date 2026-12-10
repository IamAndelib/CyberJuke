/** Settings → Updates: the check for a new release on GitHub, and the banner when one is out. */
import { settings, updateSettings } from '../../stores/library';
import { app, checkFailed, checkForUpdates, checking, installUnknown, lastCheck, updateAvailable } from '../../stores/updates';
import { openExternal } from '../../ui/links';
import { Toggle } from '../../ui/components/Toggle';

/** "Checked 9 Oct, 14:02": a date and time, which stay true however long the card shows. */
function checkedText(at: number): string {
  const d = new Date(at);
  return `Checked ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

/** A newer release is out: at the top of Settings (Home's Settings button shows a dot meanwhile). */
export function UpdateBanner() {
  const r = updateAvailable.value;
  if (!r) return null;
  return (
    <section class="card update-banner" role="status" data-testid="update-banner">
      <div class="setting">
        <div class="setting-text">
          <div class="setting-name">CyberJuke v{r.version} is available</div>
          <div class="setting-desc">You have v{app.value.version}.</div>
        </div>
        <button class="btn primary" onClick={() => openExternal(r.url)} data-testid="update-download">
          Download
        </button>
      </div>
    </section>
  );
}

/** Settings → Updates: check by itself (daily at most), or now. F-Droid installs: F-Droid's job. */
export function Updates() {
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

