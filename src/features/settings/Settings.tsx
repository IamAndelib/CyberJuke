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
import { useEffect, useState } from 'preact/hooks';
import { player } from '../../player';
import { clearListeningCache } from '../../player/listeningCache';
import { block, netStatusText } from '../../stores/block';
import { RELEASES_URL, REPO_URL } from '../../data/model';
import { toast } from '../../stores/toast';
import { Screen } from '../../ui/components/Screen';
import { Icon } from '../../ui/icons';
import { openExternal } from '../../ui/links';
import { SegChoice } from '../../ui/components/SegChoice';
import { askConfirm, closeSettings, usePageActive } from '../../ui/nav';
import { BackButton } from '../../ui/components/BackButton';
import { Toggle } from '../../ui/components/Toggle';
import { isSignedIn } from '../../data/auth';
import { localAvailable, type LocalFolder } from '../../data/local';
import { addFolder, localFolderList, localScan, removeFolder, turnOff, turnOn } from '../../stores/local';
import { plural } from '../../core/text';

import { A } from './A';
import { Account } from './Account';
import { UpdateBanner, Updates } from './Updates';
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
      body: 'CyberJuke forgets your folders. Your files stay.',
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
  auto: 'Adapts to your connection.',
  high: 'Always the best audio.',
  low: 'Uses the least data.',
};

const CROSSFADE_LABELS: Record<CrossfadeMs, string> = { 0: 'Off', 3000: '3 s', 6000: '6 s', 10000: '10 s' };

/** The maintainer's Ko-fi page (Support's button; README's Support, the repository's Sponsor button). */
const KOFI_URL = 'https://ko-fi.com/iamandelib';

