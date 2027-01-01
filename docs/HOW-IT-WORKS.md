# How it works

The parts of the app, the limits it lives with, and how it's built and released.

## Parts

| Part | What it does |
|---|---|
| **UI** | Preact and TypeScript (`src/`) in a [Capacitor](https://capacitorjs.com) WebView, in layers that only import downward: `app/` (boot, shell) → `features/` (one folder per screen) → `ui/` (shared components and hooks) → `player/` → `stores/` → `data/` → `core/` (storage, cache, errors, guards). ESLint enforces the direction. Stores (`src/stores/`) hold the catalog, library, history and settings as signals. |
| **Track list** | Read from [Cyberspace's API](https://api.cyberspace.online/docs) as the signed-in member, through `src/data/cyberspace.ts`. All data access goes through the `TrackSource` interface in `src/data/source.ts`. |
| **Playback** | Jukebox tracks are YouTube links, and since Cyberspace 4.0 some are MP3 files on [latex.gg](https://latex.gg), played as they are. A native Android player (`android/app/src/main/java/.../playback/`; Capacitor plugins in `bridge/`, YouTube code in `yt/`, lyrics in `lyrics/`, HTTP and back-off in `net/`) resolves the audio stream with [NewPipeExtractor](https://github.com/TeamNewPipe/NewPipeExtractor) and plays it with Media3/ExoPlayer in a media session. The queue lives in that native service, which is what keeps music going with the screen off. The web side talks to it through a Capacitor plugin (`src/player/native.ts`). |
| **Global search, artist pages** | YouTube Music data, read on the phone through the `JukeMusic` plugin (`src/data/ytmusic.ts` on the web side): the artist's own page for top tracks and the discography, NewPipeExtractor for search, albums and playlists. Results are cached for 10 minutes. |
| **Lyrics** | Looked up on [LRCLIB](https://lrclib.net) when the lyrics panel is open, else the lyrics YouTube Music shows (from LyricFind), and cached on the phone. Those of liked tracks saved on the phone are kept with them, looked up once in the background if need be, so they show offline. |
| **Update check** | Asks github.com which release is the latest (one request from the app's Android side): at most once a day while the app is open, only if you turn it on (Settings → Updates; off by default), or when you tap Check now. Never for installs from F-Droid. |
| **Sign-in** | Needed for the Jukebox; everything else works without it. `src/data/auth.ts` signs in through Cyberspace's API (email and password). Details in [PRIVACY.md](PRIVACY.md#signing-in). |

## Cyberspace's API

The Jukebox comes from Cyberspace's [official API](https://api.cyberspace.online/docs), as the signed-in member; [why it needs a login](../README.md#why-the-jukebox-needs-an-account). Requests are kept light: Home loads 24 posts a page with a 5-minute cache; the full list behind search, genres and artists is read in pages of 50, kept on the phone and only topped up (new posts hourly at most, a full re-read daily), and goes on from where it stopped if interrupted; the new-tracks check runs every 15 minutes only while the app is open (adjustable, or off); nothing runs in the background. All of it together stays at 40 requests a minute or fewer (the API allows 45), and stops for a minute if the API says it is too many.

The API's terms rule out bots and AI, so no test and no tool calls it: live checks are done by hand, in the app.

## YouTube

Playing audio without the official YouTube player goes against YouTube's Terms of Service, which is why CyberJuke is not on the Play Store. Four things can go wrong:

- **YouTube changes something.** Every user fails until NewPipeExtractor is updated; this has happened every few months. CyberJuke pins the extractor version that the NewPipe app itself ships, a daily [canary](../.github/workflows/canary.yml) checks it against YouTube and opens a `youtube-breakage` issue when parsing fails, and the app says "YouTube changed something. Look for an update." when it sees one.
- **YouTube refuses a link.** To play a song, the app gets an anonymous visitor ID and a link from YouTube. Some IDs are bad (up to one in three when we measured), and their links are refused. The app keeps an ID that works, and gets a new ID and link at once when one is refused, so you shouldn't notice. A song refused even then is skipped; if the next one is refused too, it counts as the limit below.
- **YouTube limits your network** ("confirm you're not a bot"). This mostly depends on your IP address: VPNs, Tor and datacenter networks get it most, some mobile networks now and then. YouTube flags IPv6 addresses much more readily, so with **Settings → IPv4: Auto** (the default) CyberJuke switches that network to IPv4 and retries straight away, and retries once more before giving up. If YouTube still refuses, it pauses instead of skipping through the queue, waits (half a minute, then 1, 3 and at most 8 minutes), shows how long, and resumes by itself. Liked songs saved on the phone, MP3s and songs from your folders play on meanwhile. Switching between Wi-Fi and mobile data, or **[Try now]** on the banner, tries again at once. Search, artist pages and lyrics wait on their own, and so does saving liked songs in the background, so none of these ever stops the music. "Open in YouTube" is offered for the track.
- **A video can't be played** (removed, private, age-restricted or region-blocked). It is skipped, up to five in a row.

## CI and releases

**CI** ([`ci.yml`](../.github/workflows/ci.yml)) runs the web checks, the Kotlin unit tests, the e2e suite in three shards, debug and preview builds, and an emulator smoke test ([`scripts/ci-smoke.sh`](../scripts/ci-smoke.sh)) that checks playback reaches PLAYING, keeps playing in the background and survives the web page's renderer being killed, that the last session comes back after a force stop, that the page still follows the player when its first start comes late, and that a Play key after a swipe-away starts it again. GitHub's runners are often blocked by YouTube's bot check, so the smoke test also plays a test tone bundled only in debug builds.

**Releases** are made by the manual [`Release`](../.github/workflows/release.yml) workflow: it commits the version bump (`versionCode = major × 1,000,000 + minor × 1,000 + patch`), builds an unsigned APK, signs it in the protected `release` environment and tags the commit. The [`Preview`](../.github/workflows/preview.yml) workflow publishes the preview app. All workflow actions are pinned to commit SHAs, and the Gradle wrapper and its distribution are checksum-verified.

## F-Droid

CyberJuke is [on F-Droid](https://f-droid.org/packages/io.github.iamandelib.cyberjuke) since 28 December 2026, starting with 1.8.8. It is built for it: no proprietary libraries (no Google Play Services, Firebase SDK or `google-services` plugin), a literal version, the store listing and a changelog per version in [`fastlane/`](../fastlane/metadata/android/en-US), and reproducible builds, so F-Droid ships the same developer-signed APK as GitHub. F-Droid marks it **NonFreeNet** (YouTube, Cyberspace's backend, latex.gg). The recipe, what F-Droid's scanner checks and the steps for each release are in [`docs/fdroid/`](fdroid/).

Maintainers: the publishing steps (signing keys, test builds, releases) are in [`docs/PUBLISHING.md`](PUBLISHING.md).
