# Changelog

## [Unreleased]

### Added
- **Soft colours:** the same theme in calmer colours, for the app, the widget, the start screen and the icon. Turn it on in Settings → Theme.
- **Fold any list in Up next:** tap its heading to see just the song playing and how many are left. It opens again when you play something else. Autoplay stays open.

### Changed
- **Up next is tidier:** every heading is one line with one button at its end. **[Save]**, on the list's, saves the queue as a playlist, and Shuffle and Repeat show on their own buttons only. To stop a song's Similar tracks, turn Autoplay off in Settings.
- **Add folder opens in your Music folder.** On Android 10 it opened on an empty Downloads page, with the phone's own storage hidden; so did **[Choose it again]**, which now opens on that folder.

### Fixed
- **YouTube's limits stop the music less, and for a shorter time:** a wait is 8 minutes at most and always ends by itself, liked songs saved on your phone keep playing meanwhile, and saving songs in the background never causes one.
- A song YouTube always refuses is skipped, instead of stopping the music for minutes.
- **With no signal the music goes on more often:** a next song that had fully loaded plays, a saved song after ones that aren't is no longer left paused, and Next on a headset, the notification or the widget stays on the playing song when nothing after it can play.
- **Music a limit or a lost signal paused comes back more reliably:** after a call that came meanwhile, never during one, and no longer given up because the last song's sound was still fading out. Closing the player or removing its last song ends the wait.
- **When YouTube answers with an error page, the music goes on by itself a little later** instead of stopping as if the app needed an update.
- When the phone's sound output fails, the music pauses on the song instead of skipping through your list.
- Shuffling, reordering or turning on Repeat all just after a list ended no longer starts music.
- **Songs you hear after swiping the app away reach Recently played**, as do those started from a headset or the widget, or heard after Android freed the app's memory in the background.
- The widget and the notification get a song's cover that didn't load at first a little later, instead of none until the next song.
- When your phone has under 1 GB free and no more liked tracks are saved, Liked says so.
- **Local music:** songs no longer vanish, or lose their name, when a folder or a card can't be read for a moment; they keep playing while you add the folder around theirs; one with a huge cover picture shows up; and a folder you remove stays removed when you close the app at once, or stays when you add it again at once.
- **Liked, playlists and history can't come back empty** after the battery dies or the app is closed while it saves.
- Signing out leaves no half-saved members-only list on the phone.
- Members-only likes and plays aren't lost, or shown to another account, when the app is closed or the phone is full while you sign out or in.
- When the phone can't read your playlists for a moment at start, they show as soon as it can, and a playlist made meanwhile isn't lost.
- The Jukebox no longer misses songs for days after the phone was full, or the app was closed, while it saved the list.
- A playlist that can't take every song says how many went in, and Add to playlist says when only the first part of a long list loaded.
- Removing your last like also deletes its saved audio and cover from the phone, as with any other like.
- When your phone is full and a like or playlist can't be saved, a message says so, and the app saves it once there is room.
- Signing out on a full phone no longer leaves your login, encrypted, or members-only songs of the last queue on it. A members-only song in Up next always goes.
- **Songs from your phone keep their name and cover** when you reopen the app while they play, instead of "Unknown track". So do songs you play from a playlist while signed out.
- A song resumed from a headset or the widget with the app closed keeps its genre and its NSFW mark, so Recently played hides it when it should.
- **Lyrics match better**: those saved ahead for your liked tracks were found without the track's length and never matched again, so some were another version's or ran out of time.
- The Jukebox keeps up to date on a phone whose clock was once set ahead.
- With Android's text size set to large, the Radio tab and Now Playing's buttons no longer run off the screen, and the theme names no longer overlap.
- On Home, a song you start while Shuffle is still loading keeps playing, **N new tracks** says so and stays when it couldn't load them, and a genre still being read no longer says "Nothing here yet".
- Long Arabic and Hebrew titles show their first words.
- Settings always opens on Settings, not on an artist or genre page left open there, and says what Gapless and Normalise volume really do.
- A pull on an artist page brings the artist's own page up to date too, and says when it couldn't.
- Small fixes: a menu open while the phone turns can be scrolled, Recently played moves on from Today at midnight, and Add to playlist for a long album no longer wipes a name you are typing.

## [1.8.10] - 2026-12-30

### Fixed
- **One bad link from YouTube no longer stops the music for minutes:** the app gets a new one at once and plays on, also with the screen off.
- The LRCLIB link in Credits opens. Credits are shorter, and add latex.gg and InnerTune.

## [1.8.9] - 2026-12-26