/** "Check for new tracks": how often Home asks whether anything new was posted. */
function CheckEverySetting() {
  const cur = settings.value.checkEvery;
  return (
    <div class="setting stack">
      <div class="setting-text">
        <div class="setting-name" id="check-every-label">
          Check for new tracks
        </div>
        <div class="setting-desc">Shows a button on Home when new tracks are posted.</div>
      </div>
      <SegChoice
        options={CHECK_EVERY_OPTIONS}
        value={cur}
        onChange={(v) => updateSettings({ checkEvery: v })}
        text={(v) => CHECK_EVERY_LABELS[v]}
        testid="check-every"
        groupTestid="check-every"
        wide={(v) => v === 0}
        labelledBy="check-every-label"
      />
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
  // M3: it asks first.
  const clear = () =>
    askConfirm({
      title: 'Clear audio cache?',
      body: 'The audio kept for recently played tracks goes. Recently played and saved liked tracks stay.',
      confirm: 'Clear cache',
      run: () =>
        clearListeningCache().then(
          () => void toast('Audio cache cleared'),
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
      <SegChoice
        options={CACHE_SIZES}
        value={cur}
        onChange={(mb) => updateSettings({ cacheMb: mb })}
        text={(mb) => `${mb} MB`}
        testid="cache"
        three
        labelledBy="cache-label"
        describedBy="cache-desc"
      />
      <button class="btn" onClick={clear} data-testid="cache-clear">
        Clear cache
      </button>
    </div>
  );
}

/** "Crossfade": Off, or how long the end of a track blends into the next (on the phone). */
function CrossfadeSetting() {
  const cur = settings.value.crossfadeMs;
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
      <SegChoice
        options={CROSSFADES}
        value={cur}
        onChange={(ms) => updateSettings({ crossfadeMs: ms })}
        text={(ms) => CROSSFADE_LABELS[ms]}
        testid="crossfade"
        labelledBy="crossfade-label"
        describedBy="crossfade-desc"
      />
    </div>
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
/** What each IPv4 choice does, as Audio quality's say (no IPv6: plain words). */
const IPV4_DESCS: Record<Ipv4Mode, string> = {
  auto: 'Switches to IPv4 by itself when tracks fail to play.',
  always: 'Always uses IPv4. Try it if tracks often fail to play.',
  off: 'Never switches to IPv4, even when tracks fail.',
};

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

export function Settings() {
  const s = settings.value;
  return (
    <Screen
      testid="screen-settings"
      title="Settings"
      subtitle={`CyberJuke v${__APP_VERSION__}`}
      scrollKey="settings"
      backToTop={false}
      left={<BackButton testid="settings-back" onBack={closeSettings} />}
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
        <div class="setting">
          <div class="setting-text">
            <div class="setting-name">Soft colours</div>
            <div class="setting-desc" id="soft-desc">
              Calmer colours, same theme.
            </div>
          </div>
          <Toggle on={s.softColours} onChange={(v) => updateSettings({ softColours: v })} label="Soft colours" describedBy="soft-desc" testid="soft-toggle" />
        </div>
        <div class="setting">
          <div class="setting-text">
            <div class="setting-name">Match app icon to theme</div>
            <div class="setting-desc" id="icon-desc" data-testid="icon-desc">
              Changes when you leave the app with nothing playing.
            </div>
          </div>
          <Toggle
            on={s.matchIcon}
            onChange={(v) => updateSettings({ matchIcon: v })}
            label="Match app icon to theme"
            describedBy="icon-desc"
            testid="icon-toggle"
          />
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
          <SegChoice
            options={QUALITIES}
            value={s.quality}
            onChange={(q) => updateSettings({ quality: q })}
            text={(q) => QUALITY_LABELS[q]}
            testid="quality"
            three
            label="Audio quality"
            describedBy="quality-desc"
          />
        </div>
        <div class="setting">
          <div class="setting-text">
            <div class="setting-name">Autoplay</div>
            <div class="setting-desc" id="autoplay-desc">
              When a list or a track ends, similar tracks keep playing.
            </div>
          </div>
          <Toggle on={s.autoplay} onChange={(v) => updateSettings({ autoplay: v })} label="Autoplay" describedBy="autoplay-desc" testid="autoplay-toggle" />
        </div>
        <div class="setting">
          <div class="setting-text">
            <div class="setting-name">Gapless playback</div>
            <div class="setting-desc" id="gapless-desc">
              {/* What you get, each way: with a crossfade set, whether an album's tracks are faded; without, whether the next track loads only once one ends. */}
              {s.crossfadeMs > 0
                ? s.gapless
                  ? "An album's tracks run on, without a crossfade."
                  : "An album's tracks crossfade too."
                : s.gapless
                  ? 'Tracks follow each other without a pause.'
                  : 'A short pause while the next track loads.'}
            </div>
          </div>
          <Toggle on={s.gapless} onChange={(v) => updateSettings({ gapless: v })} label="Gapless playback" describedBy="gapless-desc" testid="gapless-toggle" />
        </div>
        <CrossfadeSetting />
        <div class="setting">
          <div class="setting-text">
            <div class="setting-name">Normalise volume</div>
            <div class="setting-desc" id="normalise-desc">
              Tracks play at an even volume. MP3s stay as they are.
            </div>
          </div>
          <Toggle
            on={s.normalise}
            onChange={(v) => updateSettings({ normalise: v })}
            label="Normalise volume"
            describedBy="normalise-desc"
            testid="normalise-toggle"
          />
        </div>
      </section>

      <section class="card">
        <h2 class="card-title">Content</h2>
        <div class="setting">
          <div class="setting-text">
            <div class="setting-name">Show NSFW tracks</div>
            <div class="setting-desc" id="nsfw-desc">
              Off: tracks marked NSFW stay hidden.
            </div>
          </div>
          <Toggle on={s.showNsfw} onChange={(v) => updateSettings({ showNsfw: v })} label="Show NSFW tracks" describedBy="nsfw-desc" testid="nsfw-toggle" />
        </div>
        {isSignedIn.value && <CheckEverySetting />}
      </section>

      {localAvailable() && <LocalMusicSetting />}

      <section class="card">
        <h2 class="card-title">Storage</h2>
        <ListeningCacheSetting />
        <div class="setting">
          <div class="setting-text">
            <div class="setting-name">Save liked tracks on mobile data</div>
            <div class="setting-desc" id="mobile-data-desc">
              Liked tracks save to play offline. Off: on Wi-Fi only.
            </div>
          </div>
          <Toggle
            on={s.downloadOnMobileData}
            onChange={(v) => updateSettings({ downloadOnMobileData: v })}
            label="Save liked tracks on mobile data"
            describedBy="mobile-data-desc"
            testid="mobile-data-toggle"
          />
        </div>
      </section>

      <section class="card">
        <h2 class="card-title">Network</h2>
        <div class="setting stack">
          <div class="setting-text">
            <div class="setting-name">IPv4</div>
            <div class="setting-desc">{IPV4_DESCS[s.ipv4]}</div>
          </div>
          <SegChoice
            options={IPV4_MODES}
            value={s.ipv4}
            onChange={(m) => updateSettings({ ipv4: m })}
            text={(m) => IPV4_LABELS[m]}
            testid="ipv4"
            three
            label="IPv4"
          />
        </div>
        <NetStatusLine />
      </section>

      <Updates />

      <section class="card prose" data-testid="about">
        <h2 class="card-title">About</h2>
        <p>
          <b>CyberJuke</b> v{__APP_VERSION__} is an <b>unofficial</b> player for the <A href="https://beta.cyberspace.online/jukebox">Cyberspace Jukebox</A>,
          not made or endorsed by Cyberspace.
        </p>
        {/* The rest folds away, as Licenses does: what it reads and plays, then who made it possible. */}
        <details data-testid="about-how">
          <summary>How it works</summary>
          <p>
            <b>Data:</b> posts with music, read from Cyberspace with your account. Nothing is posted.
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
            Cyberspace and <A href="https://beta.cyberspace.online/genghis_khan">@genghis_khan</A> for the Jukebox and its look, and everyone who shares music.
          </p>
          <p>
            <b>Playback, Global:</b> <A href="https://github.com/TeamNewPipe/NewPipeExtractor">NewPipeExtractor</A>
          </p>
          <p>
            <b>Player design:</b> <A href="https://github.com/MetrolistGroup/Metrolist">Metrolist</A>,{' '}
            <A href="https://github.com/z-huang/InnerTune">InnerTune</A>
          </p>
          <p data-testid="about-signal">
            <b>Radio stations:</b> <A href="https://github.com/hyphen8d/signal">SIGNAL by hyphen8d</A>
          </p>
          <p>
            <b>Lyrics:</b> <A href="https://lrclib.net">LRCLIB</A>, LyricFind
          </p>
          <p>
            <b>Jukebox MP3s:</b> <A href="https://latex.gg">latex.gg</A>
          </p>
          <p data-testid="about-musicbrainz">
            <b>Artist names:</b> <A href="https://musicbrainz.org">MusicBrainz</A>, <A href="https://listenbrainz.org">ListenBrainz</A>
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
            Copyright © 2026 IamAndelib. This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public
            License, version 3, as published by the Free Software Foundation. It is distributed WITHOUT ANY WARRANTY. See{' '}
            <A href="https://www.gnu.org/licenses/gpl-3.0.html">gnu.org/licenses/gpl-3.0</A>.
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
            NewPipeExtractor (GPL-3.0); AndroidX Media3 and other AndroidX libraries, OkHttp, Okio, Kotlin, kotlinx.coroutines, Guava, nanojson and Apache
            Cordova (Apache-2.0); Preact, @preact/signals, Capacitor, jsoup and the Signal Radio stations by hyphen8d (MIT); Rhino (MPL-2.0); Protocol Buffers
            and JSR 305 (BSD-3-Clause); desugar_jdk_libs (GPL-2.0 with the Classpath Exception); MusicBrainz and ListenBrainz data (CC0).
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
