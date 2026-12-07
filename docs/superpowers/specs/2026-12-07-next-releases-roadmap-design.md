# Next releases: theme splash and icon, widget, backup, then offline mode

Status: approved in Q&A with the maintainer on 2026-12-07 (decisions marked **Decided**). Calls marked
**Builder's call** are left to whoever builds the milestone; **My call** marks choices Claude made
that the maintainer can still overturn.

## Why

The app's fundamentals work (1.5.3). The maintainer now wants the polish and features held back until
that foundation was solid: the app should look like itself from the first frame (splash, icon),
reach the home screen (widget), and never lose what a person built up when they move phones or
reinstall (backup). Later, the app should be able to be just a simple local player (offline mode).

Principles that bind every milestone ([CLAUDE.md](../../../CLAUDE.md), the maintainer's standing
rules): predictable with no hidden rules; never stuck, confused or frustrated; follow proven players
rather than invent; the fewest clear lines; instant (no screen or list animations); retro look kept;
privacy invariants kept; one change at a time, each finished, verified and merged before the next.

## Goals

1. **Splash follows the theme** (Android 12+): the launch screen shows the current theme's background
   and the jukebox in the theme's colours.
2. **App icon can follow the theme**: an opt-in setting.
3. **Home-screen widget** in CyberJuke's retro style, resizable.
4. **Backup file**: pick what goes in, back up by hand or automatically, restore on a new phone or
   after a reinstall.
5. **Later: offline-only mode**: one switch turns CyberJuke into a simple local music player,
   structured like Gramophone, in CyberJuke's own look.

## Non-goals

- Splash per theme on Android 7–11: Android gives no way (the splash there comes from the manifest
  theme; an activity-alias can't carry its own theme). It stays black there.
- Backing up the sign-in, local-folder access or saved offline audio: none can move (see Backup).
- Cloud sync, accounts, or a server for backups.
- Encrypted backup files in v1 (the file holds no secrets; see Backup).
- A widget configuration screen; per-widget themes.

## Anti-goals (would be a failure even if it "works")

- The icon changing by surprise, or the app closing without the person having asked for it.
- A backup that carries members-only Jukebox songs, a login token or anything that identifies an
  account to wherever the file is saved.
- A restore that silently throws away what is already on the phone.
- A widget that drains the battery (a ticking progress bar) or looks like a generic Material widget.
- Offline mode that still makes any network request.

## Constraints

- minSdk 24, target/compile 36. Kotlin native side is verified only on CI (no Android SDK locally).
- F-Droid: reproducible builds, no Play Services, no non-free deps, no build-time variation.
- Privacy invariants (CLAUDE.md): logs carry place and error only (never file names, track ids,
  queries); backup rules (`data_extraction_rules.xml`, `full_backup_content.xml`) unchanged and in
  sync; README privacy and network tables updated whenever a data flow changes.
- `src/player/native.ts` is a contract: change both sides together.
- Naming: never "YouTube Music" in UI text.
- Every user-visible change gets a CHANGELOG line; every confirmed bug a failing-first test.
- Visual changes go on the maintainer's phone (a Preview) before merging.

---

## 1. Splash and app icon follow the theme

### Today

- `styles.xml` `AppTheme.NoActionBarLaunch` (parent `Theme.SplashScreen`): black background,
  `@drawable/ic_splash` (the pixel jukebox, 3 colour layers on black). `MainActivity` calls
  `SplashScreen.installSplashScreen` and keeps it until the page's first screen (`ThemeWindow`,
  at most 1.5 s).
- The page sends the theme's background colour to native (`JukePlayer.setThemeBackground`,
  `src/app/windowChrome.ts` → `ThemeWindow.save`), used for the window before the page draws.
- One launcher icon (adaptive: black background + `ic_launcher_foreground` PNGs), no monochrome
  layer. The launcher intent filter is on `.MainActivity`; the media notification's
  `sessionActivity` opens `MainActivity` by class (`PlaybackService.kt`).

### Decided