### Fixed
- Settings → Credits names where lyrics come from: LRCLIB, else LyricFind.
- Coming back after Android had closed the app no longer shows Dark's splash in another theme: Android can't show yours there, so it is a dark grey jukebox (Android 12 and newer).

## [1.8.8] - 2026-12-26

### Fixed
- Cancel, after typing a name, no longer makes the playlist or renames it anyway.

## [1.8.7] - 2026-12-26

### Changed
- When YouTube limits requests, a message says so on every screen, Now Playing too (it was missing there). It stays until you swipe it away, and comes back if you press Play and YouTube still refuses.

## [1.8.6] - 2026-12-25

Needs Android 10 or newer: 1.8.5 is the last version for Android 7, 8 and 9.

### Added
- **New posts light up:** after the new-tracks pill or a pull, the posts that just came glow a moment on Home.
- In Up next, the song that starts glows a moment, so you see where playback went.

### Changed
- "Removed from Liked" has no Undo: tap the heart again to like the song back.
- A long queue comes back whole after a restart, up to 2000 tracks (it was 500).

### Fixed
- After some starts the app stopped following the player: music played while it showed Play and a still bar, or every track as "Unknown track".
- A mix no longer shows another version's lyrics.

## [1.8.5] - 2026-12-17

### Added
- **Clear the queue:** [Clear] beside Queued by you takes out every track you queued. Undo puts them back.
- **Fold the queue:** tap Queued by you to fold it to one line ([-]) and reach the list below it sooner, and again to open it ([+]). It stays as you left it.

### Changed
- **Adding to the queue leaves your list as it is:** queue a track, or the whole playlist you are playing, and the playlist goes on where it was once the queue has played. A track in both plays in both.
- Once a list has nothing left to play, Up next says "From" it, not "Next from".

## [1.8.4] - 2026-12-14

Hotfix: pulling down to refresh no longer spins for minutes.

### Changed
- Save counts, and tracks deleted on Cyberspace, are brought up to date daily for the last 30 days and weekly for older ones.

### Fixed
- Pulling down to refresh ends once the newest posts are in, on every page; the rest of the Jukebox is read in the background.
- After signing in, genres, artists and search fill up as the Jukebox is read, instead of staying empty until all of it is there. Closing the app meanwhile no longer starts it over.

## [1.8.3] - 2026-12-14

