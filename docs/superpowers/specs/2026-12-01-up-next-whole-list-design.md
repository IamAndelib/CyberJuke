# Up next shows the whole queue, the playing track in place

Status: built (Tasks 1–4; the "↓ Playing" button and the Up next heading were dropped by the maintainer during Task 3). Design, from Q&A with the maintainer on 2026-12-01, after research on how other players do it (`.superpowers/research/queue-display.md`). For 1.5.0.

## Intent and the why

The maintainer's main goal is this: "make the song that i tap to play in a list stay there showing that its playing (like the home feed) instead of getting it out of the list being shown".

Today Up next lists only the tracks after the playing one. A track tapped further down makes every row above it vanish. A station's Up next shows "8 tracks", then jumps to "50+" when its next round arrives.

They want nothing to jump or disappear, so the list is easy to follow by eye. They also want it done the way the major players do it: "we don't wanna invent new rules or anything as its not needed".

## How the major players do it

From the research:
- Metrolist, InnerTune, SimpMusic, NewPipe and (most likely) YouTube Music keep **one queue**: the tracks that played, the playing one, then what's next.
- Their queue view shows **that whole queue as one list, with the playing track highlighted in place**.
- Autoplay and radio tracks are **added at the bottom as they load**.
- Previous plays the row above. No player loads a previous list: the tracks are still in the queue.

Our player already keeps this one queue (the state's `queue`/`index`); Up next just shows only the part after the playing track.

## What the maintainer decided

1. **Up next shows the whole queue** in play order. The playing track is **marked in its row** (Home's playing-row look) and nothing above or below it disappears. A track tapped further down plays, and the mark moves there.
2. **Autoplay and a station's next round** appear at the bottom as soon as they load, under their heading, as the other players do.
3. **Queued by you sits on top, as in Spotify** (the maintainer, 2026-12-03, M2): Spotify's "Next in queue", then "Next from". Up next reads:
   - "Queued by you", only when there are any: they play right after the playing track;
   - "Next from <source>" (or the station's or Shuffle's name, or "Similar tracks"): the list whole and unsplit, one heading, the playing row marked in place, rows above and below it;
   - "Autoplay" at the bottom once loaded.

   Only the view orders the blocks: the queue keeps the queued tracks right after the playing one, and Save as playlist saves the play order.
4. **A queued track works as in Spotify** (the maintainer, 2026-12-02, after the review found that keeping "doesn't come back when the album repeats" needed extra wrap detection). It plays right after the playing track. As soon as another track plays after it (its end, Next, Previous, a tap, an offline skip or the wrap), it leaves the queue; it is in Recently played. Previous while it plays goes to the row above it. This replaces QB4 and D23.
5. **A tapped Autoplay track plays where it is.** The mark moves there, as for any row. Metrolist's "moves up under the playing track first" (J1) goes. The later suggestions still follow the tapped track (the reseed stays).
6. **No "Up next" heading and no track count** (the maintainer, 2026-12-03, M3: "redundant"). The section starts with its first block's heading, [Save as playlist] at its right, and keeps "Up next" as its accessible name. The big apps show no count, and ours was the number that jumped.
   - **Shuffle and Repeat** (M4) show on the list's own heading: "Next from Thriller · Shuffled · Repeat all". Never on Queued by you or Autoplay.
7. **Nothing scrolls by itself.** Up next shows the queue from its first row. There is no "↓ Playing" button (the maintainer, 2026-12-03, M1: "not necessary"). The arrow back to the player (U2) stays.
8. **It shipped in 1.5.0.**

## Claude's calls (the builder can raise them)

- **Unchanged queue rules.** Everything not named above stays as it is: Previous (P1), Shuffle (SH1: the playing track first, the rest mixed, played ones too), Repeat all and one, autoplay feeding (A1/A2), station rounds, D28, D29, Undo and the drag handle.
- **Rows above the playing one** look like every other row, not dimmed. ✕, the handle and ⋯ work on them as on any row. The playing row has no ✕ or handle, and keeps D29's menu.
- **Headings:** one per block, as decision 3 lays them out. A drag stays within its block, and a list row never crosses the playing row (R1).
- **Repeat all's "Then from the top: …"** line stays as it is.
- **Save queue as playlist** saves the whole queue in play order (the queued tracks right after the playing one, where they play). D26's rule was "what Up next shows": the same tracks, in the order they play.
- **The rows above on an endless queue** (a station, a radio) are the played tracks the player keeps: at most 50 (`KEEP_PLAYED_AUTO`), as today. The oldest leave the top as new ones play.
- **"Loading…"** (F1) shows only while a refill is actually running. If a refill fails or adds nothing, the line goes. The review of F1 found it could spin forever.

## Approaches

- **Picked: show the queue the player already has.** It is one flat list with the playing row marked; the state sends each entry's kind for the whole queue. It's how the major players do it, and it adds no new queue concept.
- **Rejected: one list at a time, with a list number on every entry** (this doc's first version). It needs a new concept in both queue models and the shared spec. The maintainer: "a lot of work… we don't wanna invent new rules".

## Constraints

- `tests/spec/queue-rules.json` and both queue models (`src/player/queue.ts`, `MusicQueue.kt`) stay in step. The two rule changes (queued tracks as in Spotify, J1) are spec cases, and the version goes to 12.
- **The bridge sends each entry's kind for the whole queue.** Today kinds come only for the tracks ahead (`upNextKinds`), and a played queued row above needs its "+". `src/player/native.ts` and `StateEncoder` change together.
- **A long playlist (up to 2000 tracks, BRIDGE_MAX_ITEMS):** every row is reachable by scrolling, as in Liked, and Now Playing stays responsive.
- **No animation:** the mark moves instantly. The CLAUDE.md invariants hold.

## Non-goals

- No list numbers and no swapping to a "new list".
- No Played section and no "Now playing" label row (D26). The playing track is a row of the queue, marked.

## Left to the builder

- **Kind letters:** the letter for a played queued entry (`o`).
- **The state field:** its name and when it is sent.
- **The tests:**
  - spec cases for the two rule changes;
  - e2e tests for: a tap further down (every row stays, the mark moves); a station's queue with no count; Autoplay rows appearing at the bottom; a queued track gone once the next one plays; Previous; and Save.
