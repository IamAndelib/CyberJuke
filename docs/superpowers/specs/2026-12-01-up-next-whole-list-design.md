# Up next shows the whole list

Status: design, from Q&A with the maintainer on 2026-12-01, with research on how other players do it (below). For 1.5.0.

## Intent and the why

On the phone, the maintainer saw tracks disappear from Up next and counts jump. Two examples:
- In an album or a station, a track tapped further down makes every track above it vanish from Up next.
- A station's Up next showed 8, then 7, then suddenly "50+" when its next round arrived.

They asked for Up next to keep the whole list on screen: "in this way there's no sudden jump or track disappearances from the list and its easy to keep track of list visually."

The app's principle applies: Up next shows exactly what plays, nothing moves or vanishes without the listener's own action, and there are no hidden rules (`predictable-no-hidden-rules`).

## What the maintainer decided

1. **The whole list.** Up next shows the whole list the playing track belongs to:
   - an album or playlist (any list started from a page);
   - a station's round;
   - Home's Shuffle round;
   - a batch of Autoplay suggestions;
   - a tapped track's radio.

   The playing track is **marked in its place**, as a playing track is in the Home feed, and every track above and below it stays.
2. **Tapping a track further down** plays it, and the mark moves there. Nothing above it disappears.
3. **Queued by you** sits right under the playing track, under its "Queued by you" heading, inside the list. Up next reads top to bottom in play order.
4. **A queued track that has played** stays in its row until that list is over. It never comes back in the next run of the list or the next list: "qeued ones can disappear after that round is finished, in the next round of loaded tracks qeued ones need not be there as qeued is an on demand thing".
   - **Going back above it within the list** (a tap on an earlier row, or Previous past it): it **plays again** when it is reached, like any row of the list (the maintainer, 2026-12-01).
   - This **replaces QB4's "leaves when it would be ahead"** within a list. It still leaves at the list's end: Repeat all's wrap, or the next list starting (D23).
   - Until then it is a row of the list. Shuffle mixes it with the list's other rows.
5. **The end of a list.**
   - While the list's **last** track plays, the next list (Autoplay's suggestions, a station's next round) shows **below it, under its own heading**, as Spotify, Apple Music and Metrolist show what's coming.
   - When the next list's first track starts, that list **becomes Up next**: the old list goes and Up next shows the new one from its top, the playing track marked.
6. **No track count** next to Up next's title. Spotify, Apple Music and YouTube Music show none, and ours was the number that jumped.
7. **It ships in 1.5.0.**

## Claude's calls, put to the maintainer without objection

- **Previous** plays the previous row, as today (P1, the 5 s restart). At a list's first track it goes to the previous list's last track, and Up next then shows that list again, the track marked. Up next always shows the list the playing track belongs to.
- **Repeat all.** At the wrap the same list shows again with track 1 marked. The played queued tracks are gone (QB4), and "Then from the top: …" goes, because the whole list is on screen. **Repeat one:** unchanged.
- **Shuffle.** Up next shows the list in its shuffled order with the playing track marked. SH1 still puts the playing track first. **Shuffle off** shows the list order, the track marked where it is.
  - **Shuffle mixes the playing list only** (builder check). For an album or playlist that is today's SH1, with Autoplay kept after the list in order.
  - On an endless queue (a station, Home's Shuffle, a song's radio), whose rounds and pages are all list songs, only the playing round is mixed. The rounds loaded behind it keep their own order and list numbers. What Shuffle mixes is exactly what Up next shows.
- **A track tapped on Home or in Search with Autoplay on.** That track and its first batch of similar tracks are one list, so Up next is never empty under a track just tapped. While the batch loads, Up next shows the track and the "Loading…" line (F1 item 5).

## Claude's calls, made here (the builder can raise them)

- **Tapping a row plays it where it is.** J1's "a tapped Autoplay row moves next first" goes: in a list on screen it would reorder the rows. Later batches still follow the tapped track (the reseed stays).
  - A tap on a row of the next list (shown while the last track plays) starts that list at that row. Up next then shows that list from its top, the tapped row marked.
- **Repeat all with more than one list** (Repeat all turned on while a suggestion plays after an album: R2 keeps the album and that one suggestion). The general rules apply:
  - while the last row of the playing list plays, the list that wraps in shows below as the next list;
  - at the wrap, Up next shows it from its top.
- **Long lists: every row is reachable by scrolling,** as Liked shows up to 2000 tracks today. The bridge sends the playing list's rows (and the next list's while the last plays), up to BRIDGE_MAX_ITEMS. Rendering stays as fast as Liked's (measure).
- **Build on the feedback batch (claude/feedback-f1)** once it is merged: its "Loading…" line and the handle-only Move up/down are part of this Up next. Its deferred finding goes into this work: "Loading…" can spin when a refill fails, so the end-of-list line must not promise songs that won't come.

