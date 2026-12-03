# Up next Shows the Whole Queue: Implementation Plan

Status: built; the "↓ Playing" button and the Up next heading were dropped by the maintainer during Task 3 (see the spec).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Up next shows the player's whole queue in play order, with the playing track marked in its row, so a tapped track stays where it is. Two queue rules change: a queued track leaves the queue once another plays (as in Spotify), and a tapped Autoplay track plays where it is.

**Architecture:**
- **The queue is unchanged.** The player already keeps one queue (`state.queue`/`index`). Up next renders it whole.
- **The rule changes.** Two queue rules change in both models and the shared spec (v12).
- **The bridge** adds each entry's kind for the whole queue and a `filling` flag.

**Tech Stack:** Preact + @preact/signals, TypeScript, Kotlin (Media3), Vitest, Playwright, JUnit (CI only).

**Spec:** `docs/superpowers/specs/2026-12-01-up-next-whole-list-design.md`

**Base:**
1. Wait until `claude/feedback-f1` is merged to main.
2. Then merge main into `claude/up-next-list` before Task 1. F1's "Loading…" line (`moreCanCome`) and its handle-only Move up/down are part of this Up next.

## Global Constraints

- **The shared spec and both models.** `tests/spec/queue-rules.json` goes to `"version": 12`. Both runners (`src/player/queueRules.test.ts`, `QueueRulesTest.kt`) check 12, and both queue models pass every case. TS and Kotlin stay in step.
- **Only two queue rules change:**
  - Queued tracks as in Spotify (the maintainer, 2026-12-02): a queued track leaves the queue as soon as another track plays after it.
  - J1: a tapped Autoplay track plays where it is, and native's reseed stays.

  Everything else is unchanged: P1, SH1, A1/A2, station rounds, Repeat, D28 and D29.
- **The playing track** is a row of the queue, marked. No "Now playing" label row and no Played section (D26). Rows above the playing one are not dimmed.
- **No track count** in Up next's heading. Repeat all's "Then from the top: …" stays.
- **Nothing scrolls by itself.** A "↓ Playing" button jumps to the playing row while it is off screen. U2's arrow stays.
- **No animations.**
- **CLAUDE.md invariants:** logs name the place and error only; layer rules hold; "tracks" in UI text; `docs/STYLE.md` wording.
- **Changelog:** every user-visible change gets a line under `CHANGELOG.md` `## [1.5.0]`.

## Review Focus

1. **A long playlist (2000 tracks).** Every row scrolls, and a position tick re-renders no Up next row. `perf.spec.ts`, Task 3.
2. **Previous right after a played queued track** goes back to it and plays it (as today). Tapping a row above it, then reaching it again, plays it again. Spec cases, Task 1.
3. **Offline:** an unsaved row above the playing one is dimmed and refused like any row. Previous offline still goes to the nearest saved track (`savedAt`). e2e, Task 3.
4. **A failed or empty refill:** "Loading…" goes away and never spins forever. Unit, Task 2.
5. **A station or radio:** rows above are the kept played tracks (at most 50). New rounds appear at the bottom, and no row above the playing one moves when one arrives. e2e, Task 3.

---

### Task 1: The two queue rules, in both models and the spec

**Files:**
- Modify: `tests/spec/queue-rules.json` (version 12; the J1 case and the QB4 cases rewritten; new cases)
- Modify: `src/player/queue.ts` (`keepQueuedNext`, `skipTo`), `src/player/queueRules.test.ts` (version 12)
- Modify: `android/.../playback/MusicQueue.kt` (`keepQueuedNext`, `skipTo`), `QueueOrder.kt` if its mirror depends on them, `android/app/src/test/.../QueueRulesTest.kt` (version 12)

**Interfaces:**
- Produces, in both models:
  - `keepQueuedNext` no longer drops `once` entries that are ahead of the current one. It drops them only under Repeat all, while the queue's last entry plays (today's top-run rule, extended to every `once` but the playing one).
  - `skipTo(index)` plays the entry at `index` with no reorder.

