# Up next Shows the Whole List: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Up next shows the whole list the playing track belongs to, with the playing track marked in place and queued tracks under it. While the list's last track plays, the next list shows below; once the next list starts, Up next shows it from its top.

**Architecture:**
- **The list number.** Every queue entry carries a list number, in both queue models (`src/player/queue.ts`, `MusicQueue.kt`), pinned by the shared spec `tests/spec/queue-rules.json`.
- **The bridge.** The state sends each queue entry's kind and where each list starts. On native these travel through `QueueInfo`; on web the WebPlayer state carries them.
- **The view.** A pure function picks the rows Up next shows from the state. `UpNext.tsx` renders them.

**Tech Stack:** Preact + @preact/signals, TypeScript, Kotlin (Media3), Vitest, Playwright, JUnit (CI only).

**Spec:** `docs/superpowers/specs/2026-12-01-up-next-whole-list-design.md`

**Base:**
1. Wait until `claude/feedback-f1` is merged to main.
2. Then merge main into `claude/up-next-list` before Task 1. F1's "Loading…" line (`moreCanCome`), its handle-only Move up/down and its menu changes are part of this Up next.

## Global Constraints

- **The shared spec and both models.** `tests/spec/queue-rules.json` goes to `"version": 12`. Both runners (`src/player/queueRules.test.ts`, `QueueRulesTest.kt`) check 12, and both models pass every case. TS and Kotlin stay in step.
- **The playing mark.** The playing track is a row of the list, marked; there is no "Now playing" label row and no Played section (D26). Rows above the playing one are not dimmed.
- **No track count** in Up next's heading. "Then from the top: …" goes.
- **Headings.**
  - "Next from: <source>" over a list started from a page.
  - The source's name over a station or Home's Shuffle.
  - "Autoplay" over an Autoplay list.
  - "Queued by you" under the playing row.
  - The next list below the last track gets its own heading by the same rule.
- **Nothing scrolls by itself.** A "↓ Playing" button jumps to the playing row while it is off screen. The arrow back to the player (U2) stays.
- **No animations:** the mark moves instantly.
- **Previous** stays P1: the previous row, with the 5 s restart. It works across lists.
- **Unchanged:** Repeat one, A1/A2 feeding thresholds, station rounds, the background reserve, D28 and D29.
- **CLAUDE.md invariants:** logs name the place and error only; layer rules hold; "tracks" in UI text; `docs/STYLE.md` wording.
- **Changelog:** every user-visible change gets a line under `CHANGELOG.md` `## [1.5.0]`.

## The rules (the spec's cases pin these)

- **L1. A list number on every entry.** `setList` gives the new entries a fresh number. Each `addBatch` gives its batch a fresh number. One exception: a batch appended while the queue's last list is a single entry joins that list, so a tapped track and its first similar tracks are one list.
- **L2. Unplayed queued entries.** They always carry the playing entry's number. `addToQueue` sets it, and `keepQueuedNext` renumbers them when the playing entry's list changes.
- **L3. A played queued entry (`once`) is a row of its list.** It replaces QB4's "leaves when it would be ahead" within a list. When reached again, it plays again. It leaves only when its list ends:
  - under Repeat all, while the queue's last entry plays, every `once` other than the playing one goes;
  - when the playing entry's list number changes, the `once` entries of every other list go.
- **L4. Shuffle mixes the playing list only.**
  - **On:** entries of earlier lists keep their order before the playing track. Then come the playing track, the unplayed queued tracks, the playing list's other entries shuffled (its played and `once` rows too), and the later lists in order.
  - **Off:** back to the list order (`original`), as today.
  - For an album, this is today's SH1, apart from the `once` handling.
- **L5. `skipTo` plays the entry where it is.** J1's "a tapped autoplay entry moves next first" goes, in both models and in the spec case "a tap on an autoplay song moves it next first". Native's reseed on a tapped autoplay track stays.
- **L6. trimHistory never removes an entry of the playing list.**
- **L7. What Up next shows** (`upNextView`):
  - the entries of the playing entry's list, in queue order, the playing one marked;
  - if the entry that plays next (index + 1, or `wrapIndex` under Repeat all at the end) is in another list, that list's entries follow under their own heading.

## Review Focus

1. **A long playlist (2000 tracks).** Up next scrolls every row, and Now Playing stays responsive. Task 5 adds a render-count assertion in `perf.spec.ts`.
2. **Previous on a list's first track, back into the previous list.** It plays that list's last track, and Up next shows that list with the track marked. This is a spec case (Task 1) and an e2e test (Task 5).
3. **Offline, rows above the playing one that aren't saved.** They are dimmed and unplayable like any row. Previous offline goes to the nearest saved track (`savedAt`), across lists too. Task 4 has a unit case; Task 5 has an e2e test.
4. **A failed or empty refill while the last track plays.** "Loading…" goes away, never spins forever. It shows only while a refill is actually running: `filling`, from Task 3. Unit case in Task 4.
5. **Restoring a saved session.** List numbers come back. An old session without them restores as one list. `LastSessionTest` (Task 2).

