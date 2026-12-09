# How it works

The parts of the app, the limits it lives with, and how it's built and released.

## Parts

| Part | What it does |
|---|---|
| **UI** | Preact and TypeScript (`src/`) in a [Capacitor](https://capacitorjs.com) WebView, in layers that only import downward: `app/` (boot, shell) → `features/` (one folder per screen) → `ui/` (shared components and hooks) → `player/` → `stores/` → `data/` → `core/` (storage, cache, errors, guards). ESLint enforces the direction. Stores (`src/stores/`) hold the catalog, library, history and settings as signals. |
| **Track list** | Reads the same public post data the Cyberspace website shows on its Jukebox page, through `src/data/firestore.ts`. All data access goes through the `TrackSource` interface in `src/data/source.ts`, so it can be swapped for the [official Cyberspace API](https://api.cyberspace.online) by changing one file. |
| **Playback** | Jukebox tracks are YouTube links, and since Cyberspace 4.0 some are MP3 files on [latex.gg](https://latex.gg), played as they are. A native Android player (`android/app/src/main/java/.../playback/`; Capacitor plugins in `bridge/`, YouTube code in `yt/`, lyrics in `lyrics/`, HTTP and back-off in `net/`) resolves the audio stream with [NewPipeExtractor](https://github.com/TeamNewPipe/NewPipeExtractor) and plays it with Media3/ExoPlayer in a media session. The queue lives in that native service, which is what keeps music going with the screen off. The web side talks to it through a Capacitor plugin (`src/player/native.ts`). |
| **Global search, artist pages** | YouTube Music data, read on the phone through the `JukeMusic` plugin (`src/data/ytmusic.ts` on the web side): the artist's own page for top tracks and the discography, NewPipeExtractor for search, albums and playlists. Results are cached for 10 minutes. |
| **Lyrics** | Looked up on [LRCLIB](https://lrclib.net) when the lyrics panel is open, else the lyrics YouTube Music shows (from LyricFind), and cached on the phone. Those of liked tracks saved on the phone are kept with them, looked up once in the background if need be, so they show offline. |
| **Update check** | Asks github.com which release is the latest (one request from the app's Android side): at most once a day while the app is open, only if you turn it on (Settings → Updates; off by default), or when you tap Check now. Never for installs from F-Droid. |
| **Sign-in** | Optional. `src/data/auth.ts` signs in with Cyberspace's own login (Firebase Auth, email and password, over plain HTTPS; no Firebase SDK). Signed in, requests carry your login token and use the same query the site uses for members. |

## Unofficial data access

CyberJuke reads Cyberspace's public post data directly, because the official API needs supporter access. This can break if the site changes, and Cyberspace may ask for it to stop. Requests are kept light: lists load 24 posts a page with a 5-minute cache; the full catalog behind search, genres and artists is read in 300-post pages, kept on the phone and only topped up (new posts hourly at most, a full re-read daily); the new-tracks check runs every 15 minutes only while the app is open (adjustable, or off); nothing runs in the background. If the official API becomes available to CyberJuke, it will switch.

## YouTube

Playing audio without the official YouTube player goes against YouTube's Terms of Service, which is why CyberJuke is not on the Play Store. Three things can go wrong:

- **YouTube changes something.** Every user fails until NewPipeExtractor is updated; this has happened every few months. CyberJuke pins the extractor version that the NewPipe app itself ships, a daily [canary](../.github/workflows/canary.yml) checks it against YouTube and opens a `youtube-breakage` issue when parsing fails, and the app says "YouTube changed something. Update CyberJuke when a new version is available." when it sees one.
- **YouTube limits your network** ("confirm you're not a bot"). This mostly depends on your IP address: VPNs, Tor and datacenter networks get it most, some mobile networks now and then. YouTube flags IPv6 addresses much more readily, so with **Settings → IPv4: Auto** (the default) CyberJuke switches that network to IPv4 and retries straight away, and retries once more before giving up. If YouTube still refuses, it pauses instead of skipping through the queue, waits (1, 3, 10, then 30 minutes), shows how long, and resumes by itself after a short wait. Switching between Wi-Fi and mobile data, or **[Try now]** on the banner, tries again at once. Search, artist pages and lyrics wait on their own, so a refused search never stops the music. "Open in YouTube" is offered for the track.
- **A video can't be played** (removed, private, age-restricted or region-blocked). It is skipped, up to five in a row.

## CI and releases

**CI** ([`ci.yml`](../.github/workflows/ci.yml)) runs the web checks, the Kotlin unit tests, the e2e suite in three shards, debug and preview builds, and an emulator smoke test ([`scripts/ci-smoke.sh`](../scripts/ci-smoke.sh)) that checks playback reaches PLAYING, keeps playing in the background and survives the web page's renderer being killed, and that the last session comes back after a force stop. GitHub's runners are often blocked by YouTube's bot check, so the smoke test also plays a test tone bundled only in debug builds.

**Releases** are made by the manual [`Release`](../.github/workflows/release.yml) workflow: it commits the version bump (`versionCode = major × 1,000,000 + minor × 1,000 + patch`), builds an unsigned APK, signs it in the protected `release` environment and tags the commit. The [`Preview`](../.github/workflows/preview.yml) workflow publishes the preview app. All workflow actions are pinned to commit SHAs, and the Gradle wrapper and its distribution are checksum-verified.

## F-Droid

CyberJuke is [submitted to F-Droid](https://gitlab.com/fdroid/fdroiddata/-/merge_requests/51856) and waiting for review. It's built for [F-Droid](https://f-droid.org):

- No proprietary libraries: no Google Play Services, Firebase SDK or `google-services` plugin.
- Store listing in [`fastlane/metadata/android/en-US/`](../fastlane/metadata/android/en-US).
- Literal `versionCode`/`versionName` in `android/app/build.gradle`, and a changelog per version in `fastlane/.../changelogs/<versionCode>.txt`.
- Reproducible builds (no dependency-metadata block, no build timestamps), so F-Droid can ship the same developer-signed APK as GitHub and the two update each other.
- F-Droid will mark it **NonFreeNet**: it depends on YouTube, on Cyberspace's backend and on latex.gg (Jukebox MP3s).

The recipe and the submission steps are in [`docs/fdroid/`](fdroid/).

Maintainers: the publishing steps (signing keys, test builds, releases, F-Droid submission) are in [`docs/PUBLISHING.md`](PUBLISHING.md).