- [ ] **Step 1: Spec v12.**
  - Rewrite the case "a tap on an autoplay song moves it next first" as "a tap on an autoplay song plays it where it is". a b, autoplay x y z, at a; `skipTo z` → entries a b x y z, current z.
  - Rewrite every QB4 case that expects a played queued track to leave when it would be ahead (`grep -n "QB4" tests/spec/queue-rules.json`): it stays, and plays again when reached.
  - Add:
    - "a played queued track plays again after a tap above it": a b c, queue q at a; play q, then b; `skipTo a`; then next → q, and entries a q b c.
    - "Repeat all's wrap drops played queued tracks": a b c, repeat all, queue q at a; play q, b, c → entries a b c, and the wrap goes to a.
  - Keep "Previous right after a played queued track goes back to it" as is.
- [ ] **Step 2: Run** `distrobox enter dev -- sh -c 'cd <worktree> && npx vitest run src/player/queueRules.test.ts src/player/queue.test.ts'` → FAIL. For Kotlin, push the spec change alone to a throwaway branch `claude/up-next-list-red`, run CI's Android unit tests, record the failure, then delete the branch locally and on the remote.
- [ ] **Step 3: Implement** in `queue.ts` and `MusicQueue.kt`, keeping them in step. Update the comments that state QB4 or J1, and update `docs/superpowers/specs/2026-11-22-youtube-music-player-design.md` with a D30 note citing this design.
- [ ] **Step 4: Run** the vitest files → PASS. `npm run check` passes. CI's Android unit tests are green.
- [ ] **Step 5: Commit** `Player: a played queued track stays a row; a tapped suggestion plays in place (spec v12)`.

### Task 2: The state carries the whole queue's kinds, and whether more is loading

