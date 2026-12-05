# YouTube Music player behaviour: implementation plan

Status: built in #168–#173 and the 1.5.0 release fixes; shipped in 1.5.0.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace CyberJuke's custom queue rules with YouTube Music's behaviour, as Metrolist implements it with its default settings, and ship that in 1.5.0 together with the bug fixes made since v1.4.0.

**Architecture:**
- First, `main` goes back to the pre-rewrite queue (`26ebfd0c`), and the fixes from the rewrite range are re-landed on top.
- Then Metrolist's queue model (`MusicQueue.kt`, GPL-3.0) is adapted into the native player, and translated into the web `Queue`. Its libraries are stripped and attribution headers added.
- The model is one flat list: the timeline order is the play order, which is what Up next shows. ExoPlayer's shuffle order is always `ShuffleOrder.UnshuffledShuffleOrder`, and a shuffle change reorders the timeline itself.
- One shared spec, `tests/spec/queue-rules.json` (version 5), is run against both models.
- Five PRs land in order, each merged before the next: reset, flat queue, Play next, repeat and autoplay, Up next. A sixth does the docs and the release.

**Tech Stack:** Preact 11 + @preact/signals, TypeScript 7, Vitest, Playwright (web); Kotlin, Media3 1.11.1 ExoPlayer/MediaSession, JVM tests (native); Capacitor 8 bridge.

**Spec:** `docs/superpowers/specs/2026-11-22-youtube-music-player-design.md`. Rule ids S1–S2, SH1–SH3, Q1–Q3, J1–J3, R1–R4, A1–A3, P1–P2 and U1–U3 are cited below.

U1 (Up next as one list, in its own sheet) is superseded by the design's D18 (2026-11-30): Up next is back inside Now Playing as in #169. U2 and U3 stand.

**Background:** the Metrolist sources and algorithms in `research_notes/YouTube Music queue behaviour/metrolist_algorithms.md`, which has links at commit `423bc68f`. Fetch a source file with `gh api repos/MetrolistGroup/Metrolist/contents/<path>?ref=423bc68f69dbb505d2139c9b09a3ba76026d1457 -H 'Accept: application/vnd.github.raw'`. Also read `reports/Fixes since v1.4.0.md` and `reports/YouTube Music queue behaviour.md`. All three are untracked, in the repo root.

## Global Constraints

- **Naming.** Never show "YouTube Music" in UI text; the feature is called **Autoplay** (not Vibe).
- **Layers.** `src/` imports go down the layers only (lint R1): app → features → ui → player → stores → data → core.
- **Cross-boundary changes go together** (steward §0):
  - `tests/spec/queue-rules.json`, `src/player/queue.ts` and `playback/MusicQueue.kt` with `NativeQueue`;
  - `src/player/native.ts` and `JukePlayerPlugin.kt` with `StateEncoder.kt`.
- **Attribution.** Every file adapted or translated from Metrolist starts with this comment block, with the right source path:

  ```
  Adapted from Metrolist (https://github.com/MetrolistGroup/Metrolist), <source path> at commit
  423bc68f69dbb505d2139c9b09a3ba76026d1457, GPL-3.0. Changed for CyberJuke: <one line>.
  ```

  Code that is only *inspired* by it needs a one-line `// After Metrolist <file>.<function>` comment.
- **Gates.**
  - `npm run check` passes on every commit (typecheck, ESLint `--max-warnings=0`, Vitest).
  - On the maintainer's machine, run it as `distrobox enter dev -- bash -c 'cd /var/home/thesriz/Projects/CyberJuke && npm run check'`. The same goes for `npm run e2e`; Playwright's Chromium must be installed once in `dev` with `npx playwright install chromium`.
  - Kotlin can't be built locally. It is proved by CI (`android-unit`, `android`, `emulator`) on the PR. Read the job logs; don't guess.
- **Dependencies and logs.** No new dependencies; Media3 stays 1.11.1. Logs name the place and the error only.
- **Lint and tests.**
  - Every `eslint-disable` says why after `--`.
  - Never loosen, skip or delete a test to make it pass. Rewrite a test only where its rule changed in the design, and name the rule in the commit body.
- **Commits.** `Area: what changed`, with a body that says why. One logical change per commit. Each user-visible change gets a CHANGELOG `## [Unreleased]` line in the house tone.
- **Branches and PRs.**
  - Branches are `claude/<name>` from `origin/main`.
  - PRs use the template, ticked honestly, and say that Android builds are left to CI.
  - Never merge.

## Review Focus

1. **Shuffle from the notification or a Bluetooth controller.** Toggling shuffle there, not in the app, must reorder exactly as the in-app button does, and Up next must follow. → Task 1.3.
2. **Updating from 1.4.0 with a saved session**, possibly shuffled, with queued songs. The app reopens on the same song, paused, at the same spot, with nothing lost or duplicated. → Task 1.5.
3. **A crossfade in progress while shuffle, Play next or ✕ changes the queue.** The song fading in stays next, or is dropped if it was removed. The timeline is never reordered under the incoming player. → Task 1.3.
4. **The same song twice in the queue** (Play next of a song already ahead, or a station round that repeats one). Each copy is its own entry, and skip, remove and Undo act on the copy touched. → Tasks 1.1 and 2.1.
5. **Long lists**, such as a 1,500-song Liked shuffled, or a 500-entry restored session. Shuffle on or off finishes in one pass with at most n moves, and the bridge (2,000 tracks) and Up next (50 rows) caps hold. → Tasks 1.2 and 1.4.

---

## Phase 0 · PR 1 `claude/queue-reset`: back to the queue before the rewrite, keeping its fixes

### Task 0.1: Restore the tree to `26ebfd0c` and commit the design

**Files:**
- Modify: every file changed in `26ebfd0c..origin/main` (85 files)
- Add: the design and this plan

**Interfaces:**
- Produces: a tree identical to `26ebfd0c`. That is queue rules v1 (64 cases), `NativeQueue` with `queueNext`/`setList`/`addAutoplay`, and Autoplay named Autoplay.

- [ ] **Step 1: Branch and restore.**

```bash
git fetch origin
git switch -c claude/queue-reset origin/main
git diff --binary origin/main 26ebfd0c | git apply --index
```

- [ ] **Step 2: Verify.**
  Run: `git diff --cached --quiet 26ebfd0c && echo same`
  Expected: `same`. The design and plan are still untracked at this point.
- [ ] **Step 3: Run the gates.**
  Run: `npm run check`, then `npm run e2e`
  Expected: both PASS (CI passed on `26ebfd0c`).
- [ ] **Step 4: Commit.**
  Message: `Player: back to the queue before the rewrite (26ebfd0c)`.
  The body says why: the maintainer is replacing the rules of #158–#166 with YouTube Music's behaviour as Metrolist implements it; the simpler model is the better base; the later fixes are re-landed next; see the design.
- [ ] **Step 5: Commit the design and this plan.**
  Message: `Docs: the YouTube Music player design and plan`.

### Task 0.2: Repeat all keeps a tapped song's suggestions with songs queued (#155)

- [ ] **Step 1: Pick it.**
  Run: `git cherry-pick -x 7b59357f`
  Expected: clean (checked 2026-11-22).
- [ ] **Step 2: Run** `npm run check` and `npm run e2e`. Expected: PASS. CI proves `QueueRulesTest`.

### Task 0.3: Re-land the web fixes A5–A8

Each step is one commit: `git cherry-pick -x <sha>`, resolve as noted, then `npm run check`. The details are in `reports/Fixes since v1.4.0.md`.

