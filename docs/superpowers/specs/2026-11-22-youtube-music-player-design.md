# A player that behaves like YouTube Music

Status: built. Approved by the maintainer on 2026-11-22. The maintainer's decisions:
- Follow the open-source clients ("we don't need to reinvent the wheel").
- Follow **Metrolist**, which mimics YouTube Music closely, with **Metrolist's default settings** (its legacy shuffle).
- Reuse Metrolist's code (GPL-3.0) where it fits, and credit it.
- Ship the fixes made since v1.4.0 in the same release.

Plan: `docs/superpowers/plans/2026-11-22-youtube-music-player.md`.

## Intent

People already know how YouTube Music's player behaves. CyberJuke's shuffle, repeat and autoplay should behave the same way, so the player feels familiar from the first tap.

The custom queue rules built after v1.4.0 are dropped: queue rules v2–v4 (PRs #158–#166), with Vibe, lists that lead on, From the top and On the way. The bug fixes made in that range still ship, in the same release as the new behaviour.

## Goals

- **YouTube Music's behaviour.** Shuffle, repeat, autoplay, Play next / Add to queue and the Up next list behave as YouTube Music does. Where YouTube Music documents a rule, it wins. Elsewhere CyberJuke does what **Metrolist does with its default settings**. Metrolist's queue model, `shared/src/commonMain/kotlin/com/metrolist/shared/playback/MusicQueue.kt` at commit `423bc68f`, is adapted rather than rewritten.
- **The name.** "Vibe" is called **Autoplay** again.
- **The release.** 1.5.0 carries both the new behaviour and the fixes in `reports/Fixes since v1.4.0.md` (groups A, B and E). B7 and B8 are no longer bugs: they are what Metrolist's default shuffle does.

## Non-goals

- **Queue editing:** swipe-to-remove. (Drag-to-reorder came later, D30.)
- **Radio extras:** filter chips (Familiar, Discover…), "Start radio" in the ⋯ menu, Dismiss queue, and queue sync between devices.
- **Metrolist's options:** the non-default ones (non-legacy shuffle, shuffle kept across queues, duplicate prevention) and its "Suggested" pool promotion (2 at a time). A single autoplay tag covers what we need.
- **What gets picked:** how Jukebox suggestions are chosen (`data/similar.ts`) and how Global radio is fetched (`RadioFeeder`) stay as they are.
- **Forking Metrolist.** It is a different app: Compose UI, its own YouTube engine, accounts, Room database. Only its queue model and its rules are taken.

## Anti-goals

- No "YouTube Music" in visible text (CLAUDE.md). Copy the behaviour, not the name.
- No rule of our own where YouTube Music or Metrolist has one. That includes Metrolist's quirks, which are copied as they are, except where the maintainer decided otherwise (marked "Maintainer's decision" below).
- Don't bring back the old rule machinery: list markers, laps, heard sets, "queued by you" pinning, "on the way".

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Keep Media3's shuffle order (v1.4.0's model) and patch rules on top | That is how the queue grew to 185 rule cases. |
| B | One flat list, written by us after Metrolist's rules | Simple, but it re-derives what Metrolist already has. |
| **C (chosen)** | **One flat list, adapted from Metrolist's `MusicQueue`** (native) and translated to TypeScript (web). The timeline order is the play order, which is what Up next shows. | Proven code and the fewest decisions of our own. Needs a GPL attribution, plus a TypeScript copy kept in step through the shared spec. |
| D | Fork Metrolist | Throws away CyberJuke (the Jukebox, Capacitor UI, Signal Radio, local music). |

**How C works on native:**
- The player's shuffle order is always Media3's `ShuffleOrder.UnshuffledShuffleOrder`, so playback follows the timeline even with the shuffle flag on.
- `shuffleModeEnabled` stays the single flag that the notification, `MediaController` and the crossfade already read and copy.
- A change to that flag runs the model's shuffle, and the new order is applied to the timeline with `moveMediaItem` calls (`QueueOrder.moves`, which exists).

**Metrolist's model without its libraries:** it uses kotlinx coroutines (`StateFlow`) and kotlinx serialization, which CyberJuke doesn't have. Those parts are replaced by plain fields; no dependency is added.