- **Save queue as playlist** saves the list Up next shows, top to bottom (the played rows too), plus the queued tracks where they sit. D26's rule was "what Up next shows"; it still is.
- **The playing row** is a full row: art, title, artist and the playing mark (Home's playing-row look, `TrackRow`'s playing state). It is not tappable to restart, as today in lists: a tap on the playing row does what it does in any list (opens Now Playing, already open, so nothing). It keeps its ⋯ with D29's items (no Add to queue, no Remove).
- **Rows above the playing one** look like every other row, not dimmed (the maintainer: "all the songs above and below it also remains"). Their ✕ and handle work as on any row: the queue model already allows editing played entries.
- **Finding the playing track (the maintainer, 2026-12-01).** Up next shows the list from its first track, as it is; nothing scrolls by itself. While the playing row is off screen, a small "↓ Playing" button jumps the page to it, as the arrow back to the player (U2) jumps up. The arrow back to the player stays.
- **Headings.**
  - The list's heading stays "Next from: <source>". Over Autoplay's own list it is "Autoplay"; over a station or Home's Shuffle it is the source's name.
  - The next list below the last track gets its own heading: "Autoplay", or the station's name for its next round.
  - "Queued by you" sits under the playing row.
- **Autoplay off.** The list plays out and Up next ends at its last track. After that last track, "Autoplay is off. [Turn on]" shows as today. Nothing else changes (D28).

## Approaches

- **A, picked: each queue entry carries a list number.**
  - setList starts list 0. Each Autoplay batch, station round, Shuffle round or radio page the feeder adds is a new list number.
  - A queued track takes the number of the list playing when it was queued.
  - Up next shows the entries whose number is the playing entry's, plus, while the last of them plays, the next number's entries.
  - The player keeps loading ahead exactly as now, so playback is gapless and prefetch is unchanged. Up next only chooses what to show.
- **B, rejected: guess the lists' edges in the UI from the kinds and batch sizes.** Nothing marks where a station round or a 25-track Autoplay batch ends, and a wrong guess is the jump the maintainer wants gone.
- **C, rejected: drop the old list from the player when the next starts.** Previous could no longer cross back (the maintainer: "the previous should always do that, play the previous song no matter what"), and Save queue as playlist would lose it.

## Research (`.superpowers/research/queue-display.md`)

- **Matches:**
  - The whole list with the playing track marked in place, as in Metrolist, InnerTune, SimpMusic, NewPipe and (likely) YouTube Music.
  - "Play next" right under the playing track, as in nearly every player.
  - Previous steps back one row, as in the open-source players.
  - Upcoming autoplay shown in advance under its own heading, as in Spotify, Apple Music and Metrolist.
- **Departs:**
  - Queued tracks leave at the end of their list. Spotify drops them right after they play; the open-source players keep them for good.
  - The next list is shown only while the last track plays, not earlier.
  - No count.

## Constraints

- **Shared queue spec and model.**
  - `tests/spec/queue-rules.json` and both MusicQueue models (`src/player/queue.ts`, `MusicQueue.kt`) stay in step.
  - The list number is part of an entry. It is kept by moves, shuffle and Undo. A save/restore keeps it (`LastSession`).
  - The spec gains cases for it, with a version bump.
- **The bridge.** The state carries what Up next needs: each row's list number, or the playing list's range. The web contract (`src/player/native.ts`) and `StateEncoder` change together.
  - Today `upNextIds` holds at most 50 rows (`UP_NEXT_MAX`) after the playing track only.
  - A list can hold 2000 tracks (BRIDGE_MAX_ITEMS), so the state and Up next must stay fast for a long playlist: send and render a window, and keep Up next's existing performance tests green.
- **trimHistory.** An endless queue keeps 50 played autoplay entries (`KEEP_PLAYED_AUTO`). A station round is at most 50 and an Autoplay batch 25, so the playing list's rows above stay. The builder confirms that no trim removes an entry of the playing list, or of the previous list Previous may go back to.
- **The offline guard, Previous offline (`savedAt`), the drag handle (rowDrag), Undo and the Loading… line** all keep working on the rows they act on, which now include rows above the playing one.
- **No animation:** the playing mark moves instantly.
- **The CLAUDE.md invariants.** Privacy, layer rules and naming are unaffected.

## Non-goals

- No Played section, no "Now playing" label row (D26 stands: the playing track is a row of the list, marked, not a separate section).
- No change to how lists are fed (A1/A2 thresholds, station rounds, the background reserve), to Repeat's modes, to Shuffle's order (SH1) or to queue rules other than what showing them needs.

## Left to the builder

- **The list number's representation:** a counter on the entry, kept in both models and in the state.
- **The state shape:** the playing list's rows plus the next list's while the last track plays, windowed for long lists.
- **The tests:**
  - spec cases for the list number through setList, feeder batches, queue, shuffle, Undo, repeat all and Previous across lists;
  - e2e tests for: a tap further down (nothing disappears); a station's round showing whole with no count; the next list showing only while the last track plays, then becoming Up next from its top; a queued track staying after it plays and gone in the next run; Previous across lists.