---

### Task 1: List numbers in the web queue and the shared spec

**Files:**
- Modify: `src/player/queue.ts` (Entry, setList, addBatch, addToQueue, keepQueuedNext, skipTo, toggleShuffle, trimHistory, and new getters)
- Modify: `tests/spec/queue-rules.json` (version 12, new cases, the J1 case and the QB4 cases rewritten)
- Modify: `src/player/queueRules.test.ts` (version 12, and an `expect.lists` check)
- Test: `src/player/queue.test.ts`

**Interfaces:**
- Produces, in `MusicQueue` (TS):
  - `get listStarts(): number[]`: ascending queue indices where a list begins (the first is 0); empty for an empty queue.
  - `get kinds(): ('l' | 'q' | 'o' | 'a')[]`: one per entry. `o` is a played queued entry.
  - Entries carry `list: number`.
- In the spec format, `expect` gains `"lists"`: an array of arrays of ids, one per list, in queue order. Both runners check it.

- [ ] **Step 1: Spec cases.**
  - Bump the version to 12.
  - Add these cases, each with a `lists` expectation:
    1. `"a list and an autoplay batch are two lists"`: list a b c from a, then `addBatch [x y] auto` → lists `[[a,b,c],[x,y]]`.
    2. `"a tapped track and its first batch are one list"`: list `[t]`, then `addBatch [x y] auto:false` → `[[t,x,y]]`. A second batch → `[[t,x,y],[p,q]]`.
    3. `"a queued track takes the playing list's number"`: a b c at b, then queue q → `[[a,b,q,c]]`.
    4. `"a played queued track stays in its list and plays again when reached"`: a b c d at a, queue q, then next, next. q plays, then b, so `q` is `once` at index 1. Tap a: `skipTo a`. Then next → q plays again, and entries are a q b c d.
    5. `"under repeat all the played queued tracks go at the wrap"`: a b c, repeat all, queue q at a. Play q, then b, then c (the last). The q entry is gone: entries a b c.
    6. `"moving into the next list drops the old list's played queued tracks"`: a b with an autoplay batch x y. Queue q at a; play q, b, then x. Entries a b x y, with q gone.
    7. `"shuffle mixes only the playing list"`: list a b c d, plus batch x y as a list (`auto:false`, an endless queue), playing b. Shuffle on → `entries[0..]` keeps a first, then b, then `upNextSet` {c,d} (as a set), then x y in order. Shuffle off → a b c d x y.
    8. `"a tap on an autoplay track plays it where it is"`: replaces the J1 case. a b with autoplay x y z, at a; `skipTo z` → entries a b x y z, and the index is at z.
    9. `"previous on a list's first track goes to the previous list's last"`: a b, autoplay x y, at x; `prev 0` → current b.
    10. `"trimHistory keeps the playing list"`: an endless queue with a 60-entry round playing at its 55th → none of its entries go.
  - Rewrite the QB4 cases whose expectations assume a played queued track leaves when it would be ahead within a list (`grep -n QB4 tests/spec/queue-rules.json`), to L3.
- [ ] **Step 2: Run** `distrobox enter dev -- sh -c 'cd <worktree> && npx vitest run src/player/queueRules.test.ts src/player/queue.test.ts'` → FAIL (version, lists, new cases).
- [ ] **Step 3: Implement L1–L6 in `src/player/queue.ts`.**
  - `Entry` gets `list: number`, and a private counter `nextList` gives fresh numbers.
  - Undo (`restore`) puts an entry back with its own number.
  - `removeIds`, `dropAuto` and `dropList` are unchanged.
- [ ] **Step 4: Run** the same tests → PASS. `npm run check` passes.
- [ ] **Step 5: Commit** `Player: every queue entry knows its list (spec v12)`.

### Task 2: List numbers in the native queue