**Files:**
- Remove `wrapIndex` from the state (it is always 0 now that only the playing track can be a played queued one): `native.ts`, StateEncoder/StateEvents, `types.ts`, `guards.ts`, `wrapsTo` (Task 1's finding).
- Modify: `android/.../bridge/StateEncoder.kt`
  - Sends `queueKinds`, one letter per queue entry: `l` list, `q` queued, `o` played queued, `a` autoplay. Read from each item's tag, as `upNextKinds` is.
  - Sends `filling` from `QueueInfo.filling`.
- Modify: `android/.../playback/QueueCommands.kt` (`QueueInfo.filling`, `@Volatile`) and `RadioFeeder.kt` (set around its fetch)
- Modify: `src/player/native.ts` (NativeState `queueKinds: string`, `filling: boolean`, with docs), `src/core/guards.ts` (`parseNativeState`: `queueKinds` has the length of `queueIds` and only `lqoa`; else the event is rejected as today's guards do)
- Modify: `src/player/types.ts`:

  ```ts
  type QueueKind = 'l' | 'q' | 'o' | 'a'
  PlayerState.queueKinds: QueueKind[]
  PlayerState.filling: boolean
  ```

- Modify: `src/player/nativePlayer.ts`, `src/player/webPlayer.ts` (the web queue exposes `kinds`)
- Modify: `src/player/autoplay.ts`. Export `autoplayFilling: ReadonlySignal<boolean>`: true while a refill (`run`) is in flight, false after, including when it adds nothing or throws.
- Test: `src/core/guards.test.ts`, `src/player/nativePlayer.test.ts`, `src/player/autoplay.test.ts`, the encoder's Kotlin test (`StateEventsTest.kt` or a new `StateEncoderTest.kt`)

**Interfaces:**
- Produces:
  - `PlayerState.queueKinds` (same length as `queue`).
  - `PlayerState.filling`: on native `st.filling || autoplayFilling.value`; on web `autoplayFilling.value`.
  - `MusicQueue.kinds: QueueKind[]` (TS).

- [ ] **Step 1: Failing tests.**
  - guards: wrong-length or bad-letter `queueKinds` is rejected.
  - nativePlayer: maps `queueKinds` and `filling`.
  - autoplay: `autoplayFilling` is false after an empty refill and after a rejected one.
  - Kotlin: the encoder writes `queueKinds` for played, playing and upcoming items, and `filling`.
- [ ] **Step 2: Run** the TS tests → FAIL. Prove the Kotlin test red on a throwaway branch, as in Task 1.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run check` and CI → green.
- [ ] **Step 5: Commit** `Player: the state says each queued track's kind, and when more is loading`.

### Task 3: Up next renders the whole queue

**Files:**
- Modify: `src/player/types.ts` (`sectionsOf` → a whole-queue `queueRows(state)`), `src/player/index.ts` (`upNextSections` becomes `queueView`, the same object until a row changes, never on a position tick; `queuedIds` derived from it)
- Modify: `src/features/now-playing/UpNext.tsx`, `now-playing.css`
- Test: `src/player/types.test.ts` (or `queueView.test.ts`), `tests/e2e/autoplay.spec.ts` (Up next tests), `tests/e2e/radio.spec.ts`, `tests/e2e/perf.spec.ts`

**Interfaces:**
- Consumes: `PlayerState.queue`, `index`, `queueKinds`, `filling`, `context` (Task 2).
- Produces:

```ts
export interface QueueRow { track: Track; index: number; kind: QueueKind; playing: boolean }
export interface QueueRun { heading: 'list' | 'queued' | 'autoplay'; rows: QueueRow[] } // a played queued row (o) runs with the list
export interface QueueView { runs: QueueRun[]; loading: boolean }
export function queueView(s: PlayerState): QueueView
```

  - `loading` is `s.filling && nothing is after the playing row && moreCanCome(...)` (F1).

- [ ] **Step 1: Failing tests.**
  - Unit, `queueView`:
    - a list playing in its middle → one `list` run with every row, `playing` on its index;
    - queued tracks → a `queued` run right after the playing row;
    - autoplay at the end → an `autoplay` run;
    - a played queued row `o` above → inside the list run;
    - `filling` false → `loading` false.
  - e2e:
    - `a track tapped further down keeps every row: the mark moves there`: an album of 10, tap row 7 → rows 1–10 shown, row 7 `aria-current="true"`.
    - `a station shows no count, and a new round adds rows at the bottom without moving the ones above`.
    - `a queued track leaves Up next once the next track plays, and Previous then goes to the row above it`.
    - `a tapped Autoplay row plays where it is`.
    - `↓ Playing jumps to the playing row when it is off screen, and hides when it shows`.
    - `Save queue as playlist saves the whole queue`.
    - `offline, an unsaved row above the playing one is dimmed` (Review Focus 3).
    - perf: a 2000-track list, where a position tick re-renders no Up next row (Review Focus 1).
- [ ] **Step 2: Run** them on a private-port Playwright config → FAIL.
- [ ] **Step 3: Implement.**
  - Each run gets its heading: the list run's "Next from: <source>", or the station's or Shuffle's name; "Queued by you"; "Autoplay".
  - Each row through `TrackRow`, the playing row in its playing state with `aria-current`, no ✕ or handle, and D29's menu.
  - ✕, the handle (rowDrag), Undo and ⋯ on every other row.
  - Drop the count.
  - Keep "Then from the top: …", and F1's "Loading…" (now on `loading`) and "Autoplay is off. [Turn on]".
  - **"↓ Playing":** a small text button pinned at the bottom of Up next while the playing row is out of view (an IntersectionObserver). A tap scrolls the row into view, `block: 'center'`, with no smooth scrolling.
  - **Save queue as playlist** saves `queue` top to bottom.
- [ ] **Step 4: Run** the specs → PASS. `npm run check` and the full e2e pass (except the known local flakes: `interaction.spec.ts:61`, `listening-cache.spec.ts:82`, `account.spec.ts` ~413).
- [ ] **Step 5: Commit** `Now Playing: Up next shows the whole queue, the playing track in place`.

### Task 4: Docs and screenshots

**Files:**
- Modify: `CHANGELOG.md` (`## [1.5.0]`), `README.md` (the Up next bullet), `docs/TESTING.md` (the Up next steps), `tests/screenshots/screens.spec.ts` (an Up next shot mid-album)

- [ ] **Step 1:** CHANGELOG lines, plain:
  - Up next shows the whole queue, with the playing track marked where it is;
  - a played queued track stays until Repeat all starts over;
  - a tapped suggestion plays where it is;
  - no count.
- [ ] **Step 2:** README and TESTING steps (tap further down, ↓ Playing, queued after the wrap, a station's new round).
- [ ] **Step 3:** `npm run screenshots` on a private config. Look at Up next in dark and c64 at 360 px.
- [ ] **Step 4:** `npm run check`. Push, run CI, and check every job is green.
- [ ] **Step 5: Commit** `Docs: Up next shows the whole queue`.