**The base** is `26ebfd0c`, main just before the rewrite, with green CI. It already holds fixes A1–A4, B1–B5 and E1–E3. The other picks are re-landed on top.

## The rules

A queue is `entries` (the play order, the timeline, Up next), `original` (the list order, for shuffle off) and `current`. Each entry is either a **list** song or an **autoplay** song:
- **List songs** are the list you started, a radio's songs, and songs you added.
- **Autoplay songs** are the suggestions after a list. Metrolist calls them "generated".

History is `entries[0 until current]`; there is no separate heard set.

**Start** (Metrolist `playQueue`, `setQueue`, `shuffleQueue`)
- S1. A list starts as `entries = original = list` and `current = tapped index`.
  - **Starting anything replaces the whole queue**, but the songs in Queued by you stay next (QB3, D20).
  - A new queue starts with shuffle off (Metrolist's default `persistentShuffleAcrossQueues = false`), unless it was started with a Shuffle button. Then it starts on a random song with shuffle on (SH1).
- S2. **Endless queues** use context mode `radio` (a Signal Radio station, Home's Shuffle) or `song` (a song tapped on Home, in Latest, Most saved or a genre's feed, or in Search, Jukebox or Global). Their songs are list songs.
  - They play the song (or a station round, or 25 random songs) and keep loading more.
  - The Autoplay setting doesn't apply to a station or Home's Shuffle. A song (`song`) keeps going with similar songs only while Autoplay is on; with it off, it plays alone (D28).
  - Everything else is mode `list`: album, playlist, genre page, artist, Liked, Recently played, Local, Here search.

**Shuffle** (Metrolist `toggleShuffle`, **legacy**, its default)
- SH1. **On:** the playing song moves to the top and stays playing, with the queued songs right after it, unshuffled (QB3). Every other list song is shuffled after it, the played ones included. Autoplay songs follow, in their order. Played songs are mixed back in, so there is no history right after.
- SH2. **Off:** `entries = original`, and `current` becomes the playing song's place in it. Up next is the list's songs after it; the songs before it count as played.
- SH3. **New songs while shuffled:**
  - Autoplay songs and a radio's or station's next songs are appended at the end, unshuffled (Metrolist `addToQueue(recs)`).
  - Pages of a long list we already hold whole, so this case doesn't arise for lists.

**Adding** (Metrolist `playNext`, `addToQueue`)
- Q1. **Play next** inserts at `current + 1` in `entries`. In `original` it goes at `indexOf(current) + 1`.
  - Several in a row play last-first.
  - An upcoming autoplay song played next is moved, not copied, and becomes a list song. Any other song is copied, so the same song can be in the queue twice.
  - Maintainer's decision (2026-11-29, D2), replacing a Metrolist quirk: a song played next while shuffled, whether moved or copied, takes the place right after the playing song in `original` too. So it is still next after shuffle off.
  - Maintainer's decision (2026-11-29, D3): offline, Play next of a song that isn't saved on the phone is refused with "No carrier", the same as starting an unsaved list offline. Add to queue still adds it.
- Q2. **Add to queue** inserts in `entries` before the first upcoming autoplay song, else at the end.
  - In `original` it goes before the first autoplay song too, shuffled or not. Maintainer's decision (2026-11-29, D2), replacing Metrolist's quirk of appending it to the end of `original` while shuffled: after shuffle off, a song added while shuffled still comes before the suggestions.
  - An upcoming autoplay song added is moved to the first autoplay place and becomes a list song, in `original` too.
- Q3. With nothing playing, either one starts a list of those songs.
- Q1 and Q2 no longer apply: D19–D21 replaced them with Queued by you (QB1–QB8 below). Q3 stands for Add to queue.

**Queued by you** (maintainer's decisions, 2026-11-30, D19–D21; Spotify's queue, as CyberJuke 1.4.0 had it)

The maintainer: "for songs i added to queue, it should be seperated and always played after whatever's currently playing and then go on as it was." Each entry is now a **list**, **queued** or **autoplay** song. The queued songs are always one run right after the playing song, in `entries` and in `original`.
- QB1. **Add to queue** puts the songs at the bottom of Queued by you: after the playing song and the songs queued before them, so queued songs play first in, first out. Several songs (an album's ⋯ → Add to queue) keep their order.
- QB2. **A song already ahead is moved, not copied** (D21): the first upcoming copy of it, whether a list, queued or autoplay song, leaves its place and goes to the bottom of Queued by you. A song only among the played ones, or not in the queue, is added as a new entry.
- QB3. **Queued songs stay next whatever plays.** After a tap on any other row (J1), Next, Previous, a new list (S1, D20), shuffle on or off (they are never shuffled), Autoplay off, a repeat change or removing the playing song, they are still right after the playing song, in their order. A tap on a queued row plays it; the queued songs before it stay next too.
  - D22 (2026-11-30): a new list started on a song that is also queued plays it once: its queued copies leave Queued by you.
- QB4. **A queued song plays once** (replaced by D31, below). ~~(maintainer's decision, 2026-11-30, D23, replacing "it becomes a list song where it played"). When it starts it leaves Queued by you, but it never joins the list: it is a *played queued* song. Previous right after it goes back to it and plays it again. It is never ahead of the playing song: when it would be (Previous past it, a tap on an earlier song, shuffle on or off, repeat all's wrap), it leaves the queue. Under repeat all, while the last song plays, the played queued songs at the top go already, as the player loads the first song ahead. The maintainer: with repeat all on an album, a song queued in the first run "is also on the second run showed within that album in Next from … we don't want that."~~
  - History, short: a ruling on D23 had ↓ on a played queued row queue it again; D24 kept played queued songs under Played, at its top, instead of letting them go. Both went with Played (D26).
  - D31 (2026-12-01, [Up next shows the whole queue](2026-12-01-up-next-whole-list-design.md); the maintainer's choice of 2026-12-02): a queued song plays once, as in Spotify. It leaves the queue as soon as another song plays after it (its end, Next, Previous, a tap, an offline skip, repeat all's wrap), and stays in Recently played. Previous while it plays goes to the row above it. This replaces D23's "played queued song" above (Previous right after it no longer goes back to it) and the first version of D31, where it stayed a row and played again.
- QB5. **Editing.** ✕ (and hold → Remove from queue) removes a queued song, and Undo puts it back in Queued by you at its place, if the queue hasn't changed list since. ↑ ↓ move a queued song within Queued by you only.
- QB6. **Up next** shows a **Queued by you** heading over them, first after the playing song, then "Next from: …" and Autoplay, as in 1.4.0.
  - Since [Up next shows the whole queue](2026-12-01-up-next-whole-list-design.md): Queued by you on top, then the list whole under one heading with the playing song marked in its row, then Autoplay.
- QB7. **Remembering.** The saved session keeps which songs are queued.
- QB8. **Play next is gone** (D19): from the ⋯ menus, the bridge, the queue models and the shared spec. Add to queue is the one way to queue a song. D2 and D3 no longer apply; offline, Add to queue of a song that isn't saved is refused as Play next was (the D3 rule moves to it).

**Jumping and editing** (Metrolist `skipTo`, `removeAt`, `restore`, `move`)
- J1. **A tap on a row plays it**, and every row stays where it is.
  - After a jump ahead, the songs jumped over are history.
  - After a jump back, everything after the new song is upcoming again.
  - A tap on an upcoming autoplay song plays it where it is, as any row (D31: Metrolist's move to `current + 1` went, [Up next shows the whole queue](2026-12-01-up-next-whole-list-design.md)). The suggestions still continue from it (the radio reseeds).
  - Queued songs stay next after any jump (QB3).
- J2. **✕ removes from both lists.**
  - Removing the playing song plays the next one.
  - The removal remembers the song's places in `entries` and `original`. **Undo puts it back at those places**, and if the playing song hasn't changed since, the same song is playing again (Metrolist `restore`).
  - An Undo after a new queue started does nothing.
  - Maintainer's decision (2026-11-30, D14): while the playing song is the only one in the queue, its menu offers no Remove from queue, so the queue can't be emptied this way.
  - Maintainer's decision (2026-11-30, D15): during a crossfade, removing the song fading out (still shown as playing) settles the fade: the song fading in plays on from where it is, and Undo puts the removed song back among the played ones.
  - D29 (2026-12-01): the maintainer: "a now playing song's ... menu shows remove from up next, its already being played so this option shouldn't show. also a now playing song doesn't need the option for add to queue." Now Playing's ⋯ for the playing song offers neither Remove from Up next nor Add to queue, so D14 and D15 no longer apply in the app (the player still removes the playing song for sign-out's members-only songs, K5).
- J3. **↑ ↓ move a row** within the upcoming rows, shuffled or not.
  - Unshuffled, `original` becomes the new `entries`.
  - Shuffled, the move is lost on shuffle off.
  - D18 (2026-11-30) brought back #169's rule: while shuffled, Up next shows no ↑ ↓, only ✕.
  - D30 (2026-12-01): the maintainer's decision: each row gets a drag handle (≡) in place of ↑ ↓, as YouTube Music and Metrolist have it. Dragging it moves the row under the same rules as ↑ ↓ did (within its run; queued songs within Queued by you; shuffled, only those, D27), through the same move. Without dragging: a tap on the handle opens the row's menu with Move up and Move down (TalkBack), and ↑ ↓ on the focused handle move it (keyboard). The rule below still says ↑ ↓ for what is now the handle. Later the same day, on the phone: the handle is six dots in two columns of three (⋮⋮, a grip, not ≡) and sits after ✕, at the row's edge. The maintainer found songs moved by a short, slight touch, so a drag now starts only once the handle is held still 300 ms (within 8 px), as Android's ItemTouchHelper starts one on a long press: a swipe sooner scrolls Up next as anywhere else (the handle is `touch-action: pan-y`, and the picked-up drag holds the list still with the handle's own non-passive touchmove listener, there from mount, as dnd-kit does), a lift sooner is the tap (the menu), and a mouse (dnd-kit's MouseSensor) and ↑ ↓ from the keyboard have no delay.
  - D27 (2026-12-01): the maintainer: "shuffle wasn't supposed to remove the up/down buttons for queued songs". The queued songs are never shuffled (QB3), so while shuffled their rows keep ↑ ↓ within Queued by you, and the order they are moved to stays on shuffle off (the queued run is kept in `original` too). The other rows still show only ✕.

**Repeat**
- R1. **The button.**
  - On lists it goes off → all → one → off. That is YouTube Music's documented order; Metrolist cycles off → one → all.
  - On endless queues it goes off ↔ one, because YouTube Music offers repeat all only for albums and playlists. Starting an endless queue with repeat all turns it off.
  - The notification's button follows the same cycle.
- R2. **Repeat all on** removes every autoplay song except the playing one, and nothing more loads. At the end it wraps to `entries[0]`, with no reshuffle (Metrolist; Media3 `REPEAT_MODE_ALL` on the timeline).
- R3. **Repeat one:** a song's end replays it. Next and Previous still move, and repeat one stays on. Nothing more loads, and nothing is removed.
- R4. **Remembering.** Repeat and shuffle are remembered with the queue across a restart (Metrolist `rememberShuffleAndRepeat = true`). Repeat carries over to the next queue. Shuffle doesn't (S1).

**Autoplay and loading more** (Metrolist `shouldAutoLoadMore`, simplified to one tag)
- A1. **Lists, with the Autoplay setting on and repeat off.**
  - A batch of 25 suggestions loads as soon as the list starts. They show under the Autoplay heading, as Metrolist bootstraps its suggestions.
  - Another batch loads when fewer than 10 suggestions are left ahead.
  - Jukebox suggestions come from the cached catalog; a Global song's suggestions are its radio.
- A2. **Endless queues, with repeat off:** the next 25 list songs (the radio, the station's next round, more random songs) load when 5 or fewer songs are left after the playing one (InnerTune).
- A3. **Turning Autoplay off** removes the upcoming autoplay songs and loads none. It never touches a station or Home's Shuffle. On a song's radio (`song`) it removes the upcoming similar songs (its list songs; the queued songs stay), and turning it on again loads them again (D28). Shuffled, the songs before the one Shuffle went on at (the top of the shuffled order, SH1), in the list order, were played before it: they move to the front as history, in list order, and stay, with the songs heard since Shuffle after them in the order heard; only the ones not yet played go (review of #184).
  - Maintainer's decision (2026-11-30, D17): Settings → Autoplay says "A song you tap on Home or in Search, a station and Home's Shuffle always keep going." (Claude made it "Home's Shuffle" overnight: a Shuffle on Liked, an album or a playlist starts a list.), not "A radio or a station". D28 replaced the song's part.
  - D28 (2026-12-01): the maintainer: "Autoplay off means off." A song tapped on Home or in Search plays just that song (and anything Queued by you) with Autoplay off, and keeps going with similar songs with it on. Signal Radio stations and Home's Shuffle still keep going whatever the setting, since that is what they are. The new context mode `song` tells a song's radio apart (bridge, last session and the shared spec's `dropList` op). Settings → Autoplay says "Off: a track you tap plays alone, and lists stop at their end. Stations and Home's Shuffle always keep going." Up next's heading over a song's radio's songs reads "Next: similar tracks", and its "Autoplay is off." line has a [Turn on] link.

**Previous and the end**
- P1. Previous restarts the song if 5 s or more have played, or if it is the first song. Otherwise it goes back one. Under Repeat all, from the first song within 5 s, it wraps to the last. This is Metrolist's 5 s; Media3's default is 3 s, set with `ExoPlayer.Builder.setMaxSeekToPreviousPositionMs(4_999)`, because Media3 goes back while the position is at most that value.
  - Offline, Previous goes to the nearest saved song before the playing one (or one from a folder on the phone), as Next goes on to the next saved one; with none, it restarts the song. Online it is Media3's own Previous.
  - D25 (2026-11-30, Previous only to the songs heard) no longer applies (D26).
- P2. With repeat off and nothing more to load, playback stops on the last song.

**Up next** (YouTube Music's flat list)

D26 (2026-12-01): the maintainer: "we actually don't need the played section at all. its overcomplicating things. the logic behind played seems to be too complicated and its not behaving predictibly after many iterations. as we have a recently played section anyway, we people can go back to what they have heard and that's a very reliable listening history. get rid of played and all of its logic totally. as long as previous works reliably, and we have recent played, played is redundant." Up next starts at the playing song: the "Now playing" label and its row (gone too, below), then Queued by you, "Next from: …" and Autoplay. There is no Played fold and no played row, and what played is in Library → Recently played. Previous is P1. Played, D24 and D25 no longer apply.

D26, added the same day: "also this now playing below now playing is redundant." Up next has no "Now playing" label or playing row either: it starts with Queued by you, "Next from: …" or Autoplay, right under the Queue heading, the count and [Save queue as playlist]. Remove from queue for the playing song (D14, D15) moves to Now Playing's own ⋯ menu, with the same rules (until D29 took it out). The arrow (U2) now goes back to the top of the sheet, the player, once its buttons have scrolled out of view.

Since [Up next shows the whole queue](2026-12-01-up-next-whole-list-design.md) (M3), Up next has no heading and no count, and the playing song is a row of the queue again, marked in place: it starts with its first block's heading, with [Save as playlist] at its right.

D18 (2026-11-30): after trying the Up next sheet on the phone, the maintainer wants Up next back as it was in #169: inside Now Playing, with the Played fold (gone since D26), the "Next from" and Autoplay headings, the count and the "Now playing" label (gone since D26); with shuffle on, Up next shows no ↑ ↓ again, as in #169. U1 no longer applies; U2 and U3 stand. D4–D12 and D16 no longer apply. Kept: Play next, removing the playing song (D14, D15), and just "Autoplay" as the suggestion label (D1).

```
Playing from  Rock · Jukebox      [Save queue as playlist]
  Song D        ↑ ↓ ✕
  Song E        ↑ ↓ ✕
── Autoplay ────────── [ on ]     (lists only)
  Suggestion 1  ↑ ↓ ✕
```

- U1. **The rows, in order:** history rows, the playing row, upcoming rows. Then, for a list, an **Autoplay** row with its switch, and the autoplay songs below it.
  - The switch is the same setting as Settings → Autoplay.
  - These go: the "[+] Played" fold, the "Queued by you" and "Next from" headings, and the "· Shuffled · Repeat" in the queue heading.
  - Maintainer's decision (2026-11-29, D4): Up next is its own sheet, like YouTube Music's Up next tab. An **Up next** button in Now Playing opens it at once, with no animation, scrolled to the playing row with the played songs above. Back closes it. Now Playing keeps just the player.
  - Maintainer's decision (2026-11-29, D5): the "50+ up next" count and the playing row's "Now playing" label go; the playing row is highlighted instead.
  - Maintainer's decision (2026-11-29, D8): the Autoplay row goes right after the last upcoming list song, so list songs never sit under it. An autoplay song that comes before a list song (after Previous from a tapped suggestion, or a ↑) shows in the list without a heading.
  - Maintainer's decision (2026-11-29, D6 and D7): the Up next button is a dashed box under the controls, like "Posted by"; the sheet is full height, with "Playing from …", ✕ and [Save queue as playlist] at the top.
  - Maintainer's decision (2026-11-30, D9): when more of the list follows the 50 rows Up next holds, a plain "…and N more" line ends it and there is no Autoplay row yet; the Autoplay row appears once the list's end is within the window.
  - Maintainer's decision (2026-11-30, D12): an endless queue (radio) shows no "…and N more": it keeps loading, so Up next just stops at 50.
  - Maintainer's decision (2026-11-30, D10): the playing row also gets the theme's pressed-row background, so it stands out in every theme.
  - Maintainer's decision (2026-11-30, D11): an endless queue with nothing ahead shows "Nothing queued. ⋯ → Play next plays a song next."; a list with Autoplay off shows no extra line, since the switch already says OFF.
  - D16 (2026-11-30): the maintainer asked for a fainter tint so the playing row's text passes AA in every theme, but no tint behind the text can (dim text is only 4.6:1 on the plain background in C64, Matrix and Bubblegum). Claude's call, delegated overnight: the playing row has no background; an accent outline, with its bar, the playing icon and the accent title, marks it instead. For the maintainer to confirm.
- U2. The arrow back to the player stays (D26). So do Undo on ✕ and Save queue as playlist: the maintainer's ruling on D26, it saves what Up next shows, the playing song and every song after it, not the songs before.
  - Since [Up next shows the whole queue](2026-12-01-up-next-whole-list-design.md), Save saves the whole queue in play order, the songs before the playing one too.
- U3. **Now Playing** shows "Playing from …", or just "Autoplay" while an autoplay song plays (maintainer, 2026-11-29, D1: no "· similar to <song>").
  - "3 of 8" goes: YouTube Music has none, and inserts make it meaningless.
  - Any Up next row held offers Remove from queue.

## Constraints

- **The shared spec.** `tests/spec/queue-rules.json` stays the one spec for both queues (`src/player/queue.ts`, native `playback/MusicQueue.kt` with `NativeQueue`). It is run by `src/player/queueRules.test.ts` and `QueueRulesTest.kt`, and is rewritten for these rules. Metrolist has no queue tests to copy.
- **The bridge contract.** `src/player/native.ts` changes on both sides together (JukePlayerPlugin, StateEncoder). ✕ returns an Undo token, and Undo sends it back.
- **Kotlin** is proved only by CI. Media3 stays at 1.11.1, and no new dependency is added.
- **LastSession** gets a new version. A v1 file from 1.4.0 must still restore.
- **Licence and credit.** Metrolist is GPL-3.0, as CyberJuke is.
  - Each file adapted or translated from it starts with a comment naming the source file, the commit and the licence, and saying it was changed.
  - Metrolist is credited in `NOTICE.md`, `public/licenses/THIRD-PARTY.txt`, Settings → About and the README's Credits.

## Left to the builder

Names inside the models, test names, CSS, and the exact wording of toasts and the Autoplay row's description, in the house tone.

## Unverified points to check on a phone (optional)

The report's 10 phone tests (`reports/YouTube Music queue behaviour.md`). A rule that YouTube Music itself contradicts gets its own fix PR.