**Files:**
- Modify: `android/.../playback/MusicQueue.kt` (Entry gets `list: Int`; L1–L6 as in Task 1), `QueueOrder.kt` (NativeQueue mirrors; it exposes `listStarts()` and `kinds()`)
- Modify: `android/.../playback/LastSession.kt` (saves and restores each entry's list; a session without lists restores as list 0)
- Modify: `android/app/src/test/.../playback/QueueRulesTest.kt` (version 12, the `lists` check on the model and on the player), `MusicQueueTest.kt`, `LastSessionTest.kt`

**Interfaces:**
- Consumes: the spec v12 cases (Task 1).
- Produces, in `NativeQueue`:
  - `fun listStarts(): IntArray`
  - `fun kinds(): CharArray` (`l`, `q`, `o`, `a`)

  Both are in play order, matching the player's items.

- [ ] **Step 1: Write the failing tests.**
  - The runner checks version 12 and `lists`.
  - `LastSessionTest`:
    - `aSessionKeepsItsListNumbers`: a save then a restore gives the same `listStarts`.
    - `anOldSessionWithoutListsIsOneList`.
- [ ] **Step 2: Prove red.** Push the tests alone to a throwaway branch `claude/up-next-list-red`, run CI's Android unit tests, and record the failures. Delete that branch locally and on the remote.
- [ ] **Step 3: Implement L1–L6 in `MusicQueue.kt`, mirrored in `NativeQueue`.**
  - `onTransition` applies L3's list-change drop.
  - The repeat-all drop stays where it is today (the top run while the last entry plays), extended to every `once`.
- [ ] **Step 4: Run CI** on `claude/up-next-list` → Android unit tests are green, including QueueRulesTest's "on the player" with the session check from #194.
- [ ] **Step 5: Commit** `Android: every queue entry knows its list (spec v12)`.

### Task 3: The state carries the lists, and whether more is loading

**Files:**
- Modify: `android/.../playback/QueueCommands.kt` (`QueueInfo.listStarts: IntArray`, `QueueInfo.kinds: String`, and `QueueInfo.filling: Boolean`, written by PlaybackService after every queue change and by RadioFeeder around its fetch)
- Modify: `android/.../bridge/StateEncoder.kt`
  - Sends `queueKinds` (one letter per queue entry) and `listStarts`, always.
  - Sends `filling`.
  - Keeps `upNextKinds` and `upNextIndex` as they are.
- Modify: `src/player/native.ts` (the NativeState fields, with docs), `src/core/guards.ts` (`parseNativeState` validates them: lengths match `queueIds`, starts ascending from 0, letters in `lqoa`), `src/player/types.ts` (`PlayerState.queueKinds: QueueKind[]`, `listStarts: number[]`, `filling: boolean`), `src/player/nativePlayer.ts`, `src/player/webPlayer.ts` (the web queue's `kinds`/`listStarts`; `filling` from `autoplay.ts`'s in-flight refill)
- Modify: `src/player/autoplay.ts`. Export `autoplayFilling: ReadonlySignal<boolean>`: true while `run` is in flight, false after, including when it adds nothing or throws.
- Test: `src/core/guards.test.ts`, `src/player/nativePlayer.test.ts`, `src/player/autoplay.test.ts`, `android/.../StateEventsTest.kt` (or the encoder's existing test)

**Interfaces:**
- Consumes: `NativeQueue.listStarts()` and `kinds()` (Task 2); `MusicQueue.listStarts` and `kinds` (Task 1).
- Produces:
  - `PlayerState.queueKinds: QueueKind[]`, where `type QueueKind = 'l' | 'q' | 'o' | 'a'`.
  - `PlayerState.listStarts: number[]`.
  - `PlayerState.filling: boolean`. On native it is `st.filling || autoplayFilling`; on web it is `autoplayFilling`.

- [ ] **Step 1: Failing tests.**
  - guards: a state whose `queueKinds` length differs from `queueIds`, or whose `listStarts` aren't ascending from 0, is rejected.
  - nativePlayer: the state maps `queueKinds`, `listStarts` and `filling`.
  - autoplay: `autoplayFilling` is true during a refill and false after a refill that yields nothing or rejects.
  - Kotlin: the encoder writes `queueKinds`, `listStarts` and `filling` from `QueueInfo`.
- [ ] **Step 2: Run** the TS tests → FAIL. Prove the Kotlin test red on a throwaway branch, as in Task 2.
- [ ] **Step 3: Implement.** Use `QueueInfo` (main thread, same process) rather than MediaItem extras: the encoder reads a MediaController, whose items don't carry list numbers.
- [ ] **Step 4: Run** `npm run check` and CI → green.
- [ ] **Step 5: Commit** `Player: the state says which list each track is in`.

### Task 4: What Up next shows

**Files:**
- Create: `src/player/upNextView.ts`
- Modify: `src/player/index.ts`
  - `upNextView` is a computed, the same object until a row changes (never on a position tick).
  - `queuedIds` is derived from it.
  - `upNextSections` and `sectionsOf` go if nothing else needs them (`grep`).
- Test: `src/player/upNextView.test.ts`

**Interfaces:**
- Consumes: `PlayerState.queue`, `index`, `queueKinds`, `listStarts`, `repeat`, `wrapIndex`, `filling`, `context`, `currentAuto` (Task 3).
- Produces:

```ts
export interface ViewRow { track: Track; index: number; kind: QueueKind; playing: boolean }
export interface ViewList { heading: string; rows: ViewRow[]; queued: ViewRow[] } // queued: the rows under the playing one, shown under "Queued by you"
export interface UpNextView { list: ViewList | null; next: ViewList | null; loading: boolean }
export function upNextView(s: PlayerState): UpNextView
```

  - **The heading:**
    - "Autoplay" when the list's first entry is `a`;
    - the station's or Shuffle's label when `context.mode === 'radio'`;
    - else `Next from: ${context.label}`. For the next list, "Autoplay" or the same rule.
  - **`loading`:** `s.filling` and the playing entry is the last of the queue (no next list yet), and `moreCanCome` (from F1) allows it.

- [ ] **Step 1: Unit tests.** Each `upNextView` rule:
  - one list, playing in the middle → `rows` is the whole list with `playing` at its index, and `next` is null;
  - queued under the playing one → `queued` holds them and `rows` excludes them;
  - the last row of the list playing, with an autoplay list after → `next` is that list, heading "Autoplay";
  - the playing entry is the first of the second list → `list` is the second list, and nothing from the first;
  - Repeat all at the last entry → `next` is the list holding `wrapIndex`;
  - `filling` false → `loading` false (Review Focus 4);
  - offline: rows keep their saved state for the dim (Review Focus 3, with `savedAt`'s existing helper).
- [ ] **Step 2: Run** `npx vitest run src/player/upNextView.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS. `npm run check` passes.
- [ ] **Step 5: Commit** `Player: Up next's view is the playing list`.

### Task 5: Up next renders the whole list

**Files:**
- Modify: `src/features/now-playing/UpNext.tsx`, `now-playing.css`
- Test: `tests/e2e/autoplay.spec.ts` (the Up next tests), `tests/e2e/perf.spec.ts`, `tests/e2e/radio.spec.ts`

**Interfaces:**
- Consumes: `upNextView` (Task 4).

- [ ] **Step 1: Failing e2e tests:**
  - `a track tapped further down keeps every row: the mark moves there`: an album of 10, tap row 7 → rows 1–10 still shown, and row 7 is `aria-current`.
  - `a station's round shows whole, with no count`: tune a 40-track station → 40 rows, and no count text in the heading.
  - `the next list shows only while the last track plays, then becomes Up next from its top`: an album of 3 with Autoplay → while track 2 plays there is no Autoplay heading. At track 3, "Autoplay" and its rows show below. When the first suggestion plays, the album rows are gone and the suggestion is the first row, marked.
  - `a queued track stays after it plays and is gone in the next run`: Repeat all, queue q, play through the wrap.
  - `Previous on a list's first track shows the previous list` (Review Focus 2).
  - `↓ Playing jumps to the playing row when it is off screen, and hides when it shows`.
  - `Save queue as playlist saves the rows shown` (the list plus the queued ones).
  - `offline, an unsaved row above the playing one is dimmed` (Review Focus 3).
  - perf: with a 2000-track list, a position tick re-renders no Up next row (Review Focus 1).
- [ ] **Step 2: Run** the specs on a private-port config → FAIL.
- [ ] **Step 3: Implement.**
  - The list heading, then each row via `TrackRow`, with its playing state on the playing row.
  - "Queued by you" and its rows right under the playing row.
  - The next list's heading and rows when present, then the "Loading…" line when `loading`, or "Autoplay is off. [Turn on]" (F1).
  - Drop the count and "Then from the top: …".
  - ✕, the handle (rowDrag), Undo and the ⋯ menu work on every row but the playing one, which keeps D29's menu and has no ✕ or handle.
  - **"↓ Playing":** a small text button pinned at the bottom of Up next while the playing row is out of view (an IntersectionObserver on it). A tap scrolls the row into view (`block: 'center'`, no smooth scrolling).
- [ ] **Step 4: Run** the specs → PASS. `npm run check` and the full e2e pass (except the known local flakes).
- [ ] **Step 5: Commit** `Now Playing: Up next shows the whole list, the playing track marked`.

### Task 6: Docs, screenshots and the design's history

**Files:**
- Modify: `CHANGELOG.md` (`## [1.5.0]`), `README.md` (the Up next bullet), `docs/TESTING.md` (the Up next steps: whole list, next list, queued, Previous across lists, ↓ Playing), `docs/superpowers/specs/2026-11-22-youtube-music-player-design.md` (a D30 note: QB4 within a list, J1, SH1 and D26's Save rule as changed here), `tests/screenshots/screens.spec.ts` (an Up next shot mid-album)

- [ ] **Step 1:** CHANGELOG lines, plain: Up next shows the whole list with the playing track marked; the next list shows while the last track plays; no count.
- [ ] **Step 2:** README, TESTING and the design note.
- [ ] **Step 3:** `npm run screenshots` on a private config. Look at Up next in dark and c64 at 360 px.
- [ ] **Step 4:** `npm run check`. Push, run CI, and check every job is green.
- [ ] **Step 5: Commit** `Docs: Up next shows the whole list`.
