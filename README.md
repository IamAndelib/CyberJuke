<p align="center"><img src="media/brand/banner.png" alt="CyberJuke" width="640"></p>

<p align="center">
  <a href="https://github.com/IamAndelib/CyberJuke/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/IamAndelib/CyberJuke?label=release"></a>
  <a href="LICENSE"><img alt="License: GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-blue"></a>
  <a href="https://github.com/IamAndelib/CyberJuke/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/IamAndelib/CyberJuke/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Android 7.0+" src="https://img.shields.io/badge/Android-7.0%2B-3ddc84">
</p>

# CyberJuke

**The [Cyberspace](https://beta.cyberspace.online) Jukebox as a music-streaming app for Android.**

The Cyberspace Jukebox is where people on Cyberspace share the music they love, posted alongside what they write. It's a great way to find music you'd never have come across. CyberJuke turns it into a proper music app. It keeps Cyberspace's retro look and adds a music app's playback: a mini player, a Now Playing screen with Up next, autoplay of similar tracks, and playback that continues with the screen off.

> **Unofficial.** CyberJuke is a fan-made app. It is not made, endorsed or supported by Cyberspace or its creator.

**[Download the latest APK](https://github.com/IamAndelib/CyberJuke/releases/latest)**, or get it with [Obtainium](#with-obtainium-automatic-updates) or [F-Droid](#with-f-droid-automatic-updates) for automatic updates · Android 7.0 or newer · free and open source (GPL-3.0)

<p align="center">
  <a href="https://ko-fi.com/iamandelib"><img src="https://storage.ko-fi.com/cdn/kofi2.png?v=6" alt="Buy Me a Coffee at ko-fi.com" height="54"></a>
</p>

## Highlights

| | | |
|:-:|:-:|:-:|
| <img src="media/screenshots/home.png" width="230" alt="Home"><br>**Home**: the latest Jukebox posts, genre filters and Shuffle | <img src="media/screenshots/now-playing.png" width="230" alt="Now Playing"><br>**Now Playing**: big artwork, seek, shuffle, repeat, like | <img src="media/screenshots/up-next.png" width="230" alt="Up next"><br>**Up next**: what you queued, the list, then Autoplay |
| <img src="media/screenshots/lyrics.png" width="230" alt="Lyrics"><br>**Synced lyrics**: tap the artwork, in any language | <img src="media/screenshots/artist.png" width="230" alt="Artist page"><br>**Artist pages**: what people shared, then the discography | <img src="media/screenshots/genre.png" width="230" alt="Genre page"><br>**Genres**: every genre, with Play and Shuffle |
| <img src="media/screenshots/search.png" width="230" alt="Search"><br>**Search**: the whole Jukebox, typo-tolerant, or Global | <img src="media/screenshots/here-search.png" width="230" alt="Here search on the Genres tab"><br>**Here**: search just the page you're on | <img src="media/screenshots/library.png" width="230" alt="Library"><br>**Library**: liked tracks, playlists and recently played |
| <img src="media/screenshots/radio.png" width="230" alt="Signal Radio"><br>**Signal Radio**: hyphen8d's curated stations, played on and on | | |

## Features

- **Latest tracks** posted to the Jukebox, as an endless list, with a "new tracks" button when something new is posted.
- **Top picks**: the tracks people saved most on Cyberspace, in the past 30 days or all time.
- **Shuffle the Jukebox**: one tap for a random mix from the whole Jukebox, or from the genre picked on Home, that keeps going with more random picks for as long as you listen.
- **Signal Radio**: the Radio tab holds the curated stations Cyberspace's Jukebox plays as Signal Radio since its 4.0 update: hyphen8d's SIGNAL, in two bands. A station plays all its tracks in a shuffle, then another, for as long as you listen. A card at the top shows the station on air, and its **Scan** button tunes to a random one; **All | YM | ZM** picks the bands; and in Now Playing, **‹** and **›** hop to the station before or after on the dial.
- **Autoplay**: when a list such as an album or a playlist ends, similar tracks keep playing. They show in Up next after the list's tracks, under Autoplay. A Jukebox track leads to Jukebox tracks picked by artist, genre and what the same people share; a Global track leads to that track's radio. With Autoplay on, a track you tap on Home or in Search (not Here) keeps going with similar tracks; with it off, that track plays alone. A station or Shuffle the Jukebox keeps going with more of its own whatever the setting.
- **Search** every track on the Jukebox by title, artist or genre, with typo tolerance and recent searches; artists whose name matches show first. **Here** searches only the page you're on: a genre, an artist, an album, your library, every Signal Radio station's tracks, or the Genres and Artists lists themselves.
- **Genres** and **Artists**: browse everything shared on the Jukebox, A–Z or by popularity, and ★ your favourites to pin them to the top. An artist page puts what Cyberspace people shared first (the 5 newest, then [Show N more]), then the artist's top tracks, albums, live albums, EPs and singles from the artist's own page.
- **Global search** (optional): a separate Global mode for any track, album, artist or playlist beyond the Jukebox. Global tracks play, like and queue like any other, but never show up on Home, Genres, Top picks or Shuffle.
- **Sign in to Cyberspace** (optional): the Jukebox also shows the members-only shared tracks, marked `[members]`. See [Signing in](#signing-in).
- **Library**: liked tracks, recently played, your playlists and local music, stored on your phone, as a list or a grid of tiles.
- **Playlists**: make your own from any tracks (the Jukebox, Global, Signal Radio, your own files) with Add to playlist in a track's ⋯ menu, ≡+ on Now Playing, Save as playlist in Up next, or a whole album or playlist from its page's ⋯; play, reorder, rename and delete them in Library. An album's or playlist's ⋯ also adds all its tracks to the queue.
- **Local music** (optional): Settings → Local music plays the tracks in folders on your phone that you choose with Android's folder picker. CyberJuke reads those folders and nothing else (it needs no storage permission). They show under Library → Local as tracks, albums (grouped by album and album artist, in track order; tracks with no album tag make one Unknown album) and artists (their albums newest first; an untagged file named "Artist - Title" is read that way), play offline and can be liked; Local's + adds a folder, and pull down looks through the folders again.
- **Background playback**: the notification, lock screen and headset buttons all work (the notification has Shuffle and Repeat too), and playback keeps going with the screen off. Tapping the notification opens Now Playing.
- **Audio cache**: the music you play and the next track are kept on the phone (128, 256 or 512 MB, in Settings), so a sudden drop in the signal doesn't stop the music. Liked tracks are saved so they play offline, in a space of their own that doesn't count toward that size (saves stop while the phone has less than 1 GB free). A liked track you've played is copied there with no download; the rest are downloaded on Wi-Fi only (a network Android doesn't mark as metered: a phone's hotspot, and some VPNs, count as mobile data), unless you turn on **Save liked tracks on mobile data**; what you play is kept as it streams on any network, which costs no extra data. Liked says how many of its tracks play offline beside its count ("40 tracks (38 playable offline)"; only the 2,000 newest likes are saved) and fades the ones not saved yet, which still play online. CyberJuke is made for online listening: offline, only the liked tracks already saved play (Next and the end of a track skip to the next saved one), and a paused track resumes from what it has loaded.
- **Audio quality**: **Auto** (the default) plays the best quality the connection keeps up with, stepping down after stalls and back up once it's calm, only between tracks; **High** and **Low** stay put.
- **Crossfade** (optional): the end of a track blends into the next, over 3, 6 or 10 seconds (Settings → Crossfade).
- **Gapless playback** (on by default): the next track is readied while this one plays, so they follow without a pause. Off, it loads only when this one ends, so a skip costs little data.
- **Picks up where you left off**: the app opens on what you last played, paused at the same spot, even after Android stopped it.
- **Update notices** (off until you turn them on): Settings → Updates checks for a new release once a day (or when you tap Check now) and shows it in Settings with a download link. Installs from F-Droid update through F-Droid instead.
- **Now Playing**: seek, shuffle, repeat, like, synced lyrics, share and "Playing from …". Shuffle and Repeat work the way most music apps do: Shuffle puts the track playing first and mixes the rest, and off goes back to the list's order at that track; Repeat goes off → all → one on a list such as an album, and off ↔ one on a track tapped on Home or in Search (not Here), a station or Shuffle the Jukebox.
- **Up next**, below the player in Now Playing: the whole queue, as the major music apps show it. What you queued is on top, under Queued by you; then your list, whole, with the playing track marked in its row and the ones before and after it still there; then suggestions under Autoplay. Each row is movable by its handle (⋮⋮; when shuffled, only what you queued), removable and a tap away, and a tap further down plays that track where it is. A track's ⋯ menu has **Add to queue**: your tracks play right after the track playing, first in, first out, and each leaves the queue once it has played. They stay next when you tap another track or start something new.
- **"Posted by @user"** opens the original post on Cyberspace, so you can see what the poster wrote and reply.
- **Undo** for unlike, unfavourite, removing from Up next, closing the player, taking a track out of a playlist, deleting a playlist, removing a local folder, and clearing history, removing a recent search or clearing them all. Any message at the bottom can be swiped away, left or right; one with **Undo** stays while you scroll, until its time is up.
- **NSFW** posts are hidden unless you turn them on.
- **Made for thumbs**: scroll memory everywhere, back-to-top, an A–Z fast scroller, pull to refresh, long-press for a track's menu, swipe Now Playing down to close, and, while paused, swipe the mini player sideways to close the player. Holding a track, picking one up in Up next and scrubbing A–Z give a light touch cue, following your phone's Touch feedback setting.

## Themes

Eight Cyberspace themes, switchable any time in Settings:

<p align="center"><img src="media/themes/themes.png" width="720" alt="CyberJuke in the Dark, Light, C64, VT320, Matrix, Crypt, Bubblegum and Brutalist themes"></p>

## Install

Requires Android 7.0 (API 24) or newer. It asks for no permissions: the playback controls in the notification don't need one.

### With Obtainium (automatic updates)

<a href="https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22io.github.iamandelib.cyberjuke%22%2C%22url%22%3A%22https%3A%2F%2Fgithub.com%2FIamAndelib%2FCyberJuke%22%2C%22author%22%3A%22IamAndelib%22%2C%22name%22%3A%22CyberJuke%22%7D"><img src="media/brand/get-it-on-obtainium.png" alt="Get it on Obtainium" height="48"></a>

1. Install [Obtainium](https://github.com/ImranR98/Obtainium/releases/latest), a free app that installs apps from their release pages and keeps them updated.
2. On your phone, tap the button above: Obtainium opens with CyberJuke ready to add. Or, in Obtainium, open **Add app**, paste `https://github.com/IamAndelib/CyberJuke` and tap **Add**.

The button goes through Obtainium's website, which has its own analytics and ads; pasting the address doesn't.

Obtainium then installs CyberJuke and lets you know when a new release is out. It skips the Preview builds.

### With F-Droid (automatic updates)

CyberJuke has its own F-Droid repository, with the same APKs as the release page, updated with each release.

<img src="media/brand/fdroid-repo-qr.svg" alt="QR code of the repository's address" width="160">

1. Install an F-Droid app: [F-Droid](https://f-droid.org) or [Droid-ify](https://github.com/Droid-ify/client/releases/latest).
2. On your phone, open [the repository's page](https://iamandelib.github.io/CyberJuke/repo/) and tap **Add it to F-Droid**. Or, in the app, add a repository with this address, or scan the code above from another screen:

   ```
   https://iamandelib.github.io/CyberJuke/repo?fingerprint=e0ec1e388bbd39cc8c589bb0d02871f3d944675328c60ccc78fad727c612ec97
   ```

3. Find CyberJuke in the app and install it.

The fingerprint is how the app checks that the repository is really this one. The app then updates CyberJuke with each release, and CyberJuke's own update check stays off.

### From the release page

1. Download the latest `CyberJuke-<version>.apk` from [Releases](../../releases).
2. Optional: verify it (see [Verifying a release APK](#verifying-a-release-apk)).
3. Open the APK on your phone and allow installing from this source when Android asks.

Every way (Obtainium, the F-Droid repository, the release page and, once it's listed, the main F-Droid) installs the same APK, signed with the same key, so each one updates an install from the others.

CyberJuke is not on the Play Store and won't be (see [YouTube](#youtube)). It's [submitted to F-Droid](https://gitlab.com/fdroid/fdroiddata/-/merge_requests/51856) and waiting for review.

### Preview builds

The rolling [`preview`](../../releases/tag/preview) pre-release is a separate app, **CyberJuke Preview** (`io.github.iamandelib.cyberjuke.preview`), built from the latest `main`. It installs alongside CyberJuke and never shares its data: liked tracks, history, settings and sign-in are separate. It is signed with its own key, not the release key.

If you installed a preview from before October 2026 (named "CyberJuke", debug-signed), uninstall it. That build was signed with a key that was public in this repository, so if you signed in on it, change your Cyberspace password: that revokes any copied login token.

### Verifying a release APK

Each release has the APK and a `.sha256` file next to it.

```bash
sha256sum -c CyberJuke-<version>.apk.sha256
apksigner verify --print-certs CyberJuke-<version>.apk   # from the Android SDK build-tools
```

`apksigner` must report `Verified using v2 scheme (APK Signature Scheme v2): true` and the release certificate:

```
Signer #1 certificate SHA-256 digest: 1c007729638d095f68160456af0fb9799d75ba4682faf18ca520a5842bb5ce61
```

Releases are built by the `Release` workflow from a tagged commit with no caches and no install scripts, then signed in a separate job. The build is meant to be reproducible: building the tag yourself (see [Building](#building)) gives the same APK apart from the signature, which `apksigcopier compare` checks.

## How it works

| Part | What it does |
|---|---|
| **UI** | Preact and TypeScript (`src/`) in a [Capacitor](https://capacitorjs.com) WebView, in layers that only import downward: `app/` (boot, shell) → `features/` (one folder per screen) → `ui/` (shared components and hooks) → `player/` → `stores/` → `data/` → `core/` (storage, cache, errors, guards). ESLint enforces the direction. Stores (`src/stores/`) hold the catalog, library, history and settings as signals. |
| **Track list** | Reads the same public post data the Cyberspace website shows on its Jukebox page, through `src/data/firestore.ts`. All data access goes through the `TrackSource` interface in `src/data/source.ts`, so it can be swapped for the [official Cyberspace API](https://api.cyberspace.online) by changing one file. |
| **Playback** | Jukebox tracks are YouTube links, and since Cyberspace 4.0 some are MP3 files on [latex.gg](https://latex.gg), played as they are. A native Android player (`android/app/src/main/java/.../playback/`; Capacitor plugins in `bridge/`, YouTube code in `yt/`, lyrics in `lyrics/`, HTTP and back-off in `net/`) resolves the audio stream with [NewPipeExtractor](https://github.com/TeamNewPipe/NewPipeExtractor) and plays it with Media3/ExoPlayer in a media session. The queue lives in that native service, which is what keeps music going with the screen off. The web side talks to it through a Capacitor plugin (`src/player/native.ts`). |
| **Global search, artist pages** | YouTube Music data, read on the phone through the `JukeMusic` plugin (`src/data/ytmusic.ts` on the web side): the artist's own page for top tracks and the discography, NewPipeExtractor for search, albums and playlists. Results are cached for 10 minutes. |
| **Lyrics** | Looked up on [LRCLIB](https://lrclib.net) when the lyrics panel is open, else the lyrics YouTube Music shows (from LyricFind), and cached on the phone. Those of liked tracks saved on the phone are kept with them, looked up once in the background if need be, so they show offline. |
| **Update check** | Asks github.com which release is the latest (one request from the app's Android side): at most once a day while the app is open, only if you turn it on (Settings → Updates; off by default), or when you tap Check now. Never for installs from F-Droid. |
| **Sign-in** | Optional. `src/data/auth.ts` signs in with Cyberspace's own login (Firebase Auth, email and password, over plain HTTPS; no Firebase SDK). Signed in, requests carry your login token and use the same query the site uses for members. |

## Privacy and data

CyberJuke has no account of its own, no analytics, no ads and no tracking. It contains no Google Play Services or Firebase SDK, and it opts out of the Android WebView's usage metrics.

**Stored on the phone** (in the app's private storage):

| What | Where |
|---|---|
| Liked tracks, playlists and recently played | App files, excluded from backups (they can hold members-only tracks). Signing out removes members-only tracks from all three (in playlists they stay in the file, hidden, for the account that added them). They are kept on the phone, out of sight and apart for each account, and come back when that account signs in again: likes always, plays while they are still within Recently played's 3 days |
| Settings, favourite genres and artists, recent searches, the artists you opened (name and channel, so their page opens at once), and whether your Cyberspace login expired (until you sign in again or dismiss it) | App data (Capacitor Preferences; the player settings and the theme's background colour also in the app's own preferences, read before the page loads). Android may include these in your own Google backup; on Android 12 and newer only when that backup is end-to-end encrypted (the phone has a screen lock) |
| The cached Jukebox catalog and lyrics | App data and cache (the lyrics of saved liked tracks in app data, never backed up, until you unlike the track). The catalog is dropped on sign-in and sign-out; signing out drops members-only tracks' lyrics |
| What was playing last (the queue and where in it), so the app reopens on it | App files, excluded from backups; signing out removes members-only tracks from it |
| The home-screen widget's cover (one small image of the song it shows), so it keeps it after the app is closed | An app file that Android neither backs up nor clears; replaced when the song changes and removed when nothing is left to show |
| Audio of recently played and next tracks (the Audio cache) | Up to the chosen size, on the phone only, never backed up (app files that Android neither backs up nor clears to free space, and its index excluded from backups). It is kept by video ID and format (a Jukebox MP3 by its latex.gg file name), never by stream URL. Members-only tracks are removed on sign-out, and none is kept while signed out. Clear cache in Settings |
| Audio of your saved liked tracks (so they play offline) | Kept apart from the Audio cache, the same way (on the phone only, never backed up, kept by video ID and format or the MP3's file name), with no size limit but 1 GB left free. A track you unlike goes the next time the app starts; members-only ones go on sign-out |
| Covers of your saved liked tracks (so they show offline) | App files that Android neither backs up nor clears, kept by video ID, or for a Jukebox MP3 by a hash of its cover's address; a track's go once you unlike it, and members-only ones on sign-out |
| Local music: the folders you chose, the list of their tracks (each file's name and place in its folder, size and date, its tags such as title, artist, album, track and year, and its length) and their covers | App files that Android never backs up. Turning local music off deletes them and gives back the access to every folder; the tracks themselves are never copied or changed. A local track you liked, put in a playlist or played keeps its title and artist there, hidden until its folder is chosen again |
| Login token, user id and @username (only if you sign in) | Encrypted with an Android Keystore key; excluded from Android cloud and device-transfer backups |
| Stream URLs, YouTube Music results | Memory only |

**Sent over the network**, all over HTTPS:

| To | What | When |
|---|---|---|
| Cyberspace's backend (Google Firestore) | Requests for Jukebox posts; your login token if signed in | Browsing the Jukebox |
| Cyberspace's login (Google Identity Toolkit / Secure Token) | Your email and password; token refreshes | Only if you sign in |
| YouTube | The video ID of the track being played or prefetched, or of a liked track being saved to play offline | Playback; saving liked tracks to play offline (a track you just liked first, or the liked track playing when you clear the cache), on an unmetered network (Wi-Fi) only unless **Save liked tracks on mobile data** is on, while the app is open (also in the background) or playing |
| YouTube Music | Your Global search query, or the artist you open (a local track's artist too, when you tap it in Now Playing); the address of a Global album or playlist you open or add from; the video ID of a Global track, for its radio (also in the background while it loads more); the video ID of the playing track, or of a saved liked track, when LRCLIB has no lyrics for it | Global search, artist pages, Global albums and playlists (opening, refreshing, **Add to queue** and **Add to playlist** from their ⋯), Global radio and suggestions, lyrics fallback |
| latex.gg | A request for the MP3 file of a Jukebox track that is one (latex.gg receives your IP address and the file requested) | Playing or prefetching such a track (the next track is prepared while the current one plays), and saving a liked one for offline (as liked tracks are: on Wi-Fi, or on any network with **Save liked tracks on mobile data** on) |
| YouTube and Google image servers (`i.ytimg.com`, `*.googleusercontent.com`, `*.ggpht.com`) | Artwork requests | Lists, artist pages and Now Playing; the two covers (`i.ytimg.com`) of a liked track once it's saved to play offline, on the networks liked tracks save on |
| Cyberspace's image server (`bunker.cyberspace.online`) | Requests for the covers of Jukebox MP3s | Lists, Now Playing, and the notification and lock screen while one plays; once a liked one is saved, its cover is saved too (on the networks liked tracks save on) |
| LRCLIB | Artist, title, album (when known) and duration of the current track, a local track's from its tags | Lyrics panel open; once for each liked track saved on the phone without lyrics yet (artist and title only), liked local tracks too. Beyond this and an artist you open, nothing about local music leaves the phone |
| GitHub (`github.com`) | One request for the latest CyberJuke release's page, sent by the app's Android side (GitHub receives your IP address; nothing about you or your library) | At most once a day when the app opens or comes back (an hour after a failed check), or **Check now**; only once you turn it on in Settings → Updates (off by default); never for F-Droid installs |

The Signal Radio stations come with the app (`src/data/radio/stations.json`), so tuning in fetches no station list: a station track goes only to YouTube, by its video ID, like any other track. The list of artist names that hold a comma comes with the app too (`src/data/artistNames.json`): the app never asks MusicBrainz or ListenBrainz anything.

Nothing is sent to the developer. Your password is never stored or logged.

## Signing in

Signing in is optional. Without it, CyberJuke shows the Jukebox's public posts. With your Cyberspace account (Settings → Account → **Sign in to Cyberspace (optional)**, then your email and password) it also shows **members-only shared tracks**, the ones the site shows only when you're logged in. They're marked `[members]` in lists and in Now Playing. Their post links need a login on the site too.

- **Your password** goes only to Cyberspace's own login service (Google's Firebase Auth, the same one the website uses). CyberJuke never stores or logs it.
- **What is kept:** a login token (the refresh token), your user id and your @username, encrypted on the phone with an Android Keystore key. The short-lived access token stays in memory and is renewed before it expires. If the token can't be saved, you stay signed in until the app closes.
- **Sign out** (Settings → Account) deletes the token and clears the cached Jukebox data, including the members-only shared tracks wherever they were saved (liked tracks, history, lyrics, and their audio and covers on the phone). Signing in or out reloads the whole catalog.
- New accounts are made on [cyberspace.online](https://cyberspace.online/?signup=1); CyberJuke has no sign-up of its own.
- Signed in, requests stay as light as before: the same page sizes, cache times and refresh intervals.

## Caveats

### Unofficial data access

CyberJuke reads Cyberspace's public post data directly, because the official API needs supporter access. This can break if the site changes, and Cyberspace may ask for it to stop. Requests are kept light: lists load 24 posts a page with a 5-minute cache; the full catalog behind search, genres and artists is read in 300-post pages, kept on the phone and only topped up (new posts hourly at most, a full re-read daily); the new-tracks check runs every 15 minutes only while the app is open (adjustable, or off); nothing runs in the background. If the official API becomes available to CyberJuke, it will switch.

### YouTube

Playing audio without the official YouTube player goes against YouTube's Terms of Service, which is why CyberJuke is not on the Play Store. Three things can go wrong:

- **YouTube changes something.** Every user fails until NewPipeExtractor is updated; this has happened every few months. CyberJuke pins the extractor version that the NewPipe app itself ships, a daily [canary](.github/workflows/canary.yml) checks it against YouTube and opens a `youtube-breakage` issue when parsing fails, and the app says "YouTube changed something. Update CyberJuke when a new version is available." when it sees one.
- **YouTube limits your network** ("confirm you're not a bot"). This mostly depends on your IP address: VPNs, Tor and datacenter networks get it most, some mobile networks now and then. YouTube flags IPv6 addresses much more readily, so with **Settings → IPv4: Auto** (the default) CyberJuke switches that network to IPv4 and retries straight away, and retries once more before giving up. If YouTube still refuses, it pauses instead of skipping through the queue, waits (1, 3, 10, then 30 minutes), shows how long, and resumes by itself after a short wait. Switching between Wi-Fi and mobile data, or **[Try now]** on the banner, tries again at once. Search, artist pages and lyrics wait on their own, so a refused search never stops the music. "Open in YouTube" is offered for the track.
- **A video can't be played** (removed, private, age-restricted or region-blocked). It is skipped, up to five in a row.

## Building

You need Node 22, JDK 21 and the Android SDK (compile SDK 36).

```bash
npm ci --ignore-scripts          # no dependency needs an install script on Linux/Windows
npm run check                    # typecheck, ESLint and the unit tests
npm run dev                      # browser preview of the UI (playback needs the app: the CSP blocks embeds)
npm run e2e                      # Playwright tests (Firestore, the player and auth are stubbed)
npm run sync                     # build the web app and copy it into android/
cd android
./gradlew testDebugUnitTest      # Kotlin unit tests
./gradlew assembleDebug          # debug build, signed with your machine's debug key
./gradlew assemblePreview        # "CyberJuke Preview", unsigned without the PREVIEW_* variables
./gradlew assembleRelease        # unsigned release build
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow, the emulator smoke test and the commit style.

**CI** ([`ci.yml`](.github/workflows/ci.yml)) runs the web checks, the Kotlin unit tests, the e2e suite in three shards, debug and preview builds, and an emulator smoke test ([`scripts/ci-smoke.sh`](scripts/ci-smoke.sh)) that checks playback reaches PLAYING, keeps playing in the background and survives the web page's renderer being killed, and that the last session comes back after a force stop. GitHub's runners are often blocked by YouTube's bot check, so the smoke test also plays a test tone bundled only in debug builds.

**Releases** are made by the manual [`Release`](.github/workflows/release.yml) workflow: it commits the version bump (`versionCode = major × 1,000,000 + minor × 1,000 + patch`), builds an unsigned APK, signs it in the protected `release` environment and tags the commit. The [`Preview`](.github/workflows/preview.yml) workflow publishes the preview app. All workflow actions are pinned to commit SHAs, and the Gradle wrapper and its distribution are checksum-verified.

## F-Droid

CyberJuke is [submitted to F-Droid](https://gitlab.com/fdroid/fdroiddata/-/merge_requests/51856) and waiting for review. It's built for [F-Droid](https://f-droid.org):

- No proprietary libraries: no Google Play Services, Firebase SDK or `google-services` plugin.
- Store listing in [`fastlane/metadata/android/en-US/`](fastlane/metadata/android/en-US).
- Literal `versionCode`/`versionName` in `android/app/build.gradle`, and a changelog per version in `fastlane/.../changelogs/<versionCode>.txt`.
- Reproducible builds (no dependency-metadata block, no build timestamps), so F-Droid can ship the same developer-signed APK as GitHub and the two update each other.
- F-Droid will mark it **NonFreeNet**: it depends on YouTube, on Cyberspace's backend and on latex.gg (Jukebox MP3s).

The recipe and the submission steps are in [`docs/fdroid/`](docs/fdroid).

Maintainers: the publishing steps (signing keys, test builds, releases, F-Droid submission) are in [`docs/PUBLISHING.md`](docs/PUBLISHING.md).

## Credits

- **[Cyberspace](https://beta.cyberspace.online)** and its creator **[@genghis_khan](https://beta.cyberspace.online/genghis_khan)**, for the site, its look and the Jukebox.
- **Everyone who posts music** to the Jukebox. Every track in the app is credited to its poster and links to their post.
- **[NewPipeExtractor](https://github.com/TeamNewPipe/NewPipeExtractor)** by Team NewPipe (GPL-3.0), for playback and the YouTube Music data behind Global search and "More by".
- **[Metrolist](https://github.com/MetrolistGroup/Metrolist)** by the Metrolist Group (GPL-3.0), whose queue model (shuffle and Undo) the player follows.
- **Signal Radio** stations: [hyphen8d/signal](https://github.com/hyphen8d/signal) by hyphen8d (SIGNAL, a standalone project, not Cyberspace's; Cyberspace's Jukebox plays the same stations). The station list, taglines, descriptions and track lists are bundled from it (`scripts/update-stations.mjs`, at a pinned commit) under the MIT License:

  > Copyright (c) 2026 Matthew Arevalo
  >
  > Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
  >
  > The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
  >
  > THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
- **Artist names** that hold a comma, so "Earth, Wind & Fire" stays one artist: [MusicBrainz](https://musicbrainz.org) names ranked by [ListenBrainz](https://listenbrainz.org) listeners (MetaBrainz Foundation, CC0), bundled from a pinned export (`scripts/update-artist-names.mjs`).
- Fonts: [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) and [Departure Mono](https://departuremono.com), both under the SIL Open Font License.

See [NOTICE.md](NOTICE.md) for all third-party components and their licenses. Security issues: see [SECURITY.md](SECURITY.md).

## Support

CyberJuke is free, with no ads and nothing to sign up for. If you enjoy it, you can buy me a coffee on [Ko-fi](https://ko-fi.com/iamandelib). **Settings → Support → Buy me a coffee** opens the same page in your browser; the app itself sends nothing there.

## License

[GPL-3.0](LICENSE). The music belongs to its artists, and the posts belong to the people who wrote them.