Hotfix: the Jukebox works again, now with a free Cyberspace account. Cyberspace gives apps its Jukebox only through its official API, which needs a login; 1.8.2 and older can no longer load it. [What changed and why](https://github.com/IamAndelib/CyberJuke#why-the-jukebox-needs-an-account).

### Changed
- **The Jukebox needs a Cyberspace account** (free, with a verified email).
- Signed out, Home shows the way in and what plays without an account: Signal Radio, Global search and Local music. Your likes and playlists stay.
- Pulling down a genre brings its new tracks too.
- Tracks no longer carry the [members] tag.

### Fixed
- If the phone loses your saved login, your members-only likes wait for your account; before, they could be removed.
- One odd entry in the lyrics database no longer stops lyrics until the app restarts.
- If your Local music list can't be read once, your folders are still there the next time. Adding a big folder is quicker.
- Signing out removes the saved covers of members-only MP3s too.
- With **Normalise volume** on, skipping through tracks asks YouTube for less.
- The MusicBrainz and ListenBrainz links in Settings → About open.

## [1.8.2] - 2026-12-11

### Added
- The home-screen widget shows the sleep timer: zZ and the time left, or zZ alone at the smallest size.

### Changed
- Now Playing's sleep timer lines up with the end of the seek bar.

### Fixed
- After a long pause with the screen off, the sleep timer stops on time again, with its fade; before, the music could play up to a minute too long.

## [1.8.1] - 2026-12-11

### Changed
- The sleep timer's countdown in Now Playing sits next to the genre, where it's easier to tap.
- The sleep timer fades out only while **Crossfade** is on, over the same length; with it off, the music just pauses.
- **Start radio** on a Signal Radio song tunes in to its station from that song, with Autoplay off too.

### Fixed
- **Playing from** opens Liked, Recently played, Local and your playlists in Library, as the other links to them do.
- If the phone couldn't read your saved login at start, members-only songs in Liked and their saved copies stay; before, they were removed.
- An album opened from **Playing from** keeps its Single or EP label and its year.
- The sleep timer's wheel works with TalkBack: moving through the times reads each one and changes nothing until you tap.
- "Sleep timer" is said only once the player has it.
- **Playing from** a local album opens it again; once its songs are gone from your folders, it's plain text.
- After updating from 1.7, **Playing from** Liked, Recently played or Local opens it straight away.

## [1.8.0] - 2026-12-11

### Added
- **Start radio** in a song's ⋯ menu, with Autoplay on: that song, then similar ones.
- **Sleep timer** in Now Playing's ⋯: 5 minutes to 2 hours, or the end of the track. The music fades out, then pauses.
- After you swipe the app away, **Play** on headphones, Bluetooth, a car or the widget picks up where you left off.
- **Normalise volume** in Settings → Playback: tracks play at an even volume (loud ones are turned down).

### Changed
- Tap **Playing from …** in Now Playing to open that list.
- No Google Safe Browsing checks: the app only loads its own pages and a few allowed sites.

### Fixed
- Opened offline, a genre on Home no longer shows songs posted since, once you're back online.
- If the app was closed mid-save, what you were playing comes back next time.
- Android 7: the app no longer stays offline after Wi-Fi comes back.

## [1.7.1] - 2026-12-10

### Changed
- Opened offline, Home's saved list stays as it is once you're back online; **N new tracks** or a pull brings the live one.

### Fixed
- The widget or a theme change could, rarely, make the app forget the queue it had just saved.
- After the player closed, a late network change could keep the phone awake for a while.

## [1.7.0] - 2026-12-10

### Added
- Your theme's colours on the launch screen (Android 12 and newer), the home-screen widget and, with **Match app icon to theme** (Settings → Theme), the app icon. The icon changes once you've left the app with nothing playing.
- Local albums and artists have a ⋯ menu (on their page, or hold their cover or row) with **Add to queue** and **Add to playlist**, and a local song's has **Go to album** and **Go to artist**.
- **Show all** on a local artist with more than 10 albums.
- **Remove from Recently played** in a song's ⋯ menu there, with Undo.

### Changed
- Up next can turn Autoplay off where its tracks show: **[Turn off]** on Autoplay, **[Turn off Autoplay]** on a song's Similar tracks.
- A song tapped on Home or in Search plays as its radio, and Now Playing says so: "Playing from *song* radio".
- A local artist's songs go album by album, newest album first, each in track order.
- Tapping the home-screen widget opens Now Playing.
- When Global finds nothing, Search offers **Search the Jukebox for …**.
- Searching the Artists tab shows each artist's track count.
- Adding to a playlist that has some of the tracks says how many went in: **Added 8 of 12 to Road trip**.
- Installed from F-Droid, **YouTube changed something** says to update in F-Droid.
- Clearer words for Settings → IPv4 and Gapless playback, Top picks (**past 30 days**) and **Redial**.

### Fixed
- Home opened offline keeps your place in the saved Jukebox when the connection comes back.
- An artist page opened offline shows their Jukebox tracks kept on this phone.
- After **N new tracks**, a genre page you'd opened before shows the new tracks too.
- An album opened from an artist page keeps its year.
- Searching inside a Global album or playlist searches all of it, not just the part loaded.
- The playing song opens Now Playing, instead of starting over, when found with Search inside its own playlist or album, or tapped in its list after the app was reopened.
- A song you queued twice no longer keeps its **+** after it leaves **Queued by you**.
- The song the widget shows stays out of phone backups.

## [1.6.0] - 2026-12-09

### Added
- A home-screen widget in CyberJuke's look: the song playing with its cover and a `[██████░░░░] 1:42` bar, play, pause and skip. A title too long to fit scrolls, and it changes layout as you resize it.

### Changed
- The name box for a new or renamed playlist shows a faded **Playlist name** inside it, instead of a NAME label above it.
- Tapping the song that's playing in another list (a playlist, **Recently played**) starts it over and plays that list from it, as tapping any other song does.

## [1.5.3] - 2026-12-06

### Changed
- Messages at the bottom of the screen stay 3 seconds, so a short one like **Added to Liked** no longer flashes by. Ones with **Undo** still stay 4.

### Fixed
- Dragging a song to reorder (Up next, Edit tracks) swaps it with the next one halfway over, so a taller row no longer gets stuck below a shorter one.
- Playing a song far down **Recently played** no longer scrolls the list back to the top.
- Turning **Autoplay** off on a shuffled song's radio keeps the right songs as played, even after the song you shuffled from was removed.

## [1.5.2] - 2026-12-05

### Changed
- Track rows credit the poster as **@name**, so the genre tag has room instead of shrinking to a letter.

### Fixed
- On Wi-Fi that Android marks "Connected, no internet" (common with a VPN, Private DNS or a strict firewall), the app tries the network instead of saying you're offline.
- **Shuffle** on a list of more than 2,000 songs picks from the whole list, not just the 2,000 around where it starts.
- Up next's heading has its space back before **· Shuffled** and **· Repeat**.

## [1.5.1] - 2026-12-05

A hotfix for 1.5.0.

### Fixed
- **Settings → Updates** works again on networks that share one internet address (common with many ISPs), where it kept saying "Couldn't check".
- A queued track that's playing stays under **Queued by you** in Up next, highlighted, instead of moving into the list.
- **Play** and **Shuffle** on a long Global album wait while it loads, and no longer cut off a song you start meanwhile.

## [1.5.0] - 2026-12-04

The player now works the way the major music apps do.

### Added
- **Up next shows the whole queue**: what you queued (**Queued by you**), then your list whole, then **Autoplay**. Drag any track by its handle, remove it with ✕ (with Undo), or tap one further down to play it there. **[Save as playlist]** saves it all.
- **Add to queue** and **Add to playlist** for a whole album or playlist, from its ⋯ or by holding its cover.
- **Remove from <playlist>** and **Remove from Up next** in a track's menu; **Undo** after deleting a playlist.
- Queued tracks show a **+** wherever they're listed.
- **Radio**: an on-air card with **Scan**, **All | YM | ZM** bands, and **‹ ›** in Now Playing to move along the dial.
- **Liked** says how many tracks play offline, and fades the ones not saved yet.
- While paused, swipe the mini player sideways to close the player (with Undo).
- Now Playing's header stays on top and names the track as you scroll; an arrow takes you back up.
- Pull to refresh on Global albums and playlists; a light touch cue when you hold or drag.

### Changed
- **Shuffle** and **Repeat** work as in most music apps: Shuffle plays the current track first and mixes the rest; Repeat all is for lists.
- **Autoplay** off means off: a tapped track plays alone. Stations and Shuffle the Jukebox keep going regardless.
- A queued track plays once and leaves the queue; Previous goes back a track only in the first 5 seconds.
- One word for each thing throughout: "tracks", "Liked", "Top picks", "Audio cache", **[Show all]**, "Now Playing", "Up next".
- Empty screens always offer a clear next step; errors and offline states share one layout.
- Messages with **Undo** stay while you scroll; no animations anywhere.
- Back returns to where a button took you from; Settings returns to where you opened it.
- Better TalkBack: one name per button, headings read, focus lands where you'd expect.

### Fixed
- A Global track paused for hours resumes where it was.
- Offline, Next and Previous find saved tracks further away, and unsaved tracks can't be queued.
- Choosing a Local music folder no longer closes the app.
- **Play** and **Shuffle** on a long Global album play all of it.
- Many smaller layout fixes on narrow phones (320 px).

## [1.4.0] - 2026-11-04

### Added
- **Local music**: play folders you choose on your phone (Settings → Local music), as tracks, albums and artists, offline and likeable.
- **Playlists**: make your own from any tracks, then play, reorder, rename or delete them in Library.

### Changed
- Library is a list of Liked, Recently played, Local and your playlists, or a grid of tiles.
- Liked and Local sort Newest or A–Z, with letters beside the scroller.
- Up next's heading says when Shuffle or Repeat is on.

### Fixed
- Artists with a comma in their name ("Earth, Wind & Fire") stay one artist.
- A phone clock set hours ahead no longer gets playback refused.
- Narrow-phone and keyboard focus fixes.

## [1.3.6] - 2026-10-31

### Changed
- **Offline, Home still leads to music**: Shuffle plays your saved liked tracks, and Latest lists the Jukebox kept on the phone. Search works offline too.
- Saved liked tracks have their own space, outside the cache size, with their covers and lyrics, so they play and show offline.
- Settings is briefer: About folds How it works and Credits away.

### Fixed
- Offline, Next, Previous and the end of a track go to the next saved liked track.
- Saving liked tracks survives Wi-Fi drops, expired links, Battery Saver and Doze.
- Many offline messages are clearer, and screen readers hear when the connection is back.

## [1.3.5] - 2026-10-30

### Added
- **Shuffle** and **Repeat** on the notification and lock screen.
- Hold a track in the queue for its menu; **Remove from queue** with Undo.
- Searching the Jukebox finds artists too.

### Changed
- The queue shows the whole list as it plays; tap any track to play from there.
- Shuffle and Repeat work like the music apps you know.
- Settings come in smaller groups: Playback, Content, Storage, Network.

### Fixed
- Autoplay keeps going for hours after you swipe the app away.
- With Crossfade on, Next during a fade carries on from where it is.
- Better TalkBack reading of track rows and confirm sheets.

## [1.3.4] - 2026-10-29

### Added
- **Settings → Support → Buy me a coffee** opens CyberJuke's Ko-fi page.

## [1.3.3] - 2026-10-29

### Changed
- Home's Shuffle follows the genre you picked, and keeps going with more random tracks from it.

### Fixed
- Repeat no longer empties Up next.
- Genre chips with more than one word show their tracks again when signed out.

## [1.3.2] - 2026-10-29

### Fixed
- Opening a page no longer shows bits of the previous screen.
- Covers no longer flash bright while loading in dark themes.

## [1.3.1] - 2026-10-28

### Changed
- Android 13+'s back-to-home animation on Home; the jukebox icon in the status bar.
- Search, Genres, Artists and genre pages open faster; taps respond sooner.

### Fixed
- Every button shows its press on a quick tap.
- The status and navigation bars follow the theme, with no flash or shift on launch.
- A post with several tracks lists them in the post's order.

## [1.3.0] - 2026-10-27

### Added
- **Signal Radio**: a Radio tab with the curated SIGNAL stations by hyphen8d, each an endless shuffle.
- **Jukebox MP3s** (from latex.gg, new in Cyberspace 4.0) play like any other track.

### Changed
- Settings moved from the tab bar to the top right of Home.
- Liked tracks download on Wi-Fi only, unless you allow mobile data.
- On Android 12+, settings go into your Google backup only when it's end-to-end encrypted.

## [1.2.0] - 2026-10-19

### Added
- **Listening cache** (128–512 MB): what you play and the next track stay on the phone, so a weak signal doesn't stop the music.
- **Liked tracks play offline**, saved on Wi-Fi.
- **Crossfade** and **Gapless playback**; **Auto** audio quality that follows your connection.

### Changed
- Offline, the app says plainly what still plays; lists on screen stay, with what can't play dimmed, and refill once you're back.
- Smoother playback on weak connections; a lost signal waits and resumes by itself.
- Update checks are off until you turn them on.

### Fixed
- A flaky connection no longer skips good tracks or stops playback.
- Lists that time out offer Retry, and reload by themselves once you're back.

## [1.1.2] - 2026-10-10

### Build
- Builds with Debian's Node.js too, as F-Droid does. No changes in the app.

## [1.1.1] - 2026-10-10

### Changed
- Members-only tracks you liked or played come back when you sign in again.
- No notification permission prompt on the first play.

### Fixed
- Scrolling from the seek bar no longer moves it; swiping Now Playing down is smooth.
- A failing stream server gets a fresh link instead of retrying the dead one.

## [1.1.0] - 2026-10-09

### Added
- **Settings → Updates** checks GitHub for new releases (never for F-Droid installs).

### Changed
- Starring and liking respond at once; one message at a time, swipe to dismiss.
- Now Playing and Library do much less work while music plays.

### Fixed
- After Android stopped the app, the notification, the queue and Recently played come back right.

## [1.0.2] - 2026-10-09

### Added
- The app reopens on what you last played, paused at the same spot.
- Tapping the notification opens Now Playing.

### Fixed
- Music keeps playing if Android reclaims the app's page in the background.
- Dragging the seek bar seeks once, when you let go.

## [1.0.1] - 2026-10-09

The same app as 1.0.0, signed so F-Droid can ship the GitHub APK.

## [1.0.0] - 2026-10-09

The first stable release.

### Added
- The Cyberspace Jukebox as a music app: Latest, Most saved, Shuffle the Jukebox, genres and artists, and Search (Here, Jukebox and Global).
- Background playback with notification, lock screen and headset controls.
- Now Playing with synced lyrics and Up next; **Autoplay** of similar tracks when a list ends.
- Liked tracks, Recently played, favourite genres and artists, and Undo.
- Optional sign-in for members-only tracks; eight Cyberspace themes.

### YouTube
- "YouTube is limiting requests" happens far less: an **IPv4** setting (Auto by default) switches a network to IPv4 and retries; a block pauses instead of skipping, and resumes by itself.
- Each track costs YouTube 2 requests instead of 5.
- A daily canary checks YouTube and opens an issue when parsing breaks.

### Security and releases
- **CyberJuke Preview** is a separate app with its own key; the committed debug keystore is gone.
- Releases are built unsigned with no credentials, then signed in a protected job; actions are pinned and Gradle is checksum-verified.
- Reproducible builds and F-Droid metadata, ready for F-Droid.