- **Artwork:** the same pixel jukebox in every theme, recoloured: its three layers map to the
  theme's `--color-fg` (ink, today `#EFE5C0`), `--color-fg-dim` (today `#A89984`) and
  `--color-accent` (today `#E8A040`), on `--color-bg`. Dark keeps today's icon exactly. Approved from
  mockups of all 8 themes.
- **Splash** follows the theme automatically (Android 12+).
- **Icon** follows the theme only with an opt-in setting **"Match app icon to theme"**, off by
  default. The setting says the app closes when the icon changes. **A pending change is applied
  only when the person has left the app and nothing is playing** (stopped or paused), never while
  they're in it and never interrupting music. So the icon may update a while after the theme
  changes.
- Add the Android 13+ **monochrome** (themed icon) layer regardless.

### Approaches considered

| | Splash | Icon |
|---|---|---|
| Chosen | One splash style per theme + platform `getSplashScreen().setSplashScreenTheme()` (API 31; Signal does this) | `<activity-alias>` per theme switched with `setComponentEnabledSetting(…, DONT_KILL_APP)` (Signal, Telegram, Fossify), opt-in |
| Rejected | Recolouring at runtime: not possible, the splash is drawn by the system before the app runs | Always following the theme: side effects (app closes; some launchers move or briefly lose the icon) without the person choosing them |
| Rejected | | A free icon picker (Signal-style): same side effects, not what was asked |

### Design