- [ ] **Step 1: A5, the name sheet keeps a name typed as it opens.** `7f6f8cd9`, then `86ddcfaf` (a CHANGELOG line; on conflict, keep both sides' lines).
- [ ] **Step 2: A6, a paused on-air station says a tap plays it.** `00388139`. The conflict is in `docs/TESTING.md` only: keep the cut's text and add the station line.
- [ ] **Step 3: A7, offline, a dimmed station never tunes in.** Port `e70d9272`. Keep the cut's `if (!canStartPlayback()) return;` guard and add the "No carrier" refusal. Its `radio.spec.ts` test must fail before the port and pass after it.
- [ ] **Step 4: A8, a genre Shuffle tapped before the catalog loads is capped.** Port `bc3115e9` as `.slice(0, SHUFFLE_SIZE)` in `src/features/home/Home.tsx`.
- [ ] **Step 5: Run** `npm run check` and `npm run e2e`. Expected: PASS.

### Task 0.4: Re-land B13 and the arrow back to the song playing (E4, E5)

- [ ] **Step 1: B13, offline, Next finds a saved song past 50 rows.** Pick `b6fcdaa1`.
- [ ] **Step 2: E4 and E5.** Pick `42c0cfb5 da96f4ca 73e9e7fb f2f3d5f6 61429f53`, in that order. `73e9e7fb` and `f2f3d5f6` need small manual resolutions: UpNext imports, `docs/TESTING.md`, test context. Each pick is one commit.
- [ ] **Step 3: Run** `npm run check` and `npm run e2e`. Expected: PASS.

Not re-landed:
- **Replaced by the flat Up next (Phase 4):** B1b `6034aa82` and E6 `82a2ba5f`.
- **Superseded by the new rules:** B9–B12 and B14. Phase 1's cases pin the new behaviour.
- **Now the intended behaviour:** B7 and B8, which is what Metrolist's default (legacy) shuffle does (SH2).

### Task 0.5: CHANGELOG and PR

- [ ] **Step 1: Make `## [Unreleased]` list exactly this branch's changes since v1.4.0**: the cut's lines, plus one line per Task 0.2–0.4 commit. Check with `git diff v1.4.0 -- CHANGELOG.md`.
- [ ] **Step 2: Commit and open the PR.**
  - Commit `Docs: changelog for the fixes kept from the queue rewrite`.
  - Run `git push -u origin claude/queue-reset`.
  - Open the PR "Player: back to the queue before the rewrite, keeping its fixes".
  - Drive CI to green: web, e2e ×3, android-unit, android, emulator. The maintainer merges.

---

## Phase 1 · PR 2 `claude/flat-queue`: Metrolist's queue on both sides

Rules: S1, SH1–SH3, Q1–Q3 (the model only; the menu's Add to queue uses `addToQueue` from now on), J1–J3, R2–R3 (the queue's side), P1–P2, and history trimming. Play next's menu action comes in Phase 2. Endless queues, the repeat button and the loading rules come in Phase 3; until then the loading policy stays as it is at the cut.

**Order and gates:** every task ends with its own checks passing.
- Tasks 1.1 and 1.3 are web-only and pass `npm run check`; 1.3 also passes `npm run e2e`.
- Tasks 1.2, 1.4 and 1.5 change Kotlin and end with CI green on the pushed branch (`android-unit`, `android`, `emulator`).
- The branch is first pushed at the end of Task 1.2. Task 1.1 changes the shared spec, which the old native runner can't pass, so pushing earlier would turn CI red for no reason.

### Task 1.1: Spec v5 and the web model translated from Metrolist

**Files:**
- Modify: `tests/spec/queue-rules.json` (rewrite: `"version": 5`, new `about`, `rule` and `cases`)
- Create: `src/player/musicQueue.ts`, with the attribution header; the source is `shared/src/commonMain/kotlin/com/metrolist/shared/playback/MusicQueue.kt`. It becomes `queue.ts` in Task 1.3. The old `queue.ts` stays untouched here, because the web player still uses it.
- Modify: `src/player/queueRules.test.ts` (now runs the spec against `MusicQueue`)
- Create: `src/player/musicQueue.test.ts`

**Interfaces:**
- Produces, in `src/player/musicQueue.ts`, `export class MusicQueue<T extends { id: string }>` and `export const KEEP_PLAYED = 50`:

  | Member | Behaviour |
  |---|---|
  | `constructor(rand: () => number = Math.random)` | |
  | getters `items: T[]`, `index: number`, `current: T \| null`, `length: number`, `shuffle: boolean`, `repeat: RepeatMode` | `items` is the entries in play order. |
  | getters `ahead: number`, `autoAhead: number` | Entries after the current one; autoplay entries after it. |
  | `isAuto(index: number): boolean`, `originalIds(): string[]` | |
  | `setList(items: T[], start: number, opts?: { shuffled?: boolean }): T \| null` | S1. A new queue identity. |
  | `addBatch(items: T[], auto: boolean): void` | SH3, appended at the end of both lists. |
  | `playNext(items: T[]): void` | Q1. |
  | `addToQueue(items: T[]): void` | Q2. |
  | `next(auto?: boolean): T \| null` | `auto` is the song ending by itself: repeat one replays it, and repeat all wraps. |
  | `prev(positionMs: number): 'restart' \| 'moved'` | P1: restart when `positionMs >= 5000` or at index 0; with repeat `'all'` at index 0 it wraps to the last. |
  | `skipTo(index: number): T \| null` | J1. |
  | `setShuffle(on: boolean): void` | SH1/SH2, legacy. |
  | `setRepeat(mode: RepeatMode): void` | R2: `'all'` removes autoplay entries other than the current one. |
  | `dropAuto(): number` | |
  | `move(from: number, to: number): void` | J3. |
  | `remove(index: number): number` | J2. Returns an Undo token (> 0), or 0 when nothing was removed. |
  | `restore(token: number): boolean` | J2. False for an unknown token or a replaced queue. |
  | `removeIds(ids: ReadonlySet<string>): boolean` | |
  | `upNextItems(max = 50): { item: T; index: number; auto?: true }[]` | |
  | `previousIndices(max = 50): number[]` | History: the indices before `index`, the last `max`. |
  | `trimHistory(all: boolean): void` | Keeps at most `KEEP_PLAYED` played entries that are autoplay, or of any kind when `all`. Our addition, for endless queues. |

- [ ] **Step 1: Write spec v5.**

`about` documents the case shape `{name, list, start, shuffled?, repeat?, steps}` and the ops:
- `setList {ids, start, shuffled?}`, `addBatch {ids, auto}`, `playNext {ids}`, `addToQueue {ids}`.
- `skipTo {id}` and `remove {id}`: both act on the first entry with that id after the current one, else the first entry.
- `next`, `nextAuto`, `prev {positionMs}`.
- `removeRow {id}` (as `remove`, keeping its token), then `undo`, and `removeIds {ids}`.
- `move {from, to}`: entries indices.
- `setShuffle {on}`, `setRepeat {mode}`.
- `expect {current, index, entries, history, upNext, upNextStartsWith, upNextEndsWith, upNextSet, autoIds, original}`. `original` is skipped by a runner that can't see it.

Shuffled cases assert with sets and fixed positions only. Both runners run them with 25 seeds.

| # | name | setup → steps | expect |
|---|---|---|---|
| 1 | a list starts at the tapped song; the songs before it are history | list a–e, start 2 | current c, history [a,b], upNext [d,e] |
| 2 | starting a list replaces everything | list a–c start 0; addToQueue [X]; addBatch [s1] auto; setList [d,e] start 0 | entries [d,e], autoIds [] |
| 3 | a Shuffle start puts the start song first | list a–f, start 3, shuffled | index 0, current d, upNextSet [a,b,c,e,f] |
| 4 | shuffle on puts the playing song first and mixes the rest, played ones too | list a–f start 0; next; next; setShuffle on | index 0, current c, upNextSet [a,b,d,e,f] |
| 5 | shuffle on keeps autoplay songs after the list, in order | list a–c start 0; addBatch [s1,s2] auto; setShuffle on | upNextSet [b,c,s1,s2], upNextEndsWith [s1,s2] |
| 6 | shuffle off goes back to list order at the playing song | list a–j start 0; setShuffle on; nextAuto ×3; setShuffle off | entries [a,b,c,d,e,f,g,h,i,j] |
| 7 | songs arriving while shuffled are appended unshuffled | list a–c start 0, shuffled; addBatch [s1,s2,s3] auto | upNextEndsWith [s1,s2,s3] |
| 8 | Play next goes right after the playing song | list a–c start 0; playNext [X] | upNext [X,b,c] |
| 9 | Play next twice plays the newest first | list a–c start 0; playNext [X]; playNext [Y] | upNext [Y,X,b,c] |
| 10 | Play next while shuffled is next to the playing song's list place on shuffle off | list a–e start 0; setShuffle on; playNext [X]; setShuffle off | entries [a,X,b,c,d,e], current a |
| 11 | Play next of an upcoming autoplay song moves it and makes it a list song | list a,b start 0; addBatch [s1,s2] auto; playNext [s2] | upNext [s2,b,s1], autoIds [s1] |
| 12 | Add to queue goes before the autoplay songs | list a,b start 0; addBatch [s1] auto; addToQueue [X] | upNext [b,X,s1] |
| 13 | Add to queue with no autoplay appends, in order | list a,b start 0; addToQueue [X]; addToQueue [Y] | upNext [b,X,Y] |
| 14 | Add to queue while shuffled lands after autoplay on shuffle off (Metrolist's quirk) | list a–c start 0; addBatch [s1] auto; setShuffle on; addToQueue [X]; setShuffle off | entries [a,b,c,s1,X] |
| 15 | the same song added again is a second entry | list a,b start 0; playNext [b] | entries [a,b,b] |
| 16 | a tap ahead makes what it jumps over history | list a–e start 0; skipTo d | history [a,b,c], current d, upNext [e] |
| 17 | a tap on an autoplay song moves it next first | list a,b start 0; addBatch [s1,s2,s3] auto; skipTo s3 | history [a], current s3, upNext [b,s1,s2] |
| 18 | a tap on a played song plays it; the rest stays | list a–e start 0; nextAuto ×3; skipTo b | current b, history [a], upNext [c,d,e] |
| 19 | ✕ on the playing song plays the next | list a–c start 0; remove a | current b, upNext [c] |
| 20 | Undo puts a song back at its place | list a–e start 0; removeRow c; undo | upNext [b,c,d,e] |
| 21 | Undo after moving on still uses its place | list a–e start 0; removeRow d; nextAuto; undo | entries [a,b,c,d,e], current b |
| 22 | Undo of the playing song plays it again if nothing moved on | list a–c start 0; removeRow a; undo | current a, upNext [b,c] |
| 23 | Undo after a new queue does nothing | list a,b start 0; removeRow b; setList [c,d] start 0; undo | entries [c,d] |
| 24 | Undo while shuffled keeps its list place for shuffle off | list a–f start 0; setShuffle on; removeRow d; undo; setShuffle off | entries [a,b,c,d,e,f] |
| 25 | a move unshuffled becomes the list order | list a–e start 0; move {from 4, to 1}; setShuffle on; setShuffle off | entries [a,e,b,c,d] |
| 26 | a move while shuffled is lost on shuffle off | list a–e start 0; setShuffle on; move {from 4, to 1}; setShuffle off | entries [a,b,c,d,e] |
| 27 | repeat all removes upcoming autoplay songs | list a,b start 0; addBatch [s1] auto; setRepeat all | autoIds [], upNext [b] |
| 28 | repeat all wraps to the first song | list a,b,c start 2, repeat all; nextAuto | current a |
| 29 | repeat all keeps added songs in the loop | list a,b start 0; addToQueue [X]; setRepeat all; nextAuto ×2 → current X; nextAuto | current a |
| 30 | repeat one replays at the end; Next moves on | list a,b start 0, repeat one; nextAuto → current a; next | current b |
| 31 | Previous restarts from 5 s, else goes back | list a,b start 1; prev 5000 → current b; prev 4999 | current a |
| 32 | Previous on the first song restarts it | list a,b start 0; prev 1000 | current a |
| 33 | Previous under repeat all on the first song wraps | list a,b,c start 0, repeat all; prev 1000 | current c |
| 34 | the end with repeat off stops on the last song | list a,b start 1; nextAuto | current b, upNext [] |
| 35 | removeIds drops every copy | list a,b,a,c start 1; removeIds [a] | entries [b,c], current b |
| 36 | a tap plays the copy ahead | list a,b,a,c start 0; skipTo a | index 2, history [a,b] |

`rule` holds the design's rules S1, SH1–SH3, Q1–Q3, J1–J3, R2–R3 and P1–P2 in one sentence each.

- [ ] **Step 2: Update the runner.** Point `queueRules.test.ts` at `MusicQueue`, with the v5 ops and expect keys (drop `queuedIds`, `listIds`, `place`, `queueNext`). The `removeRow`/`undo` pair keeps the token that `remove` returns. Run 25 seeds for cases with `shuffled` or a `setShuffle` step.
- [ ] **Step 3: Run** `npx vitest run src/player/queueRules.test.ts`. Expected: FAIL (`MusicQueue` doesn't exist).
- [ ] **Step 4: Translate `MusicQueue.kt` into `src/player/musicQueue.ts`.**
  - Fetch the source at `423bc68f`. Translate faithfully: `setQueue`, `toggleShuffle` (legacy path), `playNext`, `addToQueue`, `appendPage`/`addToQueue(recs)` (as `addBatch`), `skipTo`, `move`, `removeAt`, `restore` (with `mergeRestoredEntries`) and `removeSongs`.
  - Entries carry `{ item, key, auto }`. Metrolist's `queueSourceTitle` tags become a single `auto` flag: generated means `auto`.
  - Keep removals in a `Map<number, Removal>` of at most 20, cleared by `setList` (Metrolist's `undoIdentity`).
  - `next`, `prev` and the end follow Metrolist's `repeatedQueueIndex` and `skipToPrevious` (5 s), from `AndroidPlaybackPolicies.kt` and `ExoPlaybackPlayer.kt`.
  - Our additions, each marked with a comment: `trimHistory`, and the upcoming-autoplay move in `playNext`/`addToQueue`. Metrolist does that move in `PlayerConnection` (`playNextQueueEntry`, `addQueueEntry`).
- [ ] **Step 5: Run** `npx vitest run src/player/queueRules.test.ts`. Expected: PASS, all 36 cases.
- [ ] **Step 6: Write `musicQueue.test.ts`** for what the spec doesn't pin:
  - `trimHistory` (autoplay only, then `all`);
  - at most 20 Undo tokens kept;
  - the count `setRepeat('all')` removes;
  - a 1,500-song shuffle on and off leaves a permutation and the current song in place. Ruling: no timing assertion, which would flake on CI.
- [ ] **Step 7: Run** `npm run check`. Expected: PASS. The old `queue.test.ts` still tests the old queue until Task 1.3.
- [ ] **Step 8: Commit** `Player: queue rules v5 and Metrolist's queue model, translated for the web`. Don't push yet: CI's native runner reads the same spec and passes only after Task 1.2.

### Task 1.2: Metrolist's `MusicQueue` in Kotlin, run by the shared spec

**Files:**
- Create: `android/app/src/main/java/io/github/iamandelib/cyberjuke/playback/MusicQueue.kt`, adapted, with the attribution header. It is not used by the service yet.
- Modify: `android/app/src/test/java/io/github/iamandelib/cyberjuke/playback/QueueRulesTest.kt`. Its spec runner now drives `MusicQueue` through a test-side `ModelDriver` (Media3-like `next`/`prev`/repeat over the model, 5,000 ms). The old FakePlayer stays for `QueueOpsTest`, which tests the old `NativeQueue` until Task 1.4.

**Interfaces:**
- Produces: `internal class MusicQueue<T>(private val idOf: (T) -> String, private val random: Random = Random.Default)`, with the same members and meaning as the web `MusicQueue` (Task 1.1), written in Kotlin.
  - `val entries: List<Entry<T>>`, `var currentIndex: Int`, `val isShuffled: Boolean`
  - `fun setQueue(items: List<T>, start: Int, shuffled: Boolean = false)`
  - `fun toggleShuffle()`, `fun addBatch(items: List<T>, auto: Boolean)`, `fun playNext(items: List<T>): Int`, `fun addToQueue(items: List<T>): Int`
  - `fun skipTo(index: Int): Int` (the target index after a tapped autoplay song moved)
  - `fun move(from: Int, to: Int)`, `fun removeAt(index: Int): Long` (token), `fun restore(token: Long): Boolean`, `fun removeIds(ids: Set<String>): Int`
  - `fun dropUpcomingAuto(): Int`, `fun trimHistory(keep: Int, all: Boolean): Int`
  - `fun originalKeys(): List<Long>`, `fun restoreState(entries: List<Entry<T>>, current: Int, shuffled: Boolean, originalKeys: List<Long>?)`
  - Here `internal data class Entry<T>(val key: Long, val item: T, val auto: Boolean)`.
  - Navigation (`next`, `prev`, repeat) is not part of the Kotlin model: on native, ExoPlayer navigates the timeline.

- [ ] **Step 1: Write the runner.** `QueueRulesTest` runs every spec v5 case against `ModelDriver(MusicQueue)` with 25 seeds for shuffled cases.
- [ ] **Step 2: Adapt `MusicQueue.kt`** from Metrolist's source at `423bc68f`. Strip `StateFlow`, `@Serializable` and `@Transient` (no new dependencies), and make the item generic.
- [ ] **Step 3: Commit** `Player: Metrolist's queue model in Kotlin, run by the shared rules`.
- [ ] **Step 4: Push the branch** (`git push -u origin claude/flat-queue`) and wait for CI `android-unit`. Expected: PASS, with `QueueRulesTest` running 36 cases and the existing native tests unchanged.

### Task 1.3: The web player on the new model; shuffled starts and Undo by token

**Files:**
- Replace: `src/player/queue.ts` with `musicQueue.ts`, keeping the path CLAUDE.md names. That means `git mv src/player/musicQueue.ts src/player/queue.ts`, and the same for its test over `queue.test.ts`, with the class still called `MusicQueue`. Delete the old `Queue`.
- Modify: `src/player/webPlayer.ts`, `src/player/types.ts`, `src/player/native.ts` (the contract), `src/player/nativePlayer.ts` (+ test), `src/core/guards.ts` (+ test), `src/player/index.ts`, `src/player/safePlayer.ts`, `src/player/offlineGuard.ts` (+ test), `src/ui/playAll.ts` (+ test), `src/features/now-playing/UpNext.tsx` (only `removeWithUndo`, and the `queued` kind going), and the e2e named in Step 4.

**Interfaces:**
- Consumes: `MusicQueue` (Task 1.1).
- Produces:
  - `UpNextKind = 'played' | 'list' | 'autoplay'`, and `UpNextItem { track: Track; index: number; auto?: boolean }` (no `queued`).
  - `Player.playList(tracks: Track[], startIndex: number, ctx?: PlayContext, opts?: { shuffle?: boolean }): Promise<void>`.
  - `Player.remove(index: number, expectId?: string): Promise<number>` (the token, 0 for none); `Player.restore(removal: number): Promise<void>`.
  - The native contract that Task 1.4 implements:
    - `JukePlayer.setQueue({…, shuffle: boolean})`;
    - `JukePlayer.removeItem({index, expectId?}): Promise<{ removal: number }>`;
    - `JukePlayer.restore({ removal: number })`;
    - `NativeState.upNextKinds` holds `l`/`a` only (an older `q` reads as `l`);
    - `prevIndex` is the history: the last 50 indices before `index`.
  - `playAll`'s Shuffle calls `playFrom(tracks, random, ctx, { shuffle: true })` and sends no `setShuffle`. Play and row taps send `shuffle: false` (S1).

- [ ] **Step 1: Write the failing tests.**
  - `nativePlayer.test.ts`:
    - "history rows are every index before the current one": `prevIndex` [0,1,2] maps to 3 `previous` rows;
    - "a shuffled start sends shuffle: true";
    - "✕ then Undo sends the removal token back";
    - "a 1,500-song start stays within the bridge caps": at most `BRIDGE_MAX_ITEMS` tracks are sent, and a 1,500-entry state maps to 50 Up next rows and 50 history rows.
  - `playAll.test.ts`: "Shuffle starts shuffled in one call".
  - `guards.test.ts`: "a q kind from an older native reads as l".
- [ ] **Step 2: Run** `npx vitest run src/player/nativePlayer.test.ts src/ui/playAll.test.ts src/core/guards.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `webPlayer`:
    - `playList(..., opts)` calls `q.setList(..., { shuffled: opts?.shuffle })`;
    - `addAutoplay` calls `q.addBatch(tracks, true)`, and `addToQueue` calls `q.addToQueue`;
    - each transition calls `q.trimHistory(false)`;
    - `remove`/`restore` use tokens, and `publish` uses `previousIndices`.
  - `nativePlayer` sends the new contract and drops the `queued` mapping.
  - `removeWithUndo` keeps the token from `player.remove` and passes it to `player.restore`.
- [ ] **Step 4: Run** `npm run check`, then `npm run e2e`. Expected: both PASS. These e2e change because their rules changed. Rewrite each to the design's rule and name it in the commit body:
  - `autoplay.spec.ts`:
    - :277 queued tracks survive a new list → S1, a new list replaces them;
    - :486 shuffle mixes suggestions → SH1, suggestions stay after the list;
    - :684 a tap ahead keeps what it jumped over → J1, it becomes history;
    - :630/:655 Played is what was heard → everything before the playing song;
    - :204 → J2 Undo;
    - :535 the "plays next" toast → Add to queue now goes before the suggestions.
  - `player.spec.ts`:
    - :233 FIFO "Queued by you" → Add to queue appends before autoplay;
    - :421 → J1.
  - Shuffle-on/off expectations elsewhere follow SH1/SH2.
- [ ] **Step 5: Commit** `Player: the web player plays Metrolist's queue; Undo by token`. Don't push until Task 1.4: the native side of the new contract lands there.

### Task 1.4: The native player on the new model

**Files:** `playback/QueueOrder.kt` (keep `QueueOrder.moves` and `isPermutation`; delete `placeNext` and `arrange`; rewrite `QueueHost` and `NativeQueue`), `playback/ExoQueueHost.kt`, `playback/PlaybackService.kt`, `playback/QueueCommands.kt`, `playback/LastSession.kt` (compile changes only: the v1 file format stays until Task 1.5), `bridge/JukePlayerPlugin.kt`, `bridge/StateEncoder.kt`; tests `QueueRulesTest.kt` (FakePlayer), `QueueOpsTest.kt`, `QueueOrderTest.kt`, `QueueInfoTest.kt`, `CrossfadeTest.kt`, `LastSessionTest.kt` (compile changes only)

**Interfaces:**
- Consumes: Kotlin `MusicQueue` (Task 1.2), and the native contract from Task 1.3.
- Produces:
  - `internal interface QueueHost<T>`: `count`, `currentIndex`, `idAt(i)`, `itemAt(i)`, `fun moveItem(from: Int, to: Int)`, `fun insert(at: Int, items: List<T>, auto: Boolean)`, `fun setItems(items: List<T>, start: Int, positionMs: Long, auto: List<Boolean>)`, `fun removeAt(i: Int)`, `fun replaceAt(i: Int, item: T)`, `fun setAutoAt(i: Int, auto: Boolean)`, `fun seekTo(i: Int)`. Removed: `shuffleEnabled`, `serialAt`, `uidAt`, `shuffleOrder`, `setShuffleOrder`, `insertTagged`, `insertAuto`.
  - `internal class NativeQueue<T>(host: QueueHost<T>, idOf: (T) -> String, random: Random = Random.Default)`:
    - `fun setList(items: List<T>, start: Int, positionMs: Long = 0L, shuffled: Boolean = false)`
    - `fun addBatch(items: List<T>, auto: Boolean)`, `fun playNext(items: List<T>): Int`, `fun addToQueue(items: List<T>): Int`
    - `fun onShuffleModeChanged(enabled: Boolean)`, `fun onRepeatModeChanged(mode: Int)`
    - `fun onTransition()`: syncs the model's current index from the host after a natural or controller move
    - `fun skipTo(index: Int): Boolean` (whether the new current is autoplay)
    - `fun move(from: Int, to: Int)`, `fun remove(index: Int): Long`, `fun restore(token: Long): Boolean`
    - `fun removeIds(ids: Set<String>): Removal`, `fun dropUpcomingAuto(): Int`, `fun ahead(): Int`, `fun autoAhead(): Int`
    - `fun trimHistory(keep: Int, all: Boolean): Int`, `fun replace(index: Int, item: T)`
    - `fun originalIndices(): IntArray?`
    - `fun restoreSession(items: List<T>, auto: List<Boolean>, start: Int, positionMs: Long, shuffled: Boolean, original: IntArray?)`
  - Every `NativeQueue` operation runs the `MusicQueue` operation, then applies the same change to the host: an insert or remove at the same index, or `QueueOrder.moves` for a reorder. Afterwards the host's ids equal the model's, and tests assert that after every step.
  - `QueueInfo` loses `pendingSerials` and `heardUids`, and keeps `context`, `seedId` and `lastLow`. `EXTRA_QUEUE_SERIAL` is deleted.
  - `SET_LIST` gains `ARG_SHUFFLE`. `REMOVE`'s `SessionResult` extras carry `ARG_REMOVAL` (Long), and `RESTORE` takes `ARG_REMOVAL`.
  - `StateEncoder` walks the timeline linearly from `index + 1` (at most 50). Kinds are `a` if `EXTRA_AUTOPLAY`, else `l`, and `prevIndex` is `max(0, index-50) until index`.

- [ ] **Step 1: Write the failing tests.**
  - `QueueRulesTest`: a second runner over the same spec, with FakePlayer (a plain-list Media3-like host) plus `NativeQueue`, 25 seeds, asserting host ids == model ids after every step.
  - `QueueOpsTest`:
    - `replace` keeps the place and the playback, shuffled or not;
    - a shuffle of 1,500 items makes at most 1,500 `moveItem` calls and ends a permutation;
    - `restoreSession(shuffled=true, original)` gives that list order back on shuffle off;
    - `trimHistory(50, all=true)` keeps the last 50 played;
    - an Undo token from before `setList` returns false;
    - "shuffle turned on by the session reorders like the app's": flip the host's shuffle flag through the listener path, as a notification press does, and expect the same entries as `setShuffle` with the same seed (Review Focus 1).
  - `CrossfadeTest` "a reorder during a fade keeps the incoming song next": start a fade to b in [a,b,c,d] and call `onShuffleModeChanged(true)`. `handOver` adopts b, and the main timeline holds b right after the current song (Review Focus 3).
  - `QueueInfoTest`: drop the serial and heard expectations.
- [ ] **Step 2: Rewrite `NativeQueue` as the adapter, and `QueueHost`/`ExoQueueHost`.**
- [ ] **Step 3: The service.**
  - Players: `buildPlayer()` builds every ExoPlayer, the incoming crossfade player included. It uses `ExoPlayer.Builder(...).setMaxSeekToPreviousPositionMs(4_999)` (P1: Media3 goes back while the position is <= that value, and P1 restarts at 5,000 ms, so 4,999 gives exactly P1) and calls `setShuffleOrder(ShuffleOrder.UnshuffledShuffleOrder(0))` before any item is set. `startIncoming` keeps copying `old.shuffleOrder`, which is the unshuffled one.
  - Listeners:
    - `onShuffleModeEnabledChanged` calls `queue.onShuffleModeChanged(enabled)`, except while `restoring`. That flag is set around `restoreLastSession`'s `p.shuffleModeEnabled = s.shuffle`.
    - `onRepeatModeChanged` calls `queue.onRepeatModeChanged(mode)`.
    - `onMediaItemTransition` calls `queue.onTransition()`, then `queue.trimHistory(QueueCommands.KEEP_PLAYED_AUTO, all = false)` unless repeat is ALL.
    - `crossfade?.settle()` comes first in every queue edit.
  - Commands:
    - `SET_LIST` passes `ARG_SHUFFLE`, and `QUEUE_NEXT` calls `queue.addToQueue` (renamed in Phase 2).
    - `REMOVE` calls `queue.remove` and returns the token. `MOVE` calls `queue.move`. Both keep the `ARG_EXPECT` check.
    - `RESTORE` calls `queue.restore(token)`.
    - `ADD_AUTOPLAY` and `RadioFeeder.Host.addRadioItems` call `queue.addBatch(items, auto = true)`.
  - `LastSession`, compile changes only:
    - `sessionOf` writes each entry's section as `l` or `a` from `EXTRA_AUTOPLAY`, `heard` false, and `order` null;
    - `restoreLastSession` maps a section to `auto` and calls `queue.restoreSession(items, auto, index, pos, shuffled = false, original = null)`.
    - So a restored session is unshuffled until Task 1.5. Ruling: acceptable inside this PR, because 1.5 lands before the PR is opened.
- [ ] **Step 4: The bridge.**
  - `JukePlayerPlugin`: `setQueue` passes `shuffle`, `removeItem` resolves `{ removal }`, and `restore` takes `{ removal }`.
  - `StateEncoder` as above.
- [ ] **Step 5: Push; CI.** Expected: `android-unit`, `android` and `emulator` PASS. The emulator's tone and session-restore checks prove that playback follows the timeline.
- [ ] **Step 6: Commit** `Player: the native player plays Metrolist's queue; shuffle reorders its timeline`.

### Task 1.5: The saved session in the new format, and 1.4.0's still restoring

**Files:** `playback/LastSession.kt`, `playback/PlaybackService.kt` (`sessionOf`, `restoreLastSession`), `LastSessionTest.kt`

**Interfaces:**
- Produces: `LastSession(entries /* play order */, index, positionMs, durationMs, shuffle: Boolean, original: IntArray? /* list order as entry indices; null unshuffled */, repeat: Int, context, seedId, savedAtMs, offset)`, with `VERSION = 2`. `Entry.auto: Boolean` replaces `section` and `heard`.

- [ ] **Step 1: Write the failing tests.**
  - "v2 round trip keeps the play order and the list order".
  - "a 1.4.0 (v1) file restores": v1 entries in list order with `order` [2,0,1] and shuffle on become play order [e2,e0,e1], with `original` the list order. Kinds q/l/a read as list/list/auto, and the index points at the same track (Review Focus 2).
  - "a v1 file without shuffle restores in list order".
  - "the 500-entry window maps original into the window".
- [ ] **Step 2: Push; CI `android-unit`.** Expected: FAIL.
- [ ] **Step 3: Implement** v2 `encode`/`decode`, keeping v1 decoding. `restoreLastSession` sets repeat, then shuffle under `restoring`, then calls `queue.restoreSession(..., shuffled, original)`.
- [ ] **Step 4: Push; CI.** Expected: all Android jobs PASS.
- [ ] **Step 5: Commit** `Player: the saved session keeps the flat queue; 1.4.0's still opens`.

### Task 1.6: Credit Metrolist, and the PR

**Files:** `NOTICE.md` (the third-party table: Metrolist, GPL-3.0, "the queue model behind shuffle, Play next, Add to queue and Undo"), `public/licenses/THIRD-PARTY.txt`, `src/features/settings/Settings.tsx` (About credits: an `about-metrolist` line next to `about-musicbrainz`), `README.md` (Credits), `CHANGELOG.md`, `tests/e2e/settings.spec.ts`

- [ ] **Step 1: Write the failing e2e.** "About credits Metrolist": `about-metrolist` is visible and links to `https://github.com/MetrolistGroup/Metrolist`.
- [ ] **Step 2: Run** it. Expected: FAIL. **Implement**, then **run** `npm run check` and `npm run e2e`. Expected: PASS.
- [ ] **Step 3: Write the CHANGELOG lines in plain words.** They never name YouTube Music: CHANGELOG text reaches the store listing.
  - Shuffle: "Shuffle now works the way most music apps do: turning it on puts the song playing first and mixes the rest; turning it off goes back to the list's order at that song."
  - Taps: "A tap further down Up next plays that song; the ones before it count as played."
  - Starting: "Starting something new replaces the whole queue."
  - Undo: "Undo puts a removed song back exactly where it was."
  - Previous: "Previous restarts the song after 5 seconds."
- [ ] **Step 4: Commit and open the PR.**
  - Commit `Docs: credit Metrolist for the queue`.
  - Open the PR "Player: Metrolist's queue, as YouTube Music has it", and drive CI to green.
  - Run `/code-review` and the `android-reviewer` agent on the diff, and verify their findings before acting.

### Task 1.7: Fixes from the PR review of #169

The PR-level reviews (web-reviewer, android-reviewer) found these. Each gets a test that fails without its fix; all of them land on `claude/flat-queue` before #169 merges.

**Order change (ruling, 2026-11-29):** after this task, Tasks 3.1 and 3.2 also run on `claude/flat-queue`, as part of PR #169, so that `main` never has R2 (Repeat all removes suggestions) without R1 (endless queues offer only off ↔ one) and S2 (a radio's songs are list songs). Phase 2 (Play next in the menu) follows once #169 is merged.

**Files:** `src/features/now-playing/UpNext.tsx`, `src/player/queue.ts` (+ tests), `src/player/webPlayer.ts`, `android/.../playback/MusicQueue.kt`, `QueueOrder.kt`, `ExoQueueHost.kt`, `PlaybackService.kt` (+ JVM tests), `tests/spec/queue-rules.json` (only if a fix is a pure model rule), `docs/TESTING.md`

- [ ] **Fix 1: Save queue as playlist keeps a shuffled queue's play order.** `saveQueue` in `UpNext.tsx` (~:95-98) still builds `[...shown, ...queue]` when shuffled, but `queue` is the play order now, shuffled or not. Always save `queue` (the whole queue, as before), and update its docstring. Test: a 200-song shuffled album, 60 songs in → the saved playlist is exactly the queue's play order (e2e in `playlists.spec.ts`, or a unit test if `saveQueue` can be tested directly).
- [ ] **Fix 2: Undo never brings back a suggestion that a mode change removed, and stays at its place after any purge.** In both models:
  - `restore` refuses an autoplay entry while repeat is all (as `addBatch` does).
  - The players refuse it while the Autoplay setting is off: `webPlayer.restore` and the service's `RESTORE`, as main's `webPlayer.restore` did ("Autoplay rows don't come back while autoplay is off").
  - Move the pending-removal shifting from `trimHistory` into the shared `drop()` path, so `removeIds` (sign-out, NSFW off, local music off), `dropAuto`/`dropUpcomingAuto` and `setRepeat('all')` shift pending Undo positions too.
  - Tests (TS and Kotlin): ✕ an autoplay row, then `setRepeat('all')`, then Undo → no autoplay entry. ✕ a list row at index 6, `removeIds` of two songs before it, then Undo → it's back right before the song that followed it.
- [ ] **Fix 3: a failed ✕ doesn't glow or announce "Back at".** In `UpNext.tsx` (~:122-131), when `player.remove` resolves 0, Undo does nothing visible: no `restore(0)`, no glow, no announcement. Test: a stale-index remove (the native stub's STALE_INDEX path, or `webPlayer` with a mismatched `expectId`) → Undo leaves no glowing row.
- [ ] **Fix 4 (native): no full reorder check on edits that changed nothing; a linear `moves`.**
  - In `NativeQueue.edit`, skip `mirror`'s remove/reorder/insert when the model's entries are unchanged (only the current-index seek).
  - Make `QueueOrder.moves` O(n) with a position map, so `trimHistory` on every track change doesn't cost O(n²) on a 2,000-song list.
  - Tests: `QueueOpsTest` — an edit that changes nothing makes 0 host calls; `QueueOrderTest` — `moves` gives the same result as before on random permutations (25 seeds) and handles 2,000 items.
- [ ] **Fix 5 (native): remove `QueueHost.idAt`**, which no production code calls. The test fake may keep its own `idAt`.
- [ ] **Fix 6 (docs): the phone checklist matches the new rules.**
  - In `docs/TESTING.md`, rewrite the steps at ~:57 (queued songs survive a new list → S1: a new list replaces the queue), ~:61 (Repeat all fills with suggestions → R2: Repeat all removes them) and ~:66 (Shuffle on keeps played songs behind → SH1: the playing song goes first and everything else is mixed, played ones included).
  - Add four device steps:
    - (A) Autoplay off, Repeat off: play a 3-song album to song 3, ✕ it → song 2 starts from its beginning. Do it once playing and once paused.
    - (B) Crossfade 10 s: during a fade, tap Shuffle in the app and once on the notification → the fading-in song becomes current, the old one is gone within about ¼ s, Shuffle is lit everywhere, Up next is mixed, and nothing crashes.
    - (C) Update over 1.4.0 with a shuffled album plus 2 queued songs, paused at about 1:00 → it opens paused at about 1:00 on the same song, with the same Up next and Shuffle lit; Shuffle off gives the album order.
    - (D) Previous at about 4 s and about 6 s, from the app, the notification and Bluetooth → at 4 s it goes back a song; at 6 s it restarts the song.
- [ ] **Gates:** `npm run check`, `PW_WORKERS=2 npm run e2e`, then push and `gh workflow run ci.yml --ref claude/flat-queue` (CI also runs on the open PR), all jobs green. Commits are `Player: …` / `Now Playing: …` / `Docs: …`, one per fix.


---

## Phase 2 · PR 3 `claude/play-next` (stacked on `claude/flat-queue` until #169 merges): Play next and Add to queue in the menu

### Task 2.1: Bridge, players and menus

**Also in this task (parked from the #169 final review):** reword `JukePlayerPlugin.kt:757` (a tapped suggestion moves up to play next; a tapped list row makes the songs before it played), and rewrite CHANGELOG `[Unreleased]` line ~17's "A **Play next** comes later" now that it exists.

**Files:**
- `QueueCommands.kt` (`PLAY_NEXT` and `ADD_TO_QUEUE` replace `QUEUE_NEXT`), `PlaybackService.kt`, `JukePlayerPlugin.kt`
- `src/player/native.ts` (`playNext({tracks})` and `addToQueue({tracks})` replace `queueNext`), `nativePlayer.ts`, `webPlayer.ts`, `types.ts` (`Player.playNext(tracks: Track[]): Promise<void>` beside `addToQueue`)
- `safePlayer.ts`, `offlineGuard.ts` (+ test)
- `src/features/now-playing/PlayerUI.tsx` (TrackMenu), `src/ui/icons.tsx` (an `addQueue` icon in the ASCII-bitmap style), `src/ui/nav.ts` (`menuQueued` becomes `menuRow`: the menu was held on any Up next row)
- Spec: the duplicate case "Play next of a list song already ahead adds a second entry, and ✕ on one leaves the other" (list a,b,c start 0; playNext [c]; remove {id: c}, which takes the first c after the current song; expect entries [a,b,c])
- e2e: `player.spec.ts`, `autoplay.spec.ts`, `mp3.spec.ts`, `listening-cache.spec.ts`

- [ ] **Step 1: Write the failing tests.** The spec case above. Then in `player.spec.ts`:
  - "⋯ → Play next puts the song right after the playing one; a second plays first": `menu-play-next` exists, `playerCalls` include `playNext`, and Up next starts [Y,X].
  - "⋯ → Add to queue puts it after the list, before Autoplay".
  - "a held Up next row offers Remove from queue", for a list row.
  - The `menu-play-next` count-0 assertion at :240 is the rule being replaced.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/player.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - "Play next" (icon `playNext`) sits above "Add to queue" (icon `addQueue`). The toasts are "Plays next" and "Added to queue".
  - With nothing playing, both start a list (Q3), and `offlineGuard` treats both as Add to queue did.
- [ ] **Step 4: Run** `npm run check` and `npm run e2e`, and push for CI. Expected: PASS.
- [ ] **Step 5: Commit and open the PR.** Commit `Now Playing: ⋯ has Play next and Add to queue` with a CHANGELOG line, then open the PR and drive CI to green.

### Task 2.2: Follow-ups carried from the PR #169 final review

Runs on `claude/play-next` after Task 2.1. Each item has a test that fails without it, and is its own commit. Kotlin RED/GREEN goes through CI, as before.

- Q3 (Play next / Add to queue with nothing playing) resets the queue like a new list on both sides: shuffle flag off (native player flag too), `LIST_CONTEXT`, seed from the first song.
- `NativeQueue.onPlaylistChanged` also compares the current id, not only the count; pin mirror's else-branch resync with a host that moves during an edit, or drop the branch if nothing can.
- `index.ts`: clear `removedBy` when a new queue starts (bounded), and clear `removed` once a native restore resolves even if the state event lags.
- Tests: one TS assertion that two seeds shuffle differently (the model uses its RNG); a shuffled variant of the trimHistory-shifts-Undo test (both sides); an assertion for the 1.4.0 (v1) corrupt `order` fallback in `LastSessionTest`; `webPlayer.test.ts` asserts the suggestion is there before ✕; `radio.spec.ts` ~:176 proves the queue held exactly the two plays.
- `nativePlayer.ts:286-287`: drop the radio special case (a row tap passes `[t]` now).
- Cosmetic in `MusicQueue.kt`: rename `restoreState`'s `entries` parameter.

### Task 2.3: The maintainer's decisions on shuffled adds and offline Play next

Runs on `claude/play-next` (PR #170) after the fix wave. It covers two of the maintainer's Q&A decisions from 2026-11-29, written into the design's Q1/Q2 as "Maintainer's decision". The TS and Kotlin models change together with the shared spec, and each change has a test that fails without it.

- [ ] **D2: Play next or Add to queue while shuffled keeps its place after shuffle off.**
  - Play next while shuffled puts the song right after the playing song in `original`, whether it is moved (an upcoming suggestion) or copied. So after shuffle off it is still next.
  - Add to queue while shuffled puts the song before the first autoplay song in `original` too, not at its end.
  - Changes go in `src/player/queue.ts` (`insertNext`, `insertQueued`, `promote`) and `playback/MusicQueue.kt`, the same on both sides.
  - Spec: case 14 ("Add to queue while shuffled lands after autoplay on shuffle off (Metrolist's quirk)") becomes "Add to queue while shuffled stays before the suggestions on shuffle off": list a–c start 0; addBatch [s1] auto; setShuffle on; addToQueue [X]; setShuffle off → entries [a,b,c,X,s1].
  - Spec: add "Play next of an upcoming autoplay song while shuffled is next on shuffle off": list a,b,c,d start 0; addBatch [s1,s2,s3] auto; setShuffle on; playNext [s3]; setShuffle off → upNext starts with [s3], then b,c,d, then [s1,s2] as autoplay.
  - Spec: add "Add to queue of an upcoming autoplay song while shuffled stays before the suggestions on shuffle off": list a,b,c,d start 0; addBatch [s1,s2,s3] auto; setShuffle on; addToQueue [s2]; setShuffle off → entries [a,b,c,d,s2,s1,s3], autoIds [s1,s3].
  - Both runners must pass all three, and update the case-count checks.
- [ ] **D3: offline, Play next of an unsaved song is refused.**
  - In `src/player/offlineGuard.ts`, while offline and something is loaded, `playNext` of songs none of which is playable offline (saved or local) is refused with the same "No carrier" toast the list rule uses, and nothing is sent to the player.
  - With some playable and some not, only the playable ones go in.
  - Add to queue is unchanged.
  - Tests: `offlineGuard.test.ts` (refused / partial / Add to queue still adds), plus the `listening-cache.spec.ts` offline e2e (Play next of an unsaved song shows the refusal toast and changes nothing).
- [ ] **CHANGELOG:** fold D2 into the existing Unreleased Shuffle or Add to queue lines in plain words, with no Metrolist and no "YouTube Music". D3 is part of the unreleased Play next, so it needs no separate line.
- [ ] **Gates:**
  - `npm run check` and `PW_WORKERS=2 npm run e2e`.
  - Push; the PR's CI (all 7 jobs) must be green.
  - Show Kotlin RED for D2 on a throwaway branch.

---

## Phase 3 · runs on `claude/flat-queue` as part of PR #169 (moved ahead of Phase 2 on 2026-11-29; see Task 1.7): endless queues, repeat, and loading more

### Task 3.1: Endless queues and the loading rules (S2, A1–A3)

**Files:**
- `src/player/types.ts`:
  - `export const endless = (ctx: PlayContext | null): boolean => ctx?.mode === 'radio'`;
  - `export const AUTOPLAY_BATCH = 25`, `AUTOPLAY_LOW = 5`, `AUTOPLAY_MIN_AHEAD = 10`;
  - `export function wantsMore(o: { ahead: number; autoAhead: number; repeat: RepeatMode; endless: boolean; autoplay: boolean }): boolean`, which is `o.repeat === 'off' && (o.endless ? o.ahead <= AUTOPLAY_LOW : o.autoplay && o.autoAhead < AUTOPLAY_MIN_AHEAD)`.
  - `mayAutoplay`, `AUTOPLAY_FIRST`, `AUTOPLAY_MORE` and `AUTOPLAY_RESERVE` are deleted.
- `src/player/autoplay.ts`:
  - every fill is one `AUTOPLAY_BATCH`;
  - the background reserve logic goes, because suggestions now load at the list's start;
  - a batch is tagged `auto` only in list contexts.
- `webPlayer.ts`: `checkLow` uses `wantsMore`, `addAutoplay` calls `q.addBatch(tracks, !endless(context))`, `setAutoplay(false)` drops autoplay only in list contexts, and `trimHistory(endless(context))`.
- `src/ui/playAll.ts`: `playFrom` no longer turns a radio into a list when Autoplay is off.
- `src/features/radio/Radio.tsx`: `radio(stationLabel(s))`. `src/features/home/Home.tsx`: `radio(shuffleLabel(genre))`.
- `src/features/settings/Settings.tsx`: the Autoplay description is "When a list ends, similar songs keep playing. A radio or a station always keeps going."
- Native:
  - `Stations.kt`: `fun wantsMore(ahead: Int, autoAhead: Int, repeatMode: Int, endless: Boolean, autoplay: Boolean): Boolean` (same rule); delete `keepsGoing` and `mayAutoplay`.
  - `PlaybackService.kt`: `checkLow`, `addAutoplay`, `addRadioItems` (`auto = mode != "radio"`), `setAutoplay(false)` (drop only when `mode != "radio"`), and `trimHistory(all = mode == "radio")`.
  - `QueueCommands.LOW` is replaced by the shared constants.
- Tests: `types.test.ts`, `autoplay.test.ts`, `QueueInfoTest.kt`, e2e `autoplay.spec.ts`, `radio.spec.ts`, `home.spec.ts`, `interaction.spec.ts`, `settings.spec.ts`, `journeys/overnight.spec.ts`

- [ ] **Step 1: Write the failing tests.**
  - `types.test.ts` "wantsMore":

    | input | expect |
    |---|---|
    | `{ahead:5, autoAhead:0, repeat:'off', endless:true, autoplay:false}` | true |
    | `{ahead:6, autoAhead:0, repeat:'off', endless:true, autoplay:true}` | false |
    | `{ahead:40, autoAhead:0, repeat:'off', endless:false, autoplay:true}` | true (bootstrap) |
    | `{ahead:40, autoAhead:10, repeat:'off', endless:false, autoplay:true}` | false |
    | `{ahead:0, autoAhead:0, repeat:'one', endless:true, autoplay:true}` | false |
    | `{ahead:0, autoAhead:0, repeat:'off', endless:false, autoplay:false}` | false |

  - `QueueInfoTest`: the same six values on `Stations.wantsMore`.
  - e2e:
    - "With Autoplay off, a Home song still plays as its radio" (replaces autoplay.spec :445).
    - "a station's next round loads with Autoplay off".
    - "an album shows its suggestions under Autoplay from its first song".
    - "With Autoplay off, an album ends on its last song".
    - "a radio's songs show no Autoplay row".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run** `npm run check` and `npm run e2e`, and push for CI. Expected: PASS.
- [ ] **Step 5: Commit** `Player: radios and stations always keep going; Autoplay follows a list` with a CHANGELOG line.

### Task 3.2: Repeat by queue type, also from the notification (R1, R4)

**Files:**
- `src/player/types.ts`: `export function nextRepeat(mode: RepeatMode, endless: boolean): RepeatMode`
- `PlayerUI.tsx`: `NpControls` uses `nextRepeat`; delete `NEXT_REPEAT`.
- `webPlayer.ts`: `setRepeat('all')` on an endless queue sets `'off'`, and so does `playList` of an endless queue while repeat is `'all'`.
- `ModeButtons.kt`: `fun nextRepeat(mode: Int, endless: Boolean): Int`.
- `PlaybackService.kt`:
  - `updateModeButtons` passes `endless`;
  - `SessionPlayer.setRepeatMode(mode)` maps ALL to OFF while the context mode is "radio", so the notification, Bluetooth and the plugin all go through it;
  - `setList` with mode "radio" and repeat ALL sets OFF.
- Tests: `types.test.ts`, `ModeButtonsTest.kt`, e2e `autoplay.spec.ts` (:334, :376), `motion.spec.ts`

- [ ] **Step 1: Write the failing tests.**
  - `nextRepeat` on lists: `('off', false)` → `'all'`, `('all', false)` → `'one'`, `('one', false)` → `'off'`.
  - `nextRepeat` on endless queues: `('off', true)` → `'one'`, `('one', true)` → `'off'`.
  - `ModeButtonsTest`: the same values for the Media3 ints.
  - e2e:
    - "on a Home song's radio, Repeat goes off → one → off".
    - "an album with Repeat all wraps to its first song".
    - "starting a radio with Repeat all on turns it off".
    - "repeat stays as set when another album starts".
- [ ] **Step 2: Run** them. Expected: FAIL. **Implement**, then **run** `npm run check`, `npm run e2e` and CI. Expected: PASS.
- [ ] **Step 3: Commit and open the PR.** Commit `Player: Repeat all only for lists, as on YouTube Music` with a CHANGELOG line, then open the PR and drive CI to green.

---

## Phase 4 · PR 5 `claude/flat-up-next`: Up next as one list

### Task 4.1: The flat Up next (U1, U2)

Superseded by the design's D18 (2026-11-30): built in #171, then taken back out; Up next is inside Now Playing again, as in #169.

**From the maintainer's Preview feedback (2026-11-29), part of this task:**
- **F1.** The Autoplay row says just **Autoplay**: no "· similar to <song>". Now Playing's "Playing from" line while an autoplay song plays also says just "Autoplay". Shorten `autoplayLabel` everywhere, and delete its station and "More random picks" branches, which only 1.4.0-restored sessions reach now.
- **F2.** A suggestion added with Add to queue or Play next appears in the one list, with no "Next from" heading: right before the Autoplay row (Add to queue) or right after the playing song (Play next). e2e: play an album with suggestions showing, ⋯ → Add to queue on a suggestion → its row sits directly above `upnext-autoplay`, and no "Next from" text exists.

**From the maintainer's Q&A (2026-11-29), part of this task:**
- **D4.** Up next moves out of Now Playing's scroll into its own sheet (design U1). An **Up next** button below the player's controls opens it instantly (no transition; the maintainer rejected screen animations), scrolled so the playing row is in view with played rows above; Back and the sheet's close button close it, and the jump arrow still returns to the playing row inside the sheet. Reuse the app's existing sheet and Back-stack patterns (`src/ui/nav.ts`, the ⋯ and confirm sheets) rather than building a new one. Now Playing keeps only the player. e2e: the button opens the sheet; the playing row is in view on open; Back closes it and Now Playing is unchanged.
- **D5.** Drop the "50+ up next" count and the playing row's "Now playing" label; the playing row is highlighted.

**Carried into this task from earlier reviews:**
- `Entry.key` is written but never read (both models). Use it as the Up next row key if that keeps a row's DOM stable across moves; otherwise delete it on both sides and from LastSession v2 decoding, keeping old files readable.
- Delete the dead `.row.queued` CSS rule.
- `tests/screenshots/media.spec.ts:~49`: its comment says "three parts"; make it true.
- ↑ ↓ under shuffle (J3): `autoplay.spec.ts` (~795-803) still asserts the old "hidden while shuffled" rule; the new e2e above replaces it.
- Spec: add a `queue-rules.json` case for an *unshuffled* Add to queue of an upcoming autoplay song (moved to the first autoplay place, made a list song), run by both sides.
- `src/player/offlineGuard.test.ts:~218`: rename to "…, online or offline (a saved song)".

**Files:** `src/features/now-playing/UpNext.tsx`, `now-playing.css`, `src/player/types.ts`, `src/player/index.ts` (`upNextSections` → `upNextRows`); tests `types.test.ts`, e2e `autoplay.spec.ts`, `player.spec.ts`, `scrolling.spec.ts`, `press.spec.ts`, `motion.spec.ts`, `playlists.spec.ts`, `tests/screenshots/screens.spec.ts`

**Interfaces:**
- Produces: `export function rowsOf(s: Pick<PlayerState, 'upNext' | 'previous'>): { history: UpItem[]; upcoming: (UpItem & { auto: boolean })[]; autoplayAt: number }`. Here `autoplayAt` is the index in `upcoming` of the first autoplay row, or `upcoming.length` when there is none. `sectionsOf`, `UpRun` and `runs` are deleted.
- Consumes: `endless(ctx)`, `settings.autoplay`, `updateSettings`, `removeWithUndo` (Task 1.4), `saveQueue`, `useJumpButton` (Task 0.3).

- [ ] **Step 1: Write the failing tests.**
  - `types.test.ts` "rowsOf puts the Autoplay row before the first autoplay song": upcoming [l,l,a,a] gives `autoplayAt` 2. The Autoplay row goes after the last list song (maintainer, 2026-11-29): [l,a,l] gives 3.
  - e2e:
    - "Up next is one list: played songs, the playing song, what's next, then Autoplay": in that order, with no `upnext-played-fold`, no "Queued by you" and no "Next from".
    - "the Autoplay row's switch is the Autoplay setting": toggling `upnext-autoplay-toggle` changes `settings-autoplay`, and off removes the autoplay rows.
    - "a radio's Up next has no Autoplay row".
    - "↑ ↓ work while shuffled".
    - "opening Up next scrolls the playing song into view".
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Delete the Played fold, the run labels and the heading's "· Shuffled · Repeat …".
  - The header is "Playing from {label}" with `[Save queue as playlist]`.
  - History rows are dimmed, and on open the list scrolls to the playing row.
  - The Autoplay row (`upnext-autoplay`) is a switch labelled "Autoplay", shown in list contexts only, at `autoplayAt`.
  - ↑ ↓ ✕ show on every upcoming row; history rows keep ✕.
  - When nothing is upcoming, show "Autoplay is off." for a list with the setting off, else nothing.
- [ ] **Step 4: Check the result.**
  - Run `npm run check`, `npm run e2e` and `npm run screenshots`.
  - Look at Up next in all 8 themes at 360 and 412 px.
  - Expected: tests PASS, and no clipped switch or overlapping rows.
- [ ] **Step 5: Commit** `Now Playing: Up next is one list with an Autoplay switch` with a CHANGELOG line.

### Task 4.2: "Playing from" without "3 of 8" (U3)

**Files:** `src/player/types.ts` (delete `placeOf`), `src/player/index.ts` (delete `queuePlace`), `PlayerUI.tsx` (`NpFrom`), `types.test.ts`, e2e `autoplay.spec.ts`, `library.spec.ts`

- [ ] **Step 1: Write the failing e2e.** "Now Playing says Playing from the album, with no count": `np-from` is `Playing from ${album}`, with no match for `/\d+ of \d+/`.
- [ ] **Step 2: Run** it. Expected: FAIL. **Implement:** `NpFrom` shows `autoplayLabel` while an autoplay song plays, else `Playing from ${label}`. **Run** `npm run check` and `npm run e2e`. Expected: PASS.
- [ ] **Step 3: Commit and open the PR.** Commit `Now Playing: Playing from, without the song's count` with a CHANGELOG line. Open the PR, drive CI to green, and run the `web-reviewer` agent on the diff.

---

## Phase 5 · PR 6 `claude/ytm-docs`: docs, then the release

### Task 5.1: Docs match the player

**Files:**
- `README.md`: the Features lines for Autoplay, Now Playing and the queue.
- `docs/TESTING.md`: replace the queue, shuffle, repeat and autoplay checks with one tick per design rule. Keep the crossfade and gapless checks, and add "shuffle from the notification reorders Up next".
- `fastlane/metadata/android/en-US/full_description.txt`.
- `media/` via `npm run media`.
- The design's status line: built.

- [ ] **Step 1: Edit** the files above, run `npm run media` and check the regenerated images.
- [ ] **Step 2: Check.**
  - Run `npm run check`. Expected: PASS.
  - Run `grep -rn "Vibe\|Queued by you\|From the top\|On the way" src README.md docs/TESTING.md fastlane`. Expected: no hits.
- [ ] **Step 3: Commit** `Docs: the player as YouTube Music has it`, and open the PR.

### Task 5.2: Release 1.5.0

- [ ] **Step 1: Run `/release-review 1.5.0`.** That covers the whole-app review with the four reviewer agents, verified findings, `npm run e2e` twice, CI green, and the `## [1.5.0]` CHANGELOG section in a PR.
- [ ] **Step 2: Phone check.** The maintainer tries a Preview on a phone with `docs/TESTING.md`. Optionally they also run the 10 YouTube Music phone tests; a rule those contradict gets its own fix PR first.
- [ ] **Step 3: Publish.** The maintainer runs **Actions → Release** with `1.5.0`. Then run `/release-review after v1.5.0`.

## Task 5: Queued by you (D19–D21, 2026-11-30)

Rules QB1–QB8 in the design. One PR (`claude/queued-by-you`), three tasks in order:
- **5.1 The queue models and the shared spec.** `queued` per entry in `src/player/queue.ts` and `playback/MusicQueue.kt`. Add to queue at the bottom of the queued run, moving an upcoming copy (QB1, QB2). The run stays after the playing song through skipTo, next, prev, setList, shuffle, removal and restore (QB3). It clears when a queued entry becomes current (QB4). `playNext` goes from both models (QB8). `QueueOrder`/`NativeQueue` and `LastSession` carry the flag (QB7, read old sessions). `tests/spec/queue-rules.json` goes to v6: the Q1/Q2 cases go, QB cases come in, and both sides run them.
- **5.2 The bridge and Up next.** The state's Up next items say `queued` (`StateEncoder`, `native.ts`, `nativePlayer`, `webPlayer`). `UpNextKind` gets `queued`, and Up next shows "Queued by you" first (QB6); ↑ ↓ stay within it. Play next goes from the menus, `PlayerUI`, `JukePlayerPlugin`, `safePlayer`, icons, and the offline guard: D3 moves to Add to queue (QB8). e2e covers QB1–QB6.
- **5.3 Docs.** CHANGELOG 1.5.0, `changelogs/1005000.txt`, README, TESTING, and the Metrolist adaptation headers.
