# Privacy

What CyberJuke keeps on your phone, what it sends and to whom, and how signing in works. The README has the short version.

## Stored and sent

CyberJuke has no account of its own, no analytics, no ads and no tracking. It contains no Google Play Services or Firebase SDK, and it opts out of the Android WebView's usage metrics and Safe Browsing checks (the app loads only its own pages and a short list of allowed sites).

**Stored on the phone** (in the app's private storage):

| What | Where |
|---|---|
| Liked tracks, playlists and recently played | App files, excluded from backups (they can hold members-only tracks). Signing out removes members-only tracks from all three (in playlists they stay in the file, hidden, for the account that added them). They are kept on the phone, out of sight and apart for each account, and come back when that account signs in again: likes always, plays while they are still within Recently played's 3 days |
| Settings, favourite genres and artists, recent searches, the artists you opened (name and channel, so their page opens at once), the last 50 Global albums and playlists you opened (link, name, artist, kind and year, so "Playing from" reopens one as it was), and whether your Cyberspace login expired (until you sign in again or dismiss it) | App data (Capacitor Preferences; the player settings and the theme (its name and background colour) also in the app's own preferences, read before the page loads). Android may include these in your own Google backup; on Android 12 and newer only when that backup is end-to-end encrypted (the phone has a screen lock) |
| The cached Jukebox catalog (only while signed in) and lyrics | App data and cache (the lyrics of saved liked tracks in app data, never backed up, until you unlike the track). The catalog is dropped on sign-in and sign-out; signing out drops members-only tracks' lyrics |
| What was playing last (the queue and where in it), so the app reopens on it | App files, excluded from backups; signing out removes members-only tracks from it |
| The home-screen widget's cover (one small image of the song it shows) and that song's id, so it keeps them after the app is closed | An app file that Android neither backs up nor clears, and a setting kept out of backups; replaced when the song changes and removed when nothing is left to show |
| With **Normalise volume** on, the loudness of each YouTube track played, prepared to play next or saved for offline (a number by video ID, from the stream request the track needs anyway), so cached and offline plays keep their level | A setting kept out of backups, on the phone only; cleared when you turn Normalise volume off or sign out, and after 3,000 tracks |
| Audio of recently played and next tracks (the Audio cache) | Up to the chosen size, on the phone only, never backed up (app files that Android neither backs up nor clears to free space, and its index excluded from backups). It is kept by video ID and format (a Jukebox MP3 by its latex.gg file name), never by stream URL. Members-only tracks are removed on sign-out, and none is kept while signed out. Clear cache in Settings |
| Audio of your saved liked tracks (so they play offline) | Kept apart from the Audio cache, the same way (on the phone only, never backed up, kept by video ID and format or the MP3's file name), with no size limit but 1 GB left free. A track you unlike goes the next time the app starts; members-only ones go on sign-out |
| Covers of your saved liked tracks (so they show offline) | App files that Android neither backs up nor clears, kept by video ID, or for a Jukebox MP3 by a hash of its cover's address; a track's go once you unlike it, and members-only ones on sign-out |
| Local music: the folders you chose, the list of their tracks (each file's name and place in its folder, size and date, its tags such as title, artist, album, track and year, and its length) and their covers | App files that Android never backs up. Turning local music off deletes them and gives back the access to every folder; the tracks themselves are never copied or changed. A local track you liked, put in a playlist or played keeps its title and artist there, hidden until its folder is chosen again |
| Login token, user id and @username, or your email if the username can't be read (only if you sign in) | Encrypted with an Android Keystore key; excluded from Android cloud and device-transfer backups |
| The user id of the account whose members-only tracks are in your lists (while signed in), so they are never given to another account | An app file, excluded from backups; removed on sign-out |
| Stream URLs, YouTube Music results | Memory only |
| The anonymous visitor ID YouTube gives the app for playing songs | Memory only: used for the songs of up to 6 hours, never on another network, gone when the app stops. It holds nothing about you, but YouTube can tell those songs were asked for by the same visitor (it could before, by your IP address) |

**Sent over the network**, all over HTTPS:

| To | What | When |
|---|---|---|
| Cyberspace's API (`api.cyberspace.online`) | Your email and password, once, to sign in; then your login token, with requests for Jukebox posts and for your @username, and to renew the login | Signing in; signed in, browsing the Jukebox, checking for new tracks (Settings → **Check for new tracks**) and keeping its list up to date. Nothing while signed out |
| YouTube | The video ID of the track being played or prefetched, or of a liked track being saved to play offline, with an anonymous visitor ID YouTube gave the app | Playback (with **Normalise volume** on, also once for a track played from the Audio cache or saved liked tracks whose loudness isn't known yet); saving liked tracks to play offline (a track you just liked first, or the liked track playing when you clear the cache), on an unmetered network (Wi-Fi) only unless **Save liked tracks on mobile data** is on, while the app is open (also in the background) or playing |
| YouTube Music | Your Global search query, or the artist you open (a local track's artist too, when you tap it in Now Playing); the address of a Global album or playlist you open or add from; the video ID of a Global track, for its radio (also in the background while it loads more); the video ID of the playing track, or of a saved liked track, when LRCLIB has no lyrics for it | Global search, artist pages, Global albums and playlists (opening, refreshing, **Add to queue** and **Add to playlist** from their ⋯), Global radio and suggestions, lyrics fallback |
| latex.gg | A request for the MP3 file of a Jukebox track that is one (latex.gg receives your IP address and the file requested) | Playing or prefetching such a track (the next track is prepared while the current one plays), and saving a liked one for offline (as liked tracks are: on Wi-Fi, or on any network with **Save liked tracks on mobile data** on) |
| YouTube and Google image servers (`i.ytimg.com`, `*.googleusercontent.com`, `*.ggpht.com`) | Artwork requests | Lists, artist pages and Now Playing; the two covers (`i.ytimg.com`) of a liked track once it's saved to play offline, on the networks liked tracks save on |
| Cyberspace's image server (`bunker.cyberspace.online`) | Requests for the covers of Jukebox MP3s | Lists, Now Playing, and the notification and lock screen while one plays; once a liked one is saved, its cover is saved too (on the networks liked tracks save on) |
| LRCLIB | Artist, title, album (when known) and duration of the current track, a local track's from its tags | Lyrics panel open; once for each liked track saved on the phone without lyrics yet (artist and title only), liked local tracks too. Beyond this and an artist you open, nothing about local music leaves the phone |
| GitHub (`github.com`) | One request for the latest CyberJuke release's page, sent by the app's Android side (GitHub receives your IP address; nothing about you or your library) | At most once a day when the app opens or comes back (an hour after a failed check), or **Check now**; only once you turn it on in Settings → Updates (off by default); never for apps installed by an F-Droid client |

The Signal Radio stations come with the app (`src/data/radio/stations.json`), so tuning in fetches no station list: a station track goes only to YouTube, by its video ID, like any other track. The list of artist names that hold a comma comes with the app too (`src/data/artistNames.json`): the app never asks MusicBrainz or ListenBrainz anything.

Nothing is sent to the developer. Your password is never stored or logged.

## Signing in

The Jukebox needs a Cyberspace account: its API answers only signed-in members. Sign in from Home or in Settings → Account, with your email and password. Signal Radio, Global search, artist pages, Local music and your Library work without one. The Jukebox includes **members-only shared tracks**, the ones the site shows only when you're logged in; their post links need a login on the site too.

- **Your password** goes only to Cyberspace's own API (`api.cyberspace.online`). CyberJuke never stores or logs it.
- **What is kept:** a login token (the refresh token), your user id and your @username (or your email, if the username can't be read), encrypted on the phone with an Android Keystore key. The short-lived access token stays in memory and is renewed before it expires. If the token can't be saved, you stay signed in until the app closes.
- **Sign out** (Settings → Account) deletes the token and clears the cached Jukebox list, and the members-only shared tracks wherever they were saved (liked tracks, history, lyrics, and their audio and covers on the phone). Signing in loads the whole list.
- New accounts are made on [cyberspace.online](https://cyberspace.online/?signup=1); CyberJuke has no sign-up of its own.
- Requests stay light: the list is kept on the phone, asked for new posts at most hourly (or when you pull down); the last 30 days are read again once a day, all of it once a week.