- **Theme bridge (contract change):** replace `setThemeBackground({ color })` with one call that
  carries the theme id and its palette, e.g. `setTheme({ id, bg, fg, dim, accent })` (both sides
  together). Native saves all of it (extends `ThemeWindow`'s prefs). The splash, the icon and the
  widget all read this one saved palette. **Builder's call:** exact name and shape.
- **Splash:** eight styles `AppTheme.Splash.<id>` (`dark`, `light`, `c64`, `vt320`, `matrix`,
  `crypt`, `bubblegum`, `brutalist`), each a child of the launch style overriding only
  `windowSplashScreenBackground` and `windowSplashScreenAnimatedIcon`. **Their names never change**
  (the system persists the choice by name). On a theme change and once in `onCreate` (repair), API
  31+: `getSplashScreen().setSplashScreenTheme(style)`. Takes effect from the next launch.
- **Icon:**
  - The pending icon is saved when the theme or the setting changes; it is applied at the first
    moment the app is in the background with playback stopped or paused (e.g. on pause/stop while
    backgrounded, or when the task is removed).
  - Rename the launcher activity class (e.g. `AppActivity`) without a launcher filter, and add nine
    aliases: `.MainActivity` (the default, Dark, so existing home-screen icons and anything that
    names `.MainActivity` keep working) and one per other theme. Notification and internal intents
    target the class.
  - Switching: enable the new alias first, then disable the others (Telegram's order), and repair
    if none is enabled.
  - Turning the setting off returns to `.MainActivity`.
- **Artwork generation:** extend `media/brand/make_icon.py` to emit, per theme, the splash vector
  (like `ic_splash.xml`) and the adaptive foreground (vector, so 8 sets cost almost nothing) from the
  palette in `src/styles/themes.css`, plus the monochrome layer. Generated files are committed; a
  test fails if they drift from the CSS palette. **Dark is exempt and stays pixel-identical to
  today's icon** (its accent `#E8A040` is a hair off Dark's CSS `#e0a044`; my call). **Builder's
  call:** the check's form.

### Milestones (one PR each)

- **A1 Artwork + monochrome.** Generator emits the 8 splash vectors, 8 adaptive foregrounds and the
  monochrome layer; launcher icon gains `<monochrome>`. Check: drift test; Preview on the phone
  (themed icons on). User-visible: themed icons on Android 13+.
- **A2 Splash follows the theme.** Theme bridge carries id + palette; 8 splash styles;
  `setSplashScreenTheme`. Tests: JVM test for id → style mapping (unknown id → Dark); web unit test
  that the palette sent matches the theme. Phone: switch themes, relaunch.
- **A3 Icon setting.** Aliases, the opt-in setting with its note, the pending switch (background and
  nothing playing), repair. Tests: JVM tests for the alias choice, "may switch now" (background +
  not playing) and the enable-before-disable order; e2e for the setting. Phone:
  Samsung One UI launcher, check the home-screen icon survives and the notification still opens
  the app. Highest risk in this release: if One UI misbehaves, stop and ask the maintainer.

Release: **1.6.0** after A1–A3.

---

## 2. Home-screen widget

### Decided (from mockups)

- **Look:** the "jukebox panel" (cover art on the left, title, artist, chunky bordered buttons)
  with the "terminal" ASCII progress bar `[██████░░░░] 1:42`:
  - The bar **fills the whole width** (the app sizes it to the widget; no gap after the time).
  - On 4×2 the cover art is **vertically centred**.
- **Sizes**, one resizable widget that switches layout by itself:
  - **2×1:** art + controls.
  - **4×1:** art, title, artist, controls.
  - **4×2 (default):** art, title, artist, bar, controls.
  - **2×2 to 3×3:** big art with title, bar and controls under it.
  - **Nothing playing** (any size): "NOTHING PLAYING" and `[ ▶ OPEN CYBERJUKE ]`, only when there
    is no last song at all (fresh install, or the last session was cleared).
  - **Player stopped** (service gone: app closed a while, phone restarted): **the last song, paused**,
    with ▶. Tapping ▶ opens the app ready to play it, like most music players.
- Follows the app theme (the saved palette). Tapping art or title opens the app.

### Approaches considered

- **Chosen: plain RemoteViews in Kotlin.** Same as Auxio and Metrolist; no new dependencies.
- **Rejected: Jetpack Glance.** It brings in Compose runtime, WorkManager and DataStore plus the
  Compose compiler, and still renders RemoteViews (same limits).
- **Rejected: a MediaController in the widget.** The proven players push state from their playback
  service instead.

### Design

- `AppWidgetProvider` + `appwidget-provider` info:
  - `targetCellWidth/Height` 4×2, with `minWidth/minHeight` fallbacks;
  - `resizeMode="horizontal|vertical"`;
  - `description`;
  - `previewLayout` (12+) and `previewImage` (≤11);
  - `widgetFeatures="reconfigurable|configuration_optional"`;
  - root `@android:id/background`.
- Layouts per size: on Android 12+, `RemoteViews(Map<SizeF, RemoteViews>)`; on 11 and lower, picked
  from `OPTION_APPWIDGET_MIN/MAX_*`.
- **State:** `PlaybackService`'s player listener pushes title, artist, playing, position and duration
  to the widget (no polling). Full `updateAppWidget` when the art changes.
- **Commands:** Media3 `PlaybackPendingIntentBuilder` (Media3 1.10+, we're on 1.11.1) for
  play/pause, previous and next.
- **When the service isn't running**, the widget keeps showing the last song, paused, from a small
  saved widget state (title, artist, art reference) that survives process death and reboots, and is
  cleared when the last session is cleared (e.g. sign-out removing a members-only song, or no last
  song). ▶ opens the app ready to play it. **My call:** starting playback straight from the widget
  (`onPlaybackResumption` and a media-button receiver) is a separate, later improvement.
- **Bar:** text built from the widget's width in characters, redrawn about every 10 s only while
  playing, with the screen on and a widget present (Metrolist's rule). Never every second.
- **Art:** at most ~240 px, `RGB_565`, one shared bitmap across layouts (`asShared()` on 13+). Stay
  under the memory cap of 6 × screen pixels, which becomes a crash at target 37.
- **Lettering:** RemoteViews can't reliably use `res/font`.
  - The **title** is drawn in Departure Mono as a small bitmap, with a `contentDescription` for
    TalkBack.
  - Other text uses the system `monospace`.
  - **Builder's call:** fall back to `monospace` everywhere if the bitmap blurs or ignores font scale
    on the phone.
- **Square corners:** Android 12+ launchers round widget corners (up to the system radius). Accepted.

### Milestones

- **B1 Skeleton.** Provider, info, the "nothing playing" layout opening the app, picker preview.
  Phone: add, resize, remove.
- **B2 Now playing + controls.** Service pushes state; buttons via `PlaybackPendingIntentBuilder`;
  4×2 text-only first; the saved last-song state for when the player has stopped. JVM tests for the
  state → view model mapping (pure), including stopped → last song paused and none → nothing
  playing. Phone: close the app, wait, restart the phone.
- **B3 Sizes.** The 2×1, 4×1 and square layouts; size mapping on 12+ and ≤11. JVM test for size →
  layout choice. Phone: resize through every size.
- **B4 Art and bar.** Cover art (memory caps), the width-filling ASCII bar and its 10 s rule. JVM
  test for the bar text (width → characters, never a gap). Phone: battery check (no wakeups while
  paused or screen off).
- **B5 Theme + lettering.** Palette from the saved theme (from A2), re-render on theme change,
  bitmap title. Phone: all 8 themes.

Release: **1.7.0** after B1–B5.

---

## 3. Backup and restore

### Today

User data, and where it lives:

| Data | Where |
|---|---|
| Settings, favourite genres and artists, recent searches, sort prefs, artist channels | Capacitor Preferences |
| Playlists, liked, history, members-kept | `files/cyberjuke/*.json` |
| Local folders, saved offline audio, the audio cache | `no_backup/` |
| Login token | Keystore-encrypted |

Android's own backup excludes playlists, liked and history because they can hold members-only
tracks (`track.membersOnly`), so a reinstall loses them today.

### Decided

- **Members-only songs are always left out** of backup files: they're removed from liked, history
  and playlists in the file, and `members-kept` is never included. A member's members-only likes
  don't move to a new phone; that's accepted.
- **Restore merges.**
  - Likes and history are combined, with no duplicates; so are favourite genres and artists, and
    recent searches (my call: things you build up are combined, never replaced).
  - Playlists matched by name get the missing songs; others are added.
  - Settings proper (theme, player options, sort prefs) are replaced.
  - Nothing already on the phone is lost.

### My calls (the maintainer saw them and didn't object)

- **Parts you can tick:** Settings (including favourite genres and artists), Playlists, Liked songs,
  Recently played, Recent searches. All are ticked by default.
- **Never in the file:** the sign-in, local-folder access, saved offline audio. After a restore, a
  short note lists what to redo: sign in, re-pick music folders, re-save offline songs.
- **Automatic backup:**
  - Off until turned on. You pick a folder and choose daily or weekly; the newest 3 are kept.
  - Settings shows "Last backup: …". A failure is shown **in the app** (on that line, and a message
    the next time the app opens), not as a system notification: that would need the
    POST_NOTIFICATIONS permission and a prompt, and automatic backups only run while the app is in
    use anyway.
- **One readable JSON file,** named with the date, e.g. `cyberjuke-backup-2026-12-07.json`.
- **No encryption in v1:** the file holds no secrets.
- **After a reinstall,** Restore asks you to pick the file. Android revokes folder access on
  uninstall, so no app can find old backups by itself.

### Approaches considered

- **Format.** Chosen: plain versioned JSON (like Seal and Aegis's plain vault), easy to validate.
  Rejected:
  - a zip of raw files (Metrolist, NewPipe): it would carry members-only items and internal state;
  - protobuf (Mihon): needs a dependency and isn't readable.
- **Automatic backups: where they run (my call).**
  - **Chosen:** the app writes a due backup itself, when it starts and when you leave it. Data only
    changes while the app is used, so nothing is missed. It needs no background job, and the backup
    is built by the same web code as a manual one, so members-only stripping lives in one place.
  - **Rejected:** WorkManager like Mihon. A background job can't run the web layer, so the format and
    the stripping would have to be duplicated in Kotlin, plus a new dependency.
- **Where automatic backups go.** Chosen: a folder the person picks (SAF tree, persisted grant), as
  Mihon and Aegis do. Rejected: `filesDir` (Metrolist), because it's deleted on uninstall, exactly
  when the backup is needed.

### Design

- **Format:**
  - `{ "format": 1, "app": "1.8.0", "created": "<ISO>", "parts": [...], ... }`, with one key per part.
  - Tracks are stored as the same objects the app stores, members-only ones removed.
  - `localFolders` holds folder names only, as a reminder to re-pick.
- **Rules:**
  - Reject a newer `format` with a clear message; migrate older ones.
  - Validate types and sizes; never `eval`.
  - Logs never name the file or its contents.
- **Code:**
  - `src/data/backup.ts`: pure build, validate, migrate and merge, unit-tested.
  - A small native plugin (or `JukeLocal`): create a document, open a document, pick a tree, and
    write or prune files in that tree. **Builder's call** on which.
- **UI:**
  - Settings → **Backup**: **Back up now** (tick boxes, then save as), **Restore** (pick a file, show
    what it holds as tick boxes, then merge), and **Automatic backup** (folder, how often, last
    backup).
  - No new screens beyond what's needed.
- **Docs:** README privacy table gets a row "Backup file: where you save it; never members-only
  tracks or the login".

### Milestones

- **C1 Build.** `backup.ts` builds the file from the stores for the chosen parts. Unit tests:
  - members-only tracks are absent from every part;
  - `members-kept` and tokens are never present;
  - the `format` field is set.
- **C2 Read + merge.** Validation, migration and merge rules. Unit tests:
  - merge never loses data (likes, history, favourites, searches combined; settings replaced);
  - playlists merge by name;
  - a newer format is refused;
  - malformed input is refused.
- **C3 Manual backup and restore.** The native document plugin, the Settings section, the
  after-restore note. e2e with the plugin stubbed. README privacy row and CHANGELOG. Phone: back up,
  clear the app's data (with the maintainer's OK), restore.
- **C4 Automatic backup.** Folder pick, how often, keep 3, run at start and when leaving the app,
  last-backup line, failure shown in the app (no new permission). Unit test for "is a backup due"
  and pruning; e2e. Phone.

Release: **1.8.0** after C1–C4.

---

## 4. Later: offline-only mode (Gramophone's structure)

Only an outline. Its design questions are asked when it starts:
- tab order;
- whether Folders is in the first version;
- what happens to Jukebox likes and playlists mixing Jukebox songs;
- the switch's wording.

### Reference

Gramophone (GPL-3.0-or-later, same as ours; we follow its structure, not its look):
- One screen of swipeable tabs: Songs, Albums, Artists, Genres, Dates, Folders, Filesystem,
  Playlists. Tabs can be reordered and hidden.
- One sort and layout menu per list.
- Search filters the whole library.
- A mini player expands to the full player, and the queue is a sheet.

### What we have today

- Library › Local has Tracks, Albums and Artists (A–Z, newest, most songs; list or grid). Folders
  are scanned through a picker.
- Missing: genres (not read from tags), years view, folders view, album-artist toggle, more sort
  keys and reverse order, `.lrc` and embedded lyrics, M3U import and export, tab order.

### Minimal first version (proposal)

- One switch in Settings. The bottom bar becomes Songs · Albums · Artists · Playlists (playlists
  filtered to local songs). Search is local only.
- Hidden: Home and the Jukebox, Genres and Artists (Jukebox), Radio, Global, account, updates, the
  network settings, online lyrics and Autoplay.
- Guaranteed: no network request at all, with an e2e test that fails on any request. README privacy
  and network tables updated.

### Milestones (to be refined when it starts)

- **D1** The switch, with online features hidden and the no-request guarantee.
- **D2** The local-first bottom bar and screens.
- **D3** Folders view.
- **D4** Genres (read from tags) and Years.
- **D5** `.lrc` lyrics.
- **D6** M3U import and export.
- **D7** Tab order and hiding.

---

## How each milestone is worked

1. Its own `claude/*` branch and PR.
2. Read the files it touches first; follow the proven source named above.
3. Write the test first where there's logic; for native-only behaviour, the JVM test plus a Preview
   on the phone.
4. Before merging: `npm run check`, e2e for web changes, CI green, a CHANGELOG line if users see it,
   and the README tables if data flows change.
5. Visual milestones go on the phone first.
6. Merge, then start the next. A milestone that grows past one PR is split before going on.
