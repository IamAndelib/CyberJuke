# Changelog

## [Unreleased]

### Added
- The launch screen opens in your theme's colours (Android 12 and newer).
- The home-screen widget takes your theme's colours.
- **Match app icon to theme** (Settings → Theme): the home-screen icon in your theme's colours. It changes once you've left the app with nothing playing.
- **Show all** on a local artist with more than 10 albums: every album as a grid, as on Global artists.
- A local song's ⋯ menu has **Go to album** and **Go to artist**, here on the phone.
- Local albums and artists have a ⋯ menu (on their page, or hold their cover or row): **Add to queue** and **Add to playlist**, as Global albums have.
- **Remove from Recently played** in a song's ⋯ menu there, with Undo, as a playlist's Remove.

### Changed
- Home opened offline keeps your place in the saved Jukebox when the connection comes back, instead of jumping to the top; pull down to refresh it.
- Installed from F-Droid, **YouTube changed something** says to update in F-Droid instead of linking to GitHub.
- Adding an album or playlist to a playlist that has some of its tracks says how many went in, e.g. **Added 8 of 12 to Road trip: the rest were already in it**.
- When Global finds nothing but the Jukebox has matches, Search offers **Search the Jukebox for …**, as the Jukebox offers Global.
- An album opened from an artist page keeps the year its card showed.
- Searching the Artists tab shows each artist's track count, as searching Genres does.
- Clearer words: Settings → IPv4 and Gapless playback say what each choice does; Top picks says **past 30 days** (what it always showed) instead of this month; **Redial** says when there's still no carrier.
- Up next can turn Autoplay off where its tracks show (**[Turn off]** on Autoplay, **[Turn off Autoplay]** on a song's Similar tracks), as **Autoplay is off. [Turn on]** turns it on.
- After the **N new tracks** button, a genre page you'd opened before shows the new tracks too, as Home and Search do.
- An artist page opened offline shows their Jukebox tracks kept on the phone (dimmed, as in Search), and says No carrier only for their Global tracks and albums.
- Searching inside a Global album or playlist searches all of it, loading the rest first, as on an artist page; it found only the part already loaded.
- A song tapped on Home or in Search plays as its radio, and Now Playing now says so: "Playing from *song* radio", as Up next's "Similar tracks" does.
- A local artist's page lists their songs album by album, newest album first, each in track order, and **Play** goes the same way, instead of A–Z by title.
- Tapping the home-screen widget opens the song on **Now Playing**, as tapping the notification does, instead of the home screen.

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

### Added
- Press and hold any track in Up next but the one playing, a suggestion too, and its menu offers **Remove from Up next**, below **Add to queue**, or **Remove from queue** in its place for a track you queued.
- In a long Up next, an arrow button (like back to top) appears over Now Playing once you've scrolled down past the player; tap it to jump back up to it.
- After you delete a playlist, **Undo** brings it back where it was, with all its tracks.
- A track waiting under Queued by you shows Up next's accent **+** before its title wherever it's listed (Home, an album, a genre or artist page, Search, Liked, a playlist, Recently played, Local), so you can see what you queued from where you queued it; TalkBack says "queued". The **+** goes once it plays or you remove it.
- Now Playing's header (˅, "Now Playing", where the music comes from, ⋯) stays at the top while you scroll down Up next. Once the track's title has scrolled under it, the header names the track ("Title · Artist"), scrolling along like the title does when it's too long for the line, so you always see what's playing; back at the top it says "Playing from …" again.
- An empty playlist and an empty **Recently played** offer **Browse the Jukebox**, as an empty Liked does, so there's always a next step.
- Back undoes a button that took you to another tab: after **Browse the Jukebox**, Now Playing's "On Signal Radio" or "On this phone", the offline line's Library or a message's **[Open]**, one Back returns to the tab and page you were on (any page you opened there afterwards closes first) and closes the page it opened, instead of going to Library's list, to Home or out of the app. Tapping the tab bar works as before.
- An album's page and a playlist's page have ⋯ by the title with **Add to queue**, which puts all its tracks under Queued by you, in order ("Added 12 tracks to queue"), and **Add to playlist**, which adds them all to another playlist or a new one. On a playlist these come before Edit tracks, Rename and Delete playlist. A Global album or playlist that is longer than what has loaded loads the rest first. Offline, Add to queue adds the saved tracks only. Like a track's **Add to queue**, it has no Undo: remove a track from Up next to take it out.
- **Liked** says under its title how many of its tracks play offline, beside the count: "42 tracks (30 playable offline)", or just "42 tracks" once every one is saved. The tracks not saved yet are faded there, also online, so you can see what won't play without a connection; they still play when you tap them.
- While paused, swipe the mini player sideways to close the player: the music stops for good, the notification goes, and the app no longer reopens on that track. **Undo** on the message ("Player closed") brings it back as it was. Paused, Now Playing's ⋯ has **Close player** too, also for TalkBack. While a track plays, a sideways swipe does nothing, and swiping up still opens Now Playing.
- Holding a track, picking one up in Up next and scrubbing A–Z give a light touch cue, following your phone's Touch feedback setting.
- Pull down on a Global album or playlist page to refresh it, as on an artist page: it asks Global for the album again.
- A track's menu scrolls a title too long for its header, as Now Playing does, instead of cutting it with "…"; a title that fits stays still.
- Press and hold a track on one of your playlists, or tap its ⋯, and its menu offers **Remove from <playlist>** ("Remove from Night drive"), with **Undo**, without going into Edit tracks.
- Press and hold an album or playlist anywhere, a cover on an artist page, a Global album or playlist in Search, or one of your playlists in Library (a row or a tile), and its ⋯ menu opens, as on its page: **Add to queue** and **Add to playlist** (a Global one loads its tracks first), and for your own playlists **Edit tracks**, **Rename** and **Delete playlist** too. A tap still opens it.
- On **Radio**, **All | YM | ZM** at the top shows both bands or just one, and it stays as you left it. Now Playing's "On Signal Radio" still finds its station: if you've hidden its band, Radio switches to it.
- At the top of **Radio**, a card shows the station on air, its frequency and the track playing; tap it to open Now Playing, or to play on when paused. Its round **Scan** button tunes to a random station of the band you're viewing, never the one already on. With nothing on air, the card says "Feeling lucky?" and a tap anywhere on it scans.
- While a station plays, paused too, Now Playing's "On Signal Radio" card has **‹** and **›** either side: they tune to the station before or after it on the dial, YM and ZM together, going round from the last back to the first. A station's track played from Liked or a playlist shows the card without them, so a stray tap can't replace that list.

### Changed
- On **Radio**, a station's tagline shows whole, on up to two lines, instead of ending in "…".
- Tapping the track that's playing in another list, say in Recently played while it plays from Home, now plays that list from it, as tapping any other track there does, and the track goes on from where it was instead of starting over. In the list it's playing from, and in any list while offline, the tap still opens Now Playing, or resumes it when paused.
- **Add to queue** on a track already ahead in Up next, a suggestion too, moves it under Queued by you instead of adding it a second time.
- A track waiting under Queued by you offers **Remove from queue** in its menu instead of **Add to queue**: held in Up next, also where it is further down the list, and from its ⋯ anywhere else (Home, Search, an album…).
- Shuffle now works the way most music apps do: turning it on puts the track playing first, then the tracks you queued, and mixes the rest; turning it off goes back to the list's order at that track.
- **Repeat all** is for lists such as an album or a playlist, as most music apps have it: on a track you tap on Home or in Search, a station or Home's **Shuffle**, Repeat goes between off and one, also from the notification, and starting one with Repeat all on turns it off.
- A station and Home's **Shuffle** keep going whatever the Autoplay setting, and the tracks they line up are part of Up next rather than suggestions. Home's **Shuffle** starts with 25 tracks, and more follow. A track you tap on Home or in Search keeps going with similar tracks while **Autoplay** is on; with it off, Autoplay off means off: the track plays alone and stops at its end, and turning Autoplay off while one plays removes the similar tracks it lined up (not the ones you queued). After a list such as an album or a playlist, Autoplay adds suggestions, and they show at the bottom of Up next under Autoplay.
- Starting something new starts with Shuffle off, unless you start it with **Shuffle**; the tracks you queued still play next.
- A track you queue plays once, as in Spotify: it leaves the queue as soon as another track plays (it stays in **Recently played**), so **Previous** while it plays goes to the track before it, and **Repeat all** doesn't bring it back.
- A suggestion you tap in Up next plays where it is, as any other track does, and the suggestions that follow come from it.
- The track playing has ✕ and a drag handle in Up next, like every other track: ✕ skips to the next track and takes it out of the list (on the last track it stops on the first, or plays the first with **Repeat all**; Undo plays it again), and dragging moves it while it keeps playing. Any track can now be dragged past the one playing.
- With **Repeat all**, Up next ends with the track it goes round to ("↻ Then from the top: …"), so the last track no longer shows an empty Up next.
- **Previous** goes back a track only in a track's first 5 seconds (before, 3); after that it restarts the track.
- Up next shows the whole queue, as the major music apps do. As in Spotify, the tracks you queued come first, under **Queued by you**, since they play next; then your list whole, under one heading, the tracks that played above the one playing, marked in its row as on Home, and the rest below; then **Autoplay**. A track you tap further down plays where it is and the mark moves there; nothing above or below it disappears, and the tracks you queued stay next. Suggestions and a station's next tracks appear at the bottom as they load, and "Loading…" shows only while more is really loading. Up next has no heading and no track count of its own, which jumped as tracks came: it starts with **[Save as playlist]** on a row of its own, then its first heading, and your list's heading says when Shuffle or Repeat is on ("Next from Thriller · Shuffled · Repeat all").
- Offline, **Previous** goes back to the nearest saved track, from the notification and Bluetooth too, and restarts the track when there is none.
- Now Playing says only where the music comes from ("Playing from …", or just "Autoplay" while a suggestion plays), without "3 of 8": Up next changes as you add, move and suggest, so a count would not stay true.
- **Undo** after ✕ in Up next puts a track back exactly where it was, as what it was: one of your list's tracks stays in your list, even with Autoplay off, and a suggestion stays a suggestion.
- After you move a track in Up next, or **Undo** in Up next, Liked or a playlist, the track glows faintly at its place for a moment, so you can see where it went; in Up next a screen reader says it too ("Moved to 3 of 25", "Back at 3 of 25").
- **[Save as playlist]** saves the whole queue, in the order it plays.
- Library's subtitle reads "Your music": it holds your playlists and Jukebox tracks, not only what's on the phone.
- Liked and Recently played show how many tracks they hold under their title ("24 tracks") instead of "Library".
- A track's row says who shared it as "posted by @name", as Now Playing does, so it doesn't read as the artist. On a narrow phone the genre tag is shortened first, so the name shows whole.
- A playlist's ⋯ menu has clearer icons: up and down arrows for **Edit tracks**, a pencil for **Rename playlist** and a bin for **Delete playlist**.
- A page title too long for the top bar on a narrow phone, such as Recently played beside [Clear], is set a little smaller, so more of it shows (often all).
- **Settings → About → Credits** names Metrolist, whose queue the player follows.
- A track you find with **Here** in Search, inside an album, a playlist or Liked, plays that list from the track, as a tap on the page does, instead of starting a radio. Found from Library, it plays the first of your lists that holds it (Liked, then a playlist, then Local); found from Radio, its station, starting with that track.
- Back from Settings takes you to where you opened it, such as Library → Local after **[Local music settings]**, instead of always to Home, with TalkBack back on the button that opened it.
- **Local** is always in Library, so you can find your phone's music before turning it on in Settings: its **Add folder** turns it on.
- Search in Library finds the tracks in your playlists and your local tracks too, not only Liked and Recently played.
- While Search is still indexing the Jukebox, or when the Jukebox couldn't load, what you type can already be searched in Global: **Search Global for …** shows under "Indexing the Jukebox…" or the error.
- Android Back while you edit a playlist's tracks ends the editing first, as **[Done]** does; the next Back leaves the playlist. Either way TalkBack lands on the playlist's ⋯ button.
- Now Playing's "On this phone" and "On Signal Radio" boxes now go where they say, as "Posted by" does: a local track's opens **Library → Local**, and a station track's opens the **Radio** tab at its station. A Global track's "From Global" is a plain line instead of a box that did nothing when tapped.
- The app uses one word for each thing: "tracks" everywhere instead of "songs" (counts, messages, menus, Settings), "Liked" instead of "Liked songs" ("Added to Liked"), and **[Show all]** instead of **[See all]** on an artist page.
- Now Playing's list below the player is called **Up next** (TalkBack says so), and its button is **[Save as playlist]**. "Queue" now always means the tracks you queued: removing one of those says **Remove from queue** ("Removed from queue"), while removing any other track in Up next, a list's, a station's or a suggestion, says **Remove from Up next** ("Removed from Up next"). ✕ says which to TalkBack too. **Undo** works for both.
- Up next's rows have a handle (⋮⋮, six dots) at their edge, after ✕, instead of ↑ ↓: hold it a moment until the track lifts, then drag it within its heading, and the title gets more room. A quick swipe that starts on the handle scrolls Up next, as anywhere else, and moves nothing. With a mouse, just drag it. A tap on the handle, quick or slow, opens the track's menu with **Move up** and **Move down** (for TalkBack too); holding the row itself opens its menu without them, as the handle is enough. From a keyboard, ↑ ↓ on the handle move it.
- Now Playing's ⋯ for the track playing no longer offers **Add to queue**: it is playing already.
- In Up next, the tracks after one you tapped on Home or in Search are headed **Similar tracks**, which is what they are, instead of "Next from Home · Latest". A list's still say "Next from <list>", and a station's or Shuffle the Jukebox's theirs.
- When Up next says "Autoplay is off.", a **[Turn on]** beside it turns Settings → Autoplay back on, and suggestions or similar tracks load as usual. The line shows only where Autoplay would add tracks: not for a station, your own music, offline or under Repeat.
- Your list's heading in Up next says **Repeat one** ("Next from Thriller · Repeat one") instead of "Repeat song", as the Repeat button and the notification do.
- With Shuffle on, the tracks under Queued by you keep their handle in Up next, so you can still reorder what you queued (they are never shuffled); the shuffled tracks show only ✕.
- With TalkBack, after ✕, or **Add to queue**, **Remove from queue** or **Remove from Up next** in a held row's menu, in Up next, focus goes to the row next to it, or to the track's title in the player when none is left, where a double tap plays or pauses nothing by surprise.
- Section headings start with "//", like Up next's labels ("// ALBUMS", "// ACCOUNT"), instead of ">".
- **Settings → Network → IPv4** explains itself plainly: "If tracks often fail to play, try Always."
- Every setting is explained in one short line: **Autoplay** now says only "When a list or a track ends, similar tracks keep playing."
- Signed out, **Settings → Account** shows **[+] Sign in to Cyberspace (optional)** instead of the whole form: it opens the email and password fields in place, and tapping it again (**[-]**) folds them away, as **How it works** does.
- A message with a button, such as **Undo** or **Settings**, stays its 4 seconds while you scroll or tap elsewhere, so you can look for what changed and still undo it. It goes when its time is up, when another message comes, or when you use its button. Messages without a button still go as soon as you touch the screen.
- When your Cyberspace login expires, **Settings → Account** says so ("Your Cyberspace login expired. Sign in again.") until you sign in again or tap **[Dismiss]**, also after the app restarts, so it isn't missed with the message.
- Home's **Most saved** is now **Top picks**, and what plays from it says "Playing from Home · Top picks".
- In **Settings → Storage**, the Recent songs cache is now the **Audio cache**, and the setting that saves liked tracks on any network is **Save liked tracks on mobile data**.
- Now Playing goes by one name: the mini player opens Now Playing, ˅ closes it, and Up next's arrow takes you back to the top of Now Playing (TalkBack says so too). **Close player** in ⋯ still stops the music.
- "Playing from …" names every source the same way: "Home · Latest", "Home · Top picks", "Jukebox search", "Global search", "Shuffle the Jukebox".
- Up next's headings read "Next from <list>", without a colon.
- With nothing next yet, Up next says "Loading…", with a spinner, while more is loading (similar tracks with Autoplay on, a station's or Home's **Shuffle**'s next tracks whatever the setting), instead of "Nothing queued. ⋯ → Add to queue plays a track next."; when nothing more is coming (a load that failed or found nothing, Repeat one, music from this phone, offline), it says nothing.
- Search's Global mode says **Search Global** ("Search Global for “…” →").
- The words are more consistent throughout: "this phone", "Recently played", "Favourites", counts with their unit (a day in Recently played says "2 tracks"), versions with a "v" ("CyberJuke v1.6.0 is available."), titles in curly quotes in messages, a station's info sheet that ends with **[Close]**, and a list that couldn't load says what didn't instead of the server's own message.
- With TalkBack, every sort and order choice (Home's Latest | Top picks, Genres' and Artists' Popular | A–Z, Liked's and Local's Newest | A–Z) is read as a radio button in a group ("A–Z, radio button, 2 of 2") rather than as a tab.
- One label for each way a list shows more: an artist page's Jukebox tracks grow in place with **[Show 20 more]** (how many more appear) instead of "[Show all 25]"; **[Show all]** opens a page of its own (an artist's albums, singles…), and **Load more** fetches the next page (Top tracks, Global lists).
- Adding to a playlist ("Added to Night drive", also "Added 10 of 40…" when it fills up) no longer offers **Undo**, as adding to Liked, the queue or Favourites never did: **Undo** is for what you take away. To take a track out again, hold it on the playlist (**Remove from …**) or use **Edit tracks**.
- A playlist you make from **Add to playlist → New playlist** (a track's ⋯, an album's ⋯ or **≡+**) or with Up next's **[Save as playlist]** says "Created Night drive" with **[Open]**, which opens it in Library; you stay where you were. Before, New playlist said "Added to …" with an Undo that emptied it. Library's own **[New playlist]** still opens the new playlist at once.
- Search's **[Clear all]** under Recent searches asks first ("Clear recent searches?", **Clear 3 searches** or **Cancel**), as Recently played's **[Clear]** does, and **Undo** still brings them back. A single recent search's ✕ now offers **Undo** too ("Removed “neon”"), which puts it back in its place.
- A playlist's **Edit tracks** has Up next's handle (⋮⋮, six dots) instead of ↑ ↓: hold it a moment until the track lifts, then drag it to its new place; a quick swipe that starts on it scrolls, and with a mouse you just drag. A tap on the handle opens the track's menu, with **Move up** and **Move down** (for TalkBack too; only from the handle), and from a keyboard ↑ ↓ on the handle move it. ✕ still takes a track out, with **Undo**.
- **Liked** shows how many tracks it holds once, under its title: the Newest | A–Z row no longer repeats it.
- Each day in **Recently played** is headed like every other section ("// TODAY", its count on the right), instead of a heading of its own with a rule under it.
- An empty screen's main next step is always a button you can't miss (**Browse the Jukebox**, **Add folder**, **New playlist**, Top picks' **Show all time**), and anything else it offers is a **[link]**: Local's "No music in these folders" has **Add folder** as a button, with **[Local music settings]** under it.
- Local's **Tracks | Albums | Artists** is the same slim row as the kinds in Global search (songs | albums | artists | playlists), instead of a boxed switch of its own: one look for choosing what kind of thing a list shows.
- Every row that opens a page ends in the same small arrow (›): Global search's albums, playlists and artists, and Search's genres and artists, as Library's lists do.
- When something from Global can't load, it's laid out like every other error: **[ NO SIGNAL ]**, a title ("Global isn't answering"), what went wrong, then **Retry**.
- With TalkBack or a keyboard, a page that opens starts at its name ("Synthwave"), also from a menu's **More by …**, and **Back** puts you back on the tile, row or ⋯ that opened it instead of at the top of the screen; when that has gone (a genre you starred moves into Favourites) or was in Now Playing, on the name of the screen you're back on.
- With TalkBack, Now Playing's **Shuffle** and **[lyrics]** and the ★ on genres and artists keep one name ("Shuffle", "Lyrics", "Favourite Synthwave") and say whether they're on, as ♥ does, instead of changing what they're called. **Repeat**, with three settings, says which: "Repeat off", "Repeat all", "Repeat one". **[lyrics]** keeps its label and lights up while the lyrics show, instead of turning into [art].
- With TalkBack, every back arrow is called "Back" (Search's was "Close search", an artist's **[Show all]** page's "Back to <artist>"), and Now Playing's ⋯ says what it's for ("More options for <title>") and that it opens a menu, as every other ⋯ does.
- Messages at the bottom, the offline state (**[ NO CARRIER ]**) and Home's new-tracks button appear at once, with no slide or fade, as everything else in the app does. The new-tracks button also goes at once, once the new tracks have loaded, instead of fading away.
- Offline, **Play** and **Shuffle** on a list, and Home's **Shuffle**, are dimmed like the tracks when nothing under them is saved to play offline (TalkBack says "disabled", then "no carrier · connect to play"); a tap still says why. Everything that can't be used right now is dimmed the same way.
- Messages stay one of three lengths: short notes such as "Signed in as …" and "Signed out of Cyberspace" briefly, most a little longer, and those with a button, or a lot to read, 4 seconds.
- Settings' buttons follow one rule: the main action of a card spans it (**Sign in**, **Buy me a coffee**), and any other is as wide as its label, at the left (**Clear cache**, **Add folder**, **Sign in to Cyberspace (optional)**).
- Settings' switches say **Off** and **On**, as Crossfade's **Off** does, instead of OFF and ON.
- In Now Playing, the genre under the title is a rounded chip, like Home's genre chips, as tapping it opens the genre, instead of looking like the plain genre labels in lists. It stays the same small size, so nothing below it moves down.
- With TalkBack, **Settings → Account**'s **[Show]** beside the password is "Show password" and says whether it's on, instead of turning into [Hide]; it lights up while the password shows.
- When Global can't be reached, album, playlist and artist pages say "Couldn't reach Global" instead of naming Global search.

### Fixed
- A Global track paused for hours goes on from where it was when it plays again, instead of sometimes starting over.
- Offline, the dimmed rows are easier to read in every theme. On a small phone (320 px wide) the five tab labels no longer run together.
- On an artist page, when **More by** or **Albums** can't load, it says so ("Couldn't load more by this artist.") instead of that Global search isn't available on this network; offline it says it needs the connection to load them, not to search Global.
- A name you start typing the moment the New playlist or Rename sheet opens is no longer wiped (on a busy phone the field could clear itself a moment after it showed).
- After you tap a suggestion in Up next and go back with **Previous**, your list's tracks stay under their own heading instead of under Autoplay. When suggestions and your list's tracks take turns, each gets its heading again.
- Turning off NSFW now removes NSFW tracks the app lined up anywhere ahead in Up next, not only the first 50.
- On Radio, the station on air, paused, says "on air, paused: tap to play" and its info button says **Play**; before they said to open Now Playing, though a tap plays it.
- Offline, a tap on a station that isn't on air is always refused ("No carrier"), as the dimmed row says. Before, one could still tune in when the track it began with happened to be saved.
- Home's genre **Shuffle**, tapped before the genres have loaded, plays 25 tracks like any other Shuffle. Before, signed in, it could line up every members-only track of that genre.
- Offline, **Next** finds a saved track even when it is more than 50 tracks further on, instead of refusing.
- **Add to queue** tapped the moment the app reopens adds the track to what it reopened with. Before, it could replace all of that with just that track.
- Offline, **Add to queue** on a track that isn't saved is refused while something plays too, as it already was with nothing playing. Before, it went into the queue but couldn't play when its turn came.
- On a narrow phone a section heading such as "// SHARED ON THE JUKEBOX" wraps onto a second line instead of being cut short with "…", and what sits beside it ("25 tracks", **[Clear all]**, **[New playlist]**) stays on one line.
- An artist's **[Show all]** page that comes back empty ("No albums found") offers **Retry**, which asks Global again, instead of "Try again later." with nothing to tap.
- Signed in, a members-only track in Up next shows **[members]**, as it does in every other list.
- With TalkBack, a title too long for its line (in the mini player, Now Playing and its pinned header) is read once, not twice while it scrolls.
- Choosing a folder for Local music no longer closes the app, and stops the music, when Android has closed CyberJuke's screen in the background meanwhile.
- With TalkBack or a keyboard on a message's **Undo**, the message waits for you instead of going after 4 seconds.
- With TalkBack, Up next's headings are read, the track playing says "playing" in every list, a confirm sheet reads its explanation with its title, and **Close player** lands on the page's title instead of nowhere.
- On a small phone (320 px wide) a playlist's "Playlist · 1000 tracks" line wraps instead of running off the screen.
- **Play** and **Shuffle** on a long Global album or playlist play all of it ("Loading tracks…" first), not only the tracks loaded so far.

## [1.4.0] - 2026-11-04

### Added
- Play music from folders on your phone: turn on **Settings → Local music** and choose the folders. CyberJuke reads those and nothing else; the songs show under **Library → Local** as songs, albums and artists (an album in its track order; songs with no album tag make an Unknown album, and an untagged file named "Artist - Title" is read that way), play offline, and can be liked. A local song's artist in Now Playing opens their artist page. Local's **+** adds another folder, and ✕ on a folder in Settings takes it out again (with Undo).
- Local sorts its songs by **Newest** (the latest files first) or **A–Z**, and its albums and artists by **Most songs** or **A–Z**. A–Z groups them under letters, like Genres and Artists, and dragging the scroller shows a small letter beside it so the list stays readable. Each view remembers its order.
- Playlists: make your own from any songs, Jukebox, Global, Radio or your own files, with **Add to playlist** in a song's ⋯ menu, **≡+** in the player, or **Save queue as playlist**. Find them in Library, where you can play, reorder (⋯ → Edit songs), rename or delete them. A playlist's cover is its first four songs' covers.

### Changed
- Liked can show your newest likes first, as before, or **A–Z** under letters, like Local, with the small letter beside the scroller; it remembers which.
- Library is a list: **Liked**, **Recently played**, **Local** and your playlists are rows that open on their own pages.
- Library's button at the top right shows its lists and playlists as a grid of tiles, three to a row, or as a list again; it remembers which.
- Offline, the line at the top says which songs still play (liked, local, or both), and a tap on it opens Library instead of Liked.
- Genres and Artists no longer end with a line explaining them.
- The queue's heading says how it plays, in small letters after a dot: "Queue · Shuffled · Repeat queue" (or Repeat song). On a narrow phone they move under "Queue" when they don't fit; the line below that said "Repeating the queue." is gone.
- In Now Playing, **≡+** and ♥ sit on the artist's line, so a long title has its line to itself.
- An artist with nothing on the Jukebox or on Global (often the uploader named in a downloaded file) gets a 404 page instead of empty sections.

### Fixed
- A Global song's artist opens their page even when searching their name wouldn't find it.
- Artists whose name has a comma stay one artist: Earth, Wind & Fire, Tyler, The Creator, Grover Washington, Jr. and the like no longer split into two in Artists, Now Playing and ⋯ → More by. **Settings → About → Credits** names MusicBrainz and ListenBrainz, where the list of these names comes from.
- Holding down an option in a switch or a row of chips (Settings, Home's genres) tints it instead of filling it, so it no longer looks chosen alongside the one that is.
- With the phone's clock set hours ahead, songs no longer ask YouTube for a new link at every try, which could get playback refused for a while.
- With a keyboard, a focused switch (Settings' choices, Local's Songs | Albums | Artists) shows its focus ring; text fields' edges are easier to see in every theme.
- Now Playing's "4 of 12" counts only the list you started, also once autoplay has lined up more than 50 songs after it.
- A song you play from Recently played shows its title in the highlight colour at the top of the list, like a song played from anywhere else.
- An artist or genre whose name takes three lines on a narrow phone has its ☆ in the middle of the tile, not at its top.
- Held down, Shuffle and the other outlined buttons (Retry, Clear cache…) are tinted, as a held switch is, so the press shows; before they only shifted a little.

## [1.3.6] - 2026-10-31

### Changed
- Opened offline, Home still leads to music: its Shuffle plays your liked songs saved on the phone ("Shuffle liked songs"), and Latest lists the Jukebox kept on the phone from before, the songs that can't play dimmed. With nothing kept, the offline message offers **Liked** when liked songs are saved.
- Offline, Search still searches the Jukebox kept on the phone (its saved liked songs play), and no longer suggests searching Global.
- Liked songs are saved at the best quality (the lowest with Quality on Low), not at whatever Auto had picked at that moment; one you've already played is copied on the phone, with no download.
- Liked songs saved for offline are kept in a space of their own, so the music you stream no longer pushes them out, a smaller cache size no longer deletes them, and they don't count toward it. Saves stop while the phone has less than 1 GB free.
- A liked song you unlike leaves the phone the next time the app starts, so liking it again straight away costs nothing.
- Liked songs saved on the phone keep their lyrics too, so they show offline: ones you haven't opened yet are looked up once in the background, and they no longer make way for other songs' lyrics.
- Settings → Storage: the size is now the **Recent songs cache**, and **Clear cache** empties only the recent songs: saved liked songs stay and still play offline.
- Settings is briefer: About folds **How it works** and **Credits** away until you open them, and automatic update checks just say they check once every 24h.

### Fixed
- With shuffle on, a song whose stream link had to be refreshed (or switched to its fallback) keeps playing, instead of skipping to another song.
- Offline, Now Playing says so in a bar across its top, like the rest of the app, instead of a squeezed line in its header.
- Offline, the end of a list says more loads once you're back, instead of offering a Retry that can't work, and loads the rest by itself when the connection returns.
- Pulling down to refresh Home while offline says to connect first, instead of flickering the list.
- The "new tracks" button on Home hides while offline, where tapping it couldn't load them, and comes back with the connection.
- Offline, songs in Up next that can't play are announced as unavailable to screen readers, and a paused song that can't go on is dimmed like the rest.
- Screen readers hear when the connection is back, as they hear when it's lost.
- Offline, an album, playlist or list of releases says it needs a connection to load, instead of talking about searching Global.
- Liked songs saved on the phone, Jukebox MP3s included, keep their art offline: in Liked and every list, in Now Playing, and on the lock screen and in the notification. Their covers are saved with them, and go when you unlike them.
- Liked songs keep saving after the Wi-Fi drops mid-download, or YouTube's link for one expires: they're tried again instead of being skipped until the app restarts, and a server error is no longer taken as the song being unavailable.
- Saving liked songs is sturdier: it waits while Battery Saver or Doze holds the app's connection back instead of giving songs up, a one-off fault opening the saved songs no longer deletes them, and with more than 2,000 likes the older saved ones stay.
- If the recent songs cache's files on the phone are ever damaged, it starts again empty, instead of staying off (with no liked songs offline) until the app's data is cleared.
- Offline, **Next**, the end of a song, the notification and headphones go to the next liked song saved on the phone, skipping the ones that aren't, instead of saying "No carrier" or stopping; with **Repeat all** it goes round. **Previous** checks the song it really goes back to.
- The automatic update check waits while the phone is offline, and checks once it's back, instead of failing and waiting an hour.
- Signing out while offline no longer leaves the Jukebox empty the next time the app opens.
- Offline, a liked NSFW song hidden by Settings no longer makes the offline bar and Home point to Liked when nothing else there plays.
- Offline with nothing playing, **Add to queue** on a song that isn't saved says why it can't play, instead of "Playing".
- Right after the app opens, liked songs saved on the phone no longer show as not saved, dimmed offline, when one finished saving just then.

## [1.3.5] - 2026-10-30

### Added
- Press and hold a song in Now Playing's queue for its menu (Add to queue, Share, Like, More by…), as in every list.
- The notification and the lock screen have **Shuffle** and **Repeat** buttons, showing the mode they're in; Repeat steps through off, all and one, as in the app.
- Press and hold a song under "Queued by you" in Now Playing's queue: its menu offers **Remove from queue** in place of **Add to queue**, with **Undo**.
- Searching the Jukebox also finds artists: those whose name matches show first, and a tap opens their page.

### Changed
- Now Playing's **Queue** shows the whole list, top to bottom as it plays: the songs you've heard fold away under **[+] Played** (not the ones before the song you tapped, nor ones shuffle moved behind), the playing one is marked as on Home, then what's up next. A tap on any of them plays from there, and with **Repeat all** the top it repeats from is right there. With shuffle on it reads **Queue · Shuffled**; with repeat on it says "Repeating the queue." or "Repeating this song." under its heading, and lists the songs in the order they will play.
- Songs already played can be moved and removed (with **Undo**) like the ones to come, for **Repeat all**'s next lap; ↓ on the last one takes it past the playing song, so it plays next again.
- Tapping a song further down the queue plays it now and keeps the songs you jumped over in Up next, instead of skipping past them; tapping a suggestion keeps the ones after it too.
- Turning shuffle on mixes every song you haven't heard yet, also the ones before the song you started on and a radio's suggestions (after tapping a song on Home, say); new suggestions join in at random, and turning it off puts everything back in order. The ones already played stay behind, and **Repeat all** comes back to them first.
- Repeat works like the music apps you know. A song you tap with repeat on gets its suggestions in Up next instead of playing on its own forever, also from an artist or genre page with a single song, and **Repeat all** loops it with them. **Repeat all** on an album, a genre or any other list loops just that list. **Repeat one** replays the song when it ends, and **Next** moves on as usual; at the very end of a list it is off, as on the notification.
- Suggestions follow a list when it nears its end, instead of being lined up the moment it starts, so an album plays as itself first and a Signal Radio round reads "1 of 50", not "1 of 100".
- Up next's ↑ ↓ ✕ buttons sit side by side, so song titles get more room.
- A page you open (an artist, a genre, an album, Settings) starts at the top; **Back** and the tabs still return you where you were.
- Settings come in smaller groups: Playback, Content, Storage and Network instead of one long "Playback & data".
- An artist page shows their 5 newest Jukebox songs, with **[Show all]** for the rest, so their top songs and albums are close by. Play and Shuffle still play them all.
- Global search's filters (songs, albums, artists, playlists) have a row of their own under the search bar, so all four fit on a narrow phone.
- Other apps can use only the controls CyberJuke's notification shows (play, pause, seek, skip, shuffle and repeat).

### Fixed
- Tapping a song in Up next plays it, also when the music was paused, instead of waiting for you to press play.
- With animations turned off on the phone, a long song title, artist or "Playing from" line in Now Playing wraps to a second line instead of being cut off with "…".
- Autoplay keeps going for hours after you swipe the app away, and picks up again when you reopen it. Before, Jukebox songs, Signal Radio and Home's Shuffle could stop after the songs already lined up.
- Songs you remove from Up next don't come back as suggestions later in the session.
- With Autoplay off, tapping a song on Home, in Search or in Global plays that list on from the song instead of stopping after it, and an empty Up next says "Autoplay is off."
- Offline, autoplay lines up only songs saved on the phone, and Up next dims songs that can't play, as other lists do.
- Home's **Shuffle** plays its random songs without leaving the Shuffle button on, so the next album you play isn't shuffled too.
- Now Playing says what plays: "Playing from Home · Latest" for a tapped song, "Autoplay · similar to …" while a suggestion plays (and "More random picks from …" after Home's Shuffle, "More from CIPHER" on a station's later rounds), and "3 of 12" counts only the list you started, not the suggestions after it.
- Up next says "50+ up next" when more are lined up than it shows, and "Added to queue · plays next" drops "plays next" when other songs are queued first or Repeat one is on.
- While the music waits for the carrier to come back, the play/pause button on headphones stops the wait, as the app's own button does, instead of trying to play.
- With Crossfade on, **Next** during a fade goes to the song fading in and carries on from where it is, instead of starting it again from the beginning.
- With TalkBack, a song row reads its line of details too (saves, members-only, genre, who posted it), and the song playing is announced as current. Removing the only song you queued keeps TalkBack's place in the queue.
- With TalkBack or a keyboard, a question that can't be taken back (Clear history, Sign out, Clear cache) starts on **[Cancel]**, and a Radio station's info on **Tune in**.
- A Global playlist or a genre page with one song says "1 track", not "1 tracks".
- With **Show NSFW tracks** off, Liked and Recently played hide NSFW songs too, as the rest of the Jukebox does. They're kept, and come back when you turn it on.
- Tapping "↑ N new tracks" on Home while on **Most saved** or a genre chip switches to **Latest** and **All**, where the new songs are, and goes to its top, instead of seeming to do nothing.
- Pulling down on an artist page reloads the artist's top songs and albums too, so a page that couldn't load them gets another try.
- An album or playlist from Global says "Connect to the internet to search Global." offline, and "Couldn't load this album." when it fails, instead of messages about the Jukebox and Global search; TalkBack reads it as a page, not a dialog.
- Recently played counts one way: **[Clear]** asks to "Clear 12 tracks", as the tab counts them, instead of counting every play, and the toast says "Listening history cleared".
- Liked songs go by one name: Library's empty list says "No liked songs yet", and with TalkBack the heart in Now Playing is "Like", pressed when the song is liked.

## [1.3.4] - 2026-10-29

### Added
- **Settings → Support → Buy me a coffee** opens CyberJuke's Ko-fi page in your browser, for anyone who wants to support its development.

## [1.3.3] - 2026-10-29

### Changed
- Home's Shuffle follows the genre you picked: with rock selected it reads "Shuffle rock" and plays random rock songs; with All, the whole Jukebox as before. A shuffle now keeps going with more random songs from the same pool, instead of similar ones, while Autoplay is on.

### Fixed
- Repeat no longer empties Up next. After you tap a song on Home or in Search, **Repeat all** loops it together with the songs lined up after it, instead of playing the one song over and over, and **Next** moves on with **Repeat one** (from the last song back to the first, too). Autoplay adds no more while repeat is on, as before.
- Signed out, Home's genre chips of more than one word (alternative rock, hip hop, r&b…) show their songs again instead of "Nothing here yet".
- Turning shuffle off and on again on the phone shuffles anew, as the web does, instead of bringing back the same order as last time.
- Signing in or out no longer reshuffles Home's genre chips for a few seconds while the Jukebox reloads: they change once, when the other list of songs has arrived, and members-only posts still go at once on sign-out.

## [1.3.2] - 2026-10-29

### Fixed
- Opening a genre, an artist, an album or Search no longer shows bits of the screen you came from (its top bar, the stars, the scrollbar) over the new one or through it: pages open at once, as tabs and Back do, after the tile you tapped shows its press.
- Song pictures no longer flash as bright squares while they load in the dark themes; the box stays dark until the picture arrives.
- **[Cancel]** in menus and questions is just the word now: only it shows the press and closes them, not the whole bottom strip.

## [1.3.1] - 2026-10-28

### The app
- Back on Home now shows Android's back-to-home animation as you swipe (Android 13 and newer, where the phone shows it). The app goes to the background as before, and the music plays on. Back still closes menus, Now Playing and pages first.
- The music notification shows CyberJuke's jukebox in the status bar, instead of a plain music note.

### Fixed
- Every button shows its press on a quick tap now, as a slower tap does: the Settings icon, the Back arrows, the search button, the genre or artist in Now Playing, chips, rows, tiles, and buttons that change as you tap them (the Liked/Recent switch, shuffle, repeat, ♥, themes, switches); the tab bar stays as it was. Settings, the Back arrows and buttons that move or clear themselves away (**[Clear all]**, ✕, Up next's arrows and rows, a recent search, Retry) show it for a moment first; everything else changes straight away. With reduced motion on, the press still shows; only its movement is gone.
- Pressed text buttons and **[show]** beside the password have rounded corners like the rest, a pressed **[See all]** no longer hides its own text, and **[Undo]** on a message shows its press inside the message's frame instead of darkening it to its edge.
- Opening the app shows the jukebox on black until Home is ready, on every Android version, and then Home in your theme straight away: a light theme no longer flashes black first.
- The status bar and the navigation bar follow the theme: dark icons on the light themes, light ones on the dark themes, also after turning the phone or switching the phone's dark mode. The screen no longer shifts down just after the app opens, and there's no grey strip at the top or bottom.
- Search opens faster: it draws a screen of the Jukebox first and builds its index after it shows, not in the tap.
- The first visit to Genres or Artists draws a screen of tiles straight away; the rest follow a moment later.
- A genre page shows its songs as soon as it opens, from the ones already on the phone, instead of waiting for Cyberspace.
- **[Play]** on a list starts a moment sooner, and the shuffle and repeat buttons change as you tap them, not when the player answers.
- Tapping a song in a list responds sooner: autoplay picks the songs that follow once the app is idle, not in the tap.
- A post with several songs lists them in the post's own order everywhere, as on Cyberspace; Search and **[Play]** on a whole genre had them backwards.
- Search shows each new query's results from the top, not scrolled to where the last list was.

## [1.3.0] - 2026-10-27

### The app
- **Jukebox MP3s:** since Cyberspace 4.0 a Jukebox post can be an MP3 on latex.gg instead of a YouTube link. They show with their own cover and play like any other track (in lists, Liked, Recently played, autoplay and after a restart); before, the app left them out. MP3 posts made before you update show up in Search, genres, Most saved and Shuffle straight away. Sharing one shares its post. They are kept in the listening cache like any track, and a liked one is saved so it plays offline; one too big for the cache size you chose isn't saved. A YouTube slowdown doesn't stop them playing or being saved, and one latex.gg can't serve is skipped.
- **Signal Radio**, a new Radio tab: the curated stations Cyberspace's Jukebox plays as Signal Radio (hyphen8d's SIGNAL), in their YM and ZM bands. Tap a station to tune in: it plays all its tracks in a shuffle, then another, and on and on, and Now Playing shows "On Signal Radio · " and the station's name. The ⓘ button tells you what a station plays, and Search on the Radio tab looks through every station's tracks. The stations come with the app, so tuning in asks nothing of anyone but YouTube, for the music. A station isn't autoplay: it plays on with Autoplay off too. Offline, the stations dim like any track that can't play.
- **Settings** has moved from the tab bar to the top right of Home, so the tabs have more room. Back returns to Home, and the dot for a new release is on that button now.
- **Liked songs download on Wi-Fi only:** liked songs are saved for offline only on Wi-Fi now, including one you just liked; before, that one was downloaded on mobile data too. To save them on mobile data as well, turn on Settings → **Download using mobile data** (off by default). The song you're playing is still kept on the phone as it streams, on any network, which costs no extra data, so a liked song you play to the end still plays offline.
- On Android 12 and newer, your settings and recent searches go into your Google backup only when it is end-to-end encrypted, which needs a screen lock on the phone. Liked songs, history and your login were never in backups, and still aren't.

### Fixed
- A long track you haven't liked no longer pushes your saved liked songs out of the listening cache: when it doesn't fit beside them, it plays from the network instead.

## [1.2.0] - 2026-10-19

### The app
- **Listening cache:** the music you play and the next track are kept on the phone, so a drop in the signal doesn't stop the music and playing a song again costs no data. Settings → **Listening cache** sets how much it may keep (128, 256 or 512 MB; 256 by default), and **Clear cache** empties it, after asking. It is kept with the app's data, so Android doesn't clear it when storage runs low; nothing of it leaves the phone or goes into backups, and signing out removes the members-only tracks from it. When it can't be written (the phone's storage full), the music plays on from the network.
- **Liked songs play offline:** a song you like is saved right away, and older likes one at a time, on Wi-Fi, while the app is open or playing. A save cut short is tried again by itself, waiting longer each time. A saved song plays from the phone on Auto and Low whatever quality it was saved at; only High downloads it again when the saved copy is well below the best quality.
- **Offline**, the app says plainly that music needs a connection: the top bar reads "no carrier · connect to play", or "no carrier · your liked songs still play" (a tap opens Liked) once some are saved, and Now Playing says it too; a screen reader announces it. Lists already on screen stay: what can't play is dimmed, and saved liked songs stay bright and play from any list. Home, genres, artists, albums and Search opened offline ask you to connect, with **Redial**, and fill in by themselves once you're back. Anything else you try to play says why and leaves the player as it was; a paused song still resumes from what it has loaded.
- **Smoother playback on weak connections:** about two minutes of music is loaded ahead (it used to be under one), a stalled connection is noticed sooner and retried while the music plays on, and the next track's link is fetched after 10 seconds of the current one. Never more than the next track is loaded ahead, so skipping wastes little data.
- When the connection drops for good mid-song, playback pauses and, within a second, the mini player and Now Playing say **Waiting for carrier…**; the message says "Signal lost" instead of blaming the track. It carries on by itself once you're back, also on a weak signal that never quite went away and with the screen locked (it keeps trying for up to 9 minutes). Meanwhile the button shows Pause: tap it and the music stays paused.
- Settings → Audio quality has a new default, **Auto**: the best quality the connection can keep up with. Two stalls within 3 minutes step it down a notch; after five minutes without one it tries a notch up (waiting longer each time that fails, up to 40 minutes). It changes only between tracks. If you had High, the old default, you're now on Auto; Low stays Low.
- **Crossfade** (Settings → Crossfade, Off by default): the end of a track blends into the next over 3, 6 or 10 seconds, also on Repeat one, at an even overall loudness. The song that is ending stays on screen, in the notification and on the lock screen until it ends. A skip changes tracks at once; without a connection, or when the next track isn't ready, tracks change the usual way. Short tracks, and a song you drag into its last seconds, get a shorter fade.
- Settings → **Gapless playback** (on): the next track is readied while this one plays, and they follow without a pause; with Crossfade on, the tracks of an album you play from its page go straight into each other. Off, the next track loads when this one ends, with a short pause, so a skip costs little data (Crossfade still readies it early).
- Checking GitHub for a new release is now off until you turn it on (Settings → Updates), also if you had it on: it used to be on by default. Installs from F-Droid never check.
- Home's latest tracks show up sooner: the app asks Cyberspace for them while it starts, for about half the data, and brings genres and Most saved up to date just after. They're always the newest posts, never a saved copy.

### Fixed
- A dropped or reset connection no longer skips good tracks, and a flapping connection no longer stops playback after five "failed" tracks: it waits and carries on.
- After a change of network (or of address on the same one), the next track's stream link is fetched again right away, and links the change didn't break are kept, so the next track starts sooner.
- Switching between Wi-Fi and mobile data no longer flashes the app offline.
- A list that gets no answer from Cyberspace stops loading after 15 seconds and offers Retry. A request that fails outright is tried once more a second later, and a list that failed during a network switch or behind a Wi-Fi login page reloads by itself when the connection is back and when you return to the app.
- When the next page of a list fails to load, the list waits for **Retry loading more** (or the connection coming back) instead of asking for it again and again, which wasted data and battery.
- With the app open offline, Home's check for new tracks waits its usual time between tries instead of trying again constantly, which used battery.
- While a track loads, the play button shows Pause (and its spinner), and a tap pauses it. It used to show Play, and a tap did nothing.
- If Liked can't be read when the app opens (a storage hiccup), it is read again a little later and merged with what you liked meanwhile, as Recently played already was.
- Album art that couldn't load offline, or during a network switch, loads once you're back.
- A message that takes more than one line fits its text, its lines evened out, instead of keeping an empty strip on the right; one with a long name that has no spaces in it wraps instead of running off the screen, and so does an Up next heading.
- Screen readers read the line under the NSFW, Autoplay and Gapless switches in Settings along with the switch.
- Android's system log no longer records which track failed to play.

### Repository
- Eight "day in the life" tests run the browser build the way a day with the app goes: a commute through a tunnel, a Wi-Fi to mobile data handover, an album left playing, a sign-out while a liked song is still being saved, a night of Liked songs, an hour with the screen locked, slow browsing, and a café Wi-Fi with a login page. Hours pass on a faked clock, so each takes seconds.

## [1.1.2] - 2026-10-10

### Build
- The app builds with Debian's Node.js too, as F-Droid builds it (the Capacitor config is now plain JSON); the APK is the same either way. No changes in the app itself.

## [1.1.1] - 2026-10-10

### The app
- Members-only tracks you liked or played come back when you sign in again: to Liked where they were, and to Recently played (plays from its last 3 days). Signing out hides them; they wait on the phone, outside backups, apart for each account, so signing in with another account shows none of them and deletes none of them.
- No notification permission prompt on the first play: the playback controls don't need it.

### Fixed
- A scroll that starts on the seek bar no longer makes the thumb jump to your finger and back: the bar now waits to see which way the finger moves. Sideways drags the thumb, up or down scrolls Now Playing; a tap still seeks to that spot.
- Swiping Now Playing down closes it in one smooth motion, on from where your finger let go (it paused briefly, then sped off).
- A track whose stream server fails gets a fresh link instead of retrying the dead one, and an outage that keeps coming back stops retrying by itself after a few tries.
- Liked is no longer in Android's cloud backup (it can hold members-only tracks), like history.
- Global autoplay keeps going when a radio runs out of new songs.
- Lyrics for the next track wait until its length is known, so the right version is found.
- Messages stay clear of the search button and move above the mini player or a banner; a pull to refresh that fails says so; Genres says when the catalog couldn't load.
- Recently played plays each track once from the one you tap; play/pause shows at once.

## [1.1.0] - 2026-10-09

### The app
- Starring a genre or artist, or liking a track, responds at once (one tap used to redraw the whole grid or page around it).
- On the Genres and Artists tabs, a starred tile moves straight up into ★ Favourites (no copy stays in the grid); unstarring puts it back in its place.
- Adding shows a short "‹name› added to Favourites" / "Added to Liked songs" message without Undo; removing still offers Undo.
- One message at a time at the bottom: a new one replaces the last. Swipe it away left or right, or just carry on: it goes as soon as you touch or scroll anywhere else. A message without Undo lets your tap through to what's under it, and messages stay clear of back-to-top, the YouTube banner and, in Now Playing, Up next.
- Settings → Updates: installs from GitHub can check for a newer release (automatically at most once a day, or with Check now) and show it at the top of Settings and as a dot on the Settings tab. Installs from F-Droid update through F-Droid and never ask GitHub.
- Now Playing, the Library and Recently played do much less work while music plays (Now Playing redrew itself every second); a long history loads as you scroll.

### Fixed
- A scroll that starts on the seek bar scrolls Now Playing and no longer seeks.
- A quick second tap where a starred tile was no longer stars the tile that slid into its place.
- Genre and artist names fit their tiles on narrow phones instead of breaking mid-word.
- The A–Z letter while fast-scrolling skips a letter whose tiles are all in Favourites.
- Keyboard and screen-reader focus follows a starred tile, moved or removed Up next rows, and stays on the page after Clear history.
- After Android stopped the app: a tap on the music notification opens Now Playing even if the page had to reload; a list of over 500 tracks comes back at the right place; restored tracks are named (not "Unknown track"), keep whether they are members-only, and those go when signed out; Autoplay and audio quality apply to a media-key resume; Recently played records a track when it plays, not when the app reopens on it.
- Playback that YouTube paused comes back only where it was playing (not on the speaker once headphones are gone) and only while the app may start playback; Play pressed meanwhile keeps the phone awake for it; Pause, or a pause key, cancels it.

## [1.0.2] - 2026-10-09

### The app
- The app opens on what you were playing last time, paused at the same spot (with Up next, shuffle and repeat), even after it was swiped away, stopped by Android, force-stopped or crashed. Nothing loads until you press Play.
- Tapping the media notification (or the lock screen player) opens Now Playing.

### Fixed
- If Android reclaimed the memory of the app's web page while music played in the background (or that page crashed), Android killed the whole app and the music stopped. Now only the page reloads; playback goes on.
- Dragging the seek bar sought on every step of the drag, and the bar then stayed where it was let go, even after skipping to the next track. A drag now seeks once, when it ends, and the bar follows playback again.

### Repository
- The emulator smoke test also ends the page's renderer while music plays (as a system kill and as a crash) and checks that the app keeps playing, and force-stops the app and checks the last session comes back.

## [1.0.1] - 2026-10-09

The same app as 1.0.0, released so that F-Droid can ship it.

### Releases
- The release APK is signed without re-aligning it (`apksigner --alignment-preserved`): it is now exactly the unsigned build plus a signature, so F-Droid's own build of the tag matches it and F-Droid can ship the GitHub-signed APK. 1.0.0's signing had re-padded two uncompressed files, which broke that comparison.
- The Release workflow publishes nothing unless the signed APK passes that comparison (`apksigcopier compare`).

## [1.0.0] - 2026-10-09

The first stable release.

### The app
- The Cyberspace Jukebox as a music app: the latest tracks as an endless list, Most saved, "Shuffle the Jukebox", genres and artists with Play all and Shuffle, and search (Here, Jukebox and Global).
- Background playback through a native Media3 service, with notification, lock screen and headset controls; the queue keeps going with the screen off.
- Now Playing with synced lyrics and an Up next you can reorder; liked tracks and recently played, stored on the device.
- Optional sign-in for members-only shared tracks.
- Eight Cyberspace themes: Dark, Light, C64, VT320, Matrix, Crypt, Bubblegum and Brutalist. NSFW posts are hidden by default; high and low audio quality.

### Autoplay and queue
- **Autoplay:** when a list ends, similar songs keep playing. Jukebox tracks lead to Jukebox tracks picked by artist, genre and which artists the same posters share; Global tracks lead to that song's radio. A tap on Home, Most saved or search results starts a radio from that song; albums, Liked, history and genre pages play in order first. Settings → Autoplay turns it off.
- Tracks added with "Add to queue" stay next when you start another list.
- Up next shows three parts: queued by you, the rest of the list ("Next from …") and Autoplay, each reorderable with ▲/▼ (except with shuffle on). Now Playing says where playback came from.

### Interface
- Artist, genre and album pages open on the tab you're on; Back returns exactly where you were. Tapping the active tab scrolls to the top, then back to its first page.
- Undo for unlike, unfavourite, removing from Up next and clearing history; confirmation before clearing history and signing out.
- ★ marks favourite genres and artists (♥ is only for liked tracks); a genre or artist can be starred from its own page too.
- Now Playing: the ♥ sits beside the title and artist; long titles scroll in Now Playing and the mini player; long-press a row for its menu; swipe up on the mini player.
- Smoother pull to refresh, sheets and scrolling; bigger touch targets; no accidental text selection; a tap that stops a scroll no longer plays a track.
- Settings → Licenses lists every bundled library and opens their full license texts.
- Menus and confirmations hold the screen behind them: nothing scrolls or reacts under a menu, and focus returns to where it was.
- Search finds the music only (title, artist, genre), not who posted it. Recent searches (with Clear all); "Here" search on the Genres and Artists tabs; shorter Settings text; better contrast in the C64, Matrix, Crypt and Bubblegum themes.

### YouTube
- **"YouTube is limiting requests" happens far less and clears by itself.**
  - A new **IPv4** setting: **Auto** (the default), Always or Off. YouTube flags IPv6 addresses much more readily, so on Auto the app switches a network to IPv4 the moment YouTube refuses a request over IPv6, retries at once with no banner, and remembers that network (Wi-Fi and mobile data separately) for a day. The old "Prefer IPv4: on" becomes Always.
  - A refused request is retried once before anything is blocked; a refused stream gets one fresh link first.
  - When a block does happen, playback pauses instead of skipping track after track, and **resumes by itself** when a short wait is over (screen off too; not if you unplugged your headphones meanwhile). Waits are shorter (1, 3, 10, then 30 minutes) and relax again after half an hour without a block.
  - The same after a dropped connection: playback picks up again when the network is back.
  - Switching between Wi-Fi and mobile data, changing the IPv4 setting, or tapping **[Try now]** on the banner lifts a block at once.
  - A refused search, artist page, radio or lyrics lookup no longer stops the music: those features wait on their own.
  - Each song now costs YouTube 2 requests instead of 5 (the app asks only for what playback needs, and falls back to the full lookup if anything looks unexpected).
  - Settings shows a "Connection" line (IPv4 or IPv6, the last limit) to paste into bug reports.
- NewPipeExtractor follows the commit the NewPipe app ships.
- Stream links are reused until they expire; prefetching waits until a track has played for a while.

### Security and releases
- The preview is now a separate app, **CyberJuke Preview** (`io.github.iamandelib.cyberjuke.preview`), built like a release (R8, not debuggable) and signed with its own key kept only in repository secrets. It installs alongside CyberJuke and never shares its data. Uninstall the old debug-signed preview.
- The committed debug keystore is removed; debug builds use each machine's own debug key.
- Releases are built unsigned in a read-only job (no credentials, no install scripts, no caches) and signed with `apksigner` in a separate job in the protected `release` environment.
- Every GitHub Action is pinned to a commit SHA, each job has least-privilege permissions, and the Gradle wrapper and distribution are checksum-verified. A workflow generates Gradle dependency-verification metadata.
- The WebView's console logging and remote debugging are off in every build.
- The unused `google-services` Gradle plugin is removed.
- Other apps can only play, pause and skip: they can't change or read the queue. Sign-in data and members-only tracks stay out of Android backups and are removed on sign-out (and at startup when signed out).
- No plain-HTTP traffic; JitPack can only serve NewPipeExtractor's own artifacts.

### Quality
- ESLint (typescript-eslint and the hooks rules), and `npm run check` for typecheck, lint and unit tests.
- CI runs the Kotlin unit tests and the e2e suite (stubbed backends, three shards), and builds the preview.
- A daily canary checks playback, search, artist pages and lyrics against YouTube, and opens a `youtube-breakage` issue when parsing fails.
- Renovate keeps npm, Gradle, GitHub Actions and NewPipeExtractor up to date.

### F-Droid
- Literal `versionCode`/`versionName` (1.0.0 = 1000000); the Release workflow commits the bump before tagging.
- Fastlane store metadata: descriptions, icon, feature graphic, screenshots and per-version changelogs.
- Reproducible builds: no dependency-metadata block in the APK, and a byte-identical web build.
- A draft fdroiddata recipe in `docs/fdroid/`.

### Repository
- Web screenshots are no longer committed (a workflow renders them as an artifact); the README images are in `media/screenshots/`.
- New `CONTRIBUTING.md` and `SECURITY.md`; the README covers the architecture, privacy and data use, YouTube limitations and building.
