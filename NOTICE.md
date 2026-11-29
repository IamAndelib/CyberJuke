# Notices

CyberJuke is an **unofficial** app. It is not affiliated with, endorsed by or supported by Cyberspace (beta.cyberspace.online) or its creator.

CyberJuke is copyright © 2026 IamAndelib and is licensed under the GNU General Public License v3.0 (see [LICENSE](LICENSE)).

## Content

- **Post data:** track titles, artists, genres, usernames and post links come from public posts on Cyberspace, and, if you sign in, from the members-only shared tracks your account can see on the site. They belong to the people who posted them.
- **Sign-in (optional):** "Sign in with Cyberspace" uses Cyberspace's own login (Google Firebase Auth, the same service the website uses). Your password goes only there and is never stored. CyberJuke keeps a login token, your user id and your username, encrypted on the phone with an Android Keystore key, and deletes them when you sign out.
- **Audio and artwork:** these come from YouTube, and for Jukebox MP3s from latex.gg (the audio) and Cyberspace's image server (the cover), and belong to their rights holders. CyberJuke neither hosts nor redistributes any audio.
- **Global search and artist pages:** song, album, artist and playlist results, and an artist's top songs and discography, come from YouTube Music and belong to their rights holders. They are fetched on the phone (NewPipeExtractor, and the artist's YouTube Music page), cached briefly in memory, and never added to the Jukebox. The app labels this content "Global"; it is not affiliated with or endorsed by YouTube.
- **Signal Radio:** the stations and their track lists are curated by hyphen8d (SIGNAL, a standalone project; Cyberspace's Jukebox plays the same stations as Signal Radio) and bundled with the app (MIT, see below). Their audio and artwork come from YouTube, like everything else.
- **Artist names:** the list of well-known artists whose name holds a comma (so "Earth, Wind & Fire" stays one artist) is bundled with the app, made from [MusicBrainz](https://musicbrainz.org) artist names and [ListenBrainz](https://listenbrainz.org) listener counts, both released under CC0 by the MetaBrainz Foundation.
- **Cyberspace's look:** the app's visual style recreates Cyberspace's look (colours, monospace type, borders) in the app's own CSS. No Cyberspace logos, images or code are included.

## Third-party components

| Component | License | Use |
|---|---|---|
| [NewPipeExtractor](https://github.com/TeamNewPipe/NewPipeExtractor) | GPL-3.0 | Resolving YouTube audio streams; YouTube Music search, albums and playlists for Global search |
| [AndroidX Media3 / ExoPlayer](https://github.com/androidx/media) | Apache-2.0 | Playback, media session, notification |
| [OkHttp](https://github.com/square/okhttp) | Apache-2.0 | HTTP client |
| [Capacitor](https://github.com/ionic-team/capacitor) and its official plugins | MIT | Native app shell |
| [Ionic filesystem library](https://github.com/ionic-team/ion-android-filesystem) (`ionfilesystem-android`) | MIT | File storage (used by Capacitor's Filesystem plugin) |
| [Apache Cordova](https://cordova.apache.org) framework | Apache-2.0 | Capacitor's plugin bridge |
| [Preact](https://github.com/preactjs/preact), [@preact/signals](https://github.com/preactjs/signals) | MIT | UI |
| [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) | SIL OFL 1.1 | Font (`public/fonts/`, license in `public/fonts/OFL.txt`) |
| [Departure Mono](https://departuremono.com) | SIL OFL 1.1 | Font (`public/fonts/`, license in `public/fonts/OFL.txt`) |
| [SIGNAL](https://github.com/hyphen8d/signal) by hyphen8d, Copyright (c) 2026 Matthew Arevalo | MIT | The Signal Radio stations: names, taglines, descriptions and track lists, bundled as data (`src/data/radio/stations.json`, made by `scripts/update-stations.mjs`) |
| [MusicBrainz](https://musicbrainz.org) and [ListenBrainz](https://listenbrainz.org) data, MetaBrainz Foundation | CC0-1.0 | Artist names that hold a comma, bundled as data (`src/data/artistNames.json`, made by `scripts/update-artist-names.mjs`) |
| AndroidX libraries, Kotlin standard library, kotlinx.coroutines, Guava, Okio | Apache-2.0 | Android runtime |
| [Metrolist](https://github.com/MetrolistGroup/Metrolist) | GPL-3.0 | The queue model behind shuffle, Play next, Add to queue and Undo (`src/player/queue.ts`, `MusicQueue.kt`), translated from it |
| [desugar_jdk_libs](https://github.com/google/desugar_jdk_libs) | GPL-2.0 with the Classpath Exception | Newer Java APIs on older Android (needed by NewPipeExtractor) |
| [nanojson](https://github.com/TeamNewPipe/nanojson) | Apache-2.0 | JSON parsing (NewPipeExtractor) |
| [jsoup](https://jsoup.org) | MIT | HTML parsing (NewPipeExtractor) |
| [Rhino](https://github.com/mozilla/rhino) | MPL-2.0 | JavaScript engine (NewPipeExtractor) |
| [Protocol Buffers](https://github.com/protocolbuffers/protobuf) (javalite), JSR 305 annotations | BSD-3-Clause | NewPipeExtractor |

The app bundles the full texts of these licenses: Settings → Licenses → Full license texts (`public/licenses/THIRD-PARTY.txt`).
