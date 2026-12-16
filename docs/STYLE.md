# Writing for CyberJuke

How the app's words are written: labels, messages, screen-reader names and store text. For contributors and translators. When a string you add doesn't fit a rule here, follow the nearest one the app already uses and add the rule.

## 1. One noun for each thing

| Say | Not |
|---|---|
| track | song (in the UI; code and comments may say song) |
| Now Playing (the screen) | the player, Now playing |
| Up next (everything after the track playing) | the queue |
| queue (only what you queued: Add to queue, Queued by you) | Up next |
| Liked, Recently played, Local, Favourites (places) | liked songs, listening history, favourites |
| Top picks (Home's most saved) | Most saved |
| Audio cache | recent tracks cache |
| Global (the content beyond the Jukebox) | YouTube Music, globally |
| this phone | the phone, on phone |

The Jukebox is the centrepiece: it is named first, and Global is the extra.

**Remove from queue** is for a track you queued; **Remove from Up next** for any other row of Up next. The toasts follow: "Removed from queue", "Removed from Up next". **[Clear]** beside Queued by you takes out all you queued: "Queue cleared".

## 2. Case

Sentence case for everything: "Add to playlist", "Save liked tracks on mobile data". Names keep their capitals wherever they appear: Now Playing, Up next, Liked, Recently played, Local, Favourites, Top picks, Global, Audio cache, Autoplay, Signal Radio. Upper case and the `// ` prefix come from CSS, never from the string.

## 3. Actions

A button or menu item is a verb and its object: "Add to queue", "Rename playlist", "Delete playlist", "Clear cache". The button that confirms says what happens: "Clear 12 tracks", not "OK".

## 4. Toasts

What happened, in the past tense, then the thing: "Added to Liked", "Removed X from Favourites", "Created Night drive", "Recently played cleared". A command that failed says what didn't happen: "Couldn't clear the cache", "Couldn't play that track"; a track the app can't play says so: "Can't play this track". Titles go in curly quotes: Skipped “Title”: unavailable.

A toast is a fragment or a single sentence with no final period, the exception to §10. One of two sentences keeps both periods: "No carrier. Connect to play."

## 5. Inline buttons

A text button in a line is in square brackets: [Show all], [Turn on], [Dismiss], [Local music settings]. It names where it goes or what it does, never "[here]".

One label for each way a list shows more: **[Show N more]** when the list grows in place (N is how many more appear: an artist page's Jukebox tracks), **[Show all]** only when it opens a page of its own (an artist page's shelves), and **Load more** only where the next page has to be fetched (Top tracks, the Global lists).

## 6. Confirm sheets

The title is a question with the thing's name: "Clear Recently played?", "Delete Night drive?". The body says what goes and what stays: "The audio kept for recently played tracks goes. Recently played and saved liked tracks stay." The last button is [Cancel]; a sheet that only informs ends with [Close].

## 7. Counts

A number always has its unit, through `plural()` in `src/core/text.ts`: "1 track", "12 tracks", "1 save", "7 releases". "50+ tracks" and "1+ tracks" when more may come. A bare number only where its unit is beside it on screen.

## 8. Separators

" · " joins parts of one line: "Playlist · 12 tracks", "Title · Artist", "Home · Top picks". " → " is a path through the app: "Settings → Audio cache", "⋯ → Add to queue".

## 9. Terminal voice

The offline and error states keep the terminal's words: [ NO CARRIER ], "Line's dead", Redial, "— end of tape —". They live in `src/core/offlineText.ts`. Their screen-reader names say plainly what they do: Redial is "Redial, try again".

## 10. Voice

Plain and short, speaking to the reader as "you": "Only when you refresh", "Your password goes only to Cyberspace." Full sentences end with a period (toasts aside, §4); labels and headings never do, even when they read as a sentence: the update banner's heading is "CyberJuke v1.6.0 is available", its status line "CyberJuke v1.6.0 is available." Versions have a "v". Settings descriptions: one short line; say what it does, not every case.

## 11. Screen-reader labels

A label names the control and what it acts on, as a sighted person would read it: "Play Title by Artist", "Remove Title from Night drive", "Close Now Playing". A toggle keeps one name and says whether it's on with `aria-pressed`: "Shuffle", "Lyrics", "Like", "Favourite Rock", "Show password". Its visible label stays the same too, so the name always holds it ("[lyrics]", "[Show]"); its look says when it's on. Repeat, with three states, says its state in its name instead: "Repeat off", "Repeat all", "Repeat one". A dialog is named by its kind: "Track options", "Album options", "Playlist options".

## 12. Naming the provider

Never "YouTube Music" in the UI: that content is Global ("Global search", "Search Global", "From Global"). YouTube is named only where it is the subject: its limits ("YouTube is limiting requests…") and **Open in YouTube**.

### Where a track plays from

"Playing from …" and Up next's "Next from …" ("Played from …" once nothing of it is left to play) use one label for each source: Home · Latest, Home · <genre>, Home · Top picks, Jukebox search, Global search, Shuffle the Jukebox, Signal Radio · <CALLSIGN>, or the list's own name (Liked, an album, a playlist).

## For translators

Plurals (`plural()`, "N+ tracks") and labels composed in code (`Next from ${label}`, `Home · ${genre}`, `Play ${title} by ${artist}`) are English-only for now; they will move to the i18n catalogue with the rest of the strings.
