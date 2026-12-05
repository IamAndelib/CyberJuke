# Signal Radio Page Implementation Plan

Status: built in #191; shipped in 1.5.0.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Radio tab gets an on-air/Scan card, All | YM | ZM band filters, full taglines, and Now Playing gets ‹ › to hop stations across the dial.

**Architecture:** Pure station logic (scan pick, dial neighbour) lives in `src/player/radio.ts`; starting a station is one shared helper in `src/ui/playAll.ts` used by the Radio tab and Now Playing (features never import each other); the band filter is a persisted pref beside the Genres/Artists sort.

**Tech Stack:** Preact 11 + @preact/signals, TypeScript, Vitest, Playwright (no Kotlin changes).

**Spec:** `docs/superpowers/specs/2026-12-01-radio-page-design.md`

## Global Constraints

- No animation on the card, Scan or the hop buttons; taglines never scroll as tickers.
- UI text says "tracks", headings use the "//" style, sentence case per `docs/STYLE.md` if present.
- Offline, every new way to start a station is refused exactly as a station row is (`canStartPlayback()` shows "No carrier").
- No favourites, no grid view, no change to stations' rounds, data, ⓘ sheet or native code.
- Layer rules (ESLint R1): `features/radio` and `features/now-playing` don't import each other.
- Every user-visible change gets a CHANGELOG line under the unreleased `## [1.5.0]` section.

## Review Focus

1. Offline: Scan, the card and ‹ › change nothing and show "No carrier"; no half-started station. → Task 3 and Task 4 e2e.
2. A double tap on Scan starts only one station (busy guard, as Home's hero). → Task 3 e2e.
3. A filter hiding the on-air station's band: the card still shows it; Scan picks within the viewed band. → Task 1 unit + Task 3 e2e.
4. A station track played from Liked shows Now Playing's card without ‹ ›, and the Radio card says "Feeling lucky?". → Task 3 and Task 4 e2e.
5. Paused station: the card text plays it; ‹ › still shown and work. → Task 3 and Task 4 e2e.

---

### Task 1: Station picks and the shared tune-in

**Files:**
- Modify: `src/player/radio.ts`
- Modify: `src/ui/playAll.ts`
- Test: `src/player/radio.test.ts` (create if absent), `src/ui/playAll.test.ts`

**Interfaces:**
- Produces: `export type RadioBand = 'all' | Band` (radio.ts); `scanPick(band: RadioBand, on: Station | null, rng?: () => number): Station`; `dialNeighbour(s: Station, step: 1 | -1): Station`; `tuneStation(s: Station): Promise<void>` (playAll.ts).

- [ ] **Step 1: Write failing tests** in `radio.test.ts`:
  - `scanPick('ym', null, () => 0)` returns a YM station; `scanPick('zm', zmStation, rng)` never returns `zmStation` over 50 seeded picks; `scanPick('all', s, rng)` can return either band and never `s`.
  - When every candidate is excluded (a band whose only station is on air — build it by passing a stub list via the internal helper if needed, or assert the fallback with a one-station filter), it returns the on-air station rather than throwing.
  - `dialNeighbour(lastYm, 1)` is the first ZM station; `dialNeighbour(lastZm, 1)` is the first YM station; `dialNeighbour(firstYm, -1)` is the last ZM station; `dialNeighbour(s, 1)` then `-1` returns `s`.
  - In `playAll.test.ts`: `tuneStation(s)` calls `player.playList` with `stationQueue(s)`-shaped tracks and context `radio(stationLabel(s))`, and does nothing when `canStartPlayback()` is false.
- [ ] **Step 2: Run** `distrobox enter dev -- sh -c 'cd <worktree> && npx vitest run src/player/radio.test.ts src/ui/playAll.test.ts'` → FAIL (not defined).
- [ ] **Step 3: Implement.** `scanPick`: candidates = `STATIONS` filtered by band, minus `on`; empty → `on ?? first of band`; pick with `rng`. `dialNeighbour`: index in `STATIONS` (already band then frequency) ± step, wrapped. `tuneStation`: `if (!canStartPlayback()) return;` then `playAll(stationQueue(s), { shuffle: false, ctx: radio(stationLabel(s)) })`.
- [ ] **Step 4: Run** the same tests → PASS; `npm run check` passes.
- [ ] **Step 5: Commit** `Player: station picks for Scan and the dial, one way to tune in`.

### Task 2: Band filter preference and the Radio list

**Files:**
- Modify: `src/stores/prefs.ts`, `src/features/radio/Radio.tsx`, `src/features/radio/radio.css` (or the CSS file that styles `.station`)
- Test: `tests/e2e/radio.spec.ts`

**Interfaces:**
- Consumes: `RadioBand`, `tuneStation` (Task 1); `stationPlaying` (radio.ts); `Rail` (`src/ui/components/Rail`).
- Produces: `export const radioBand = signal<RadioBand>('all')` in prefs.ts, persisted with `bind(radioBand, 'prefs.radioBand', ['all', 'ym', 'zm'])`.

- [ ] **Step 1: Write failing e2e tests** in `radio.spec.ts`:
  - `the band filter shows All, YM or ZM, and is remembered`: the top bar's right slot has a radiogroup with "All", "YM", "ZM" (testids `radio-band-all|ym|zm`); YM shows only `band-ym` (its "8 stations" heading kept), ZM only `band-zm`; after a reload ZM is still selected.
  - `a tagline shows whole, on up to two lines`: CIPHER's `.row-artist` text equals the full tagline from stations.json and isn't clipped (`scrollWidth <= clientWidth`), at 360 px.
  - `Now Playing's station card shows its station's band`: with ZM selected and a YM station playing, tapping `np-signal` switches the filter to YM and focuses that station's row.
- [ ] **Step 2: Run** them → FAIL.
- [ ] **Step 3: Implement.** Pref as above. In `Radio`: `right={<div class="rail-slot"><Rail items={BAND_ITEMS} value={radioBand.value} onChange={...} label="Band" testid="radio-band" /></div>}` with items All/YM/ZM; render only the chosen band's section(s). `onAir` becomes `stationPlaying(playContext.value, player.state.value.seed?.id)`. In `useStationToShow`, before looking up the row: if the target's band is hidden, set `radioBand.value = station.band`. Taglines: `white-space: normal` with a two-line clamp on `.row.station .row-artist`.
- [ ] **Step 4: Run** the radio spec → PASS; existing radio tests still pass; `npm run check` passes.
- [ ] **Step 5: Commit** `Radio: All | YM | ZM filters and whole taglines`.

### Task 3: The on-air and Scan card

**Files:**
- Create: `src/features/radio/OnAirCard.tsx`
- Modify: `src/features/radio/Radio.tsx` (render it above the bands), its CSS
- Test: `tests/e2e/radio.spec.ts`

**Interfaces:**
- Consumes: `scanPick`, `tuneStation`, `radioBand`, `stationPlaying`; `currentTrack`, `isPlaying`, `player`, `nowPlayingOpen`.
- Produces: `OnAirCard()` (no props).

- [ ] **Step 1: Write failing e2e tests:**
  - `with nothing on air the card says "Feeling lucky? / Scan the dial / Tunes to a random station", and Scan plays a random station`: tap `radio-scan` → a station's context ("Playing from Signal Radio · …") and the card now shows `ON AIR · <freq>`, the callsign, and `<title> · <artist>`.
  - `Scan picks from the band in view and never the one on air`: with YM selected and a YM station on air, Scan five times; every new station is YM and differs from the one before.
  - `a double tap on Scan starts one station` (count `setQueue` test-hook calls = 1).
  - `the card's text opens Now Playing while playing, and plays when paused` (`radio-onair`).
  - `offline, Scan and the card change nothing and say No carrier`.
  - `a station track played from Liked leaves the card at "Feeling lucky?"`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with Home's hero classes (`.dos`, `.hero.dos-frame`, `.hero-text`, `.hero-kicker`, `.hero-title`, `.hero-sub`, `.hero-btn`) but as a container: the text area is a button (`radio-onair`) only while on air; the round `.hero-btn` is its own button (`radio-scan`, aria-label "Scan: tune to a random station"), with `aria-busy` and a spinner while starting (as Home's `busy`). Scan icon: `refresh` from `icons.tsx`. Copy: on air → kicker `ON AIR · {stationFreq}`, title callsign, sub `{title} · {artist}`; idle → "Feeling lucky?", "Scan the dial", "Tunes to a random station".
- [ ] **Step 4: Run** → PASS; check the on-air marking in all 8 themes at 360 px (`npm run screenshots` with a private config); if c64's accent is too faint on the card or the on-air row, strengthen the marker (inverted kicker or the left bar) with a `themes.test.ts` contrast assertion.
- [ ] **Step 5: Commit** `Radio: an on-air card that scans to a random station`.

### Task 4: Station hop in Now Playing

**Files:**
- Modify: `src/features/now-playing/PlayerUI.tsx` (`SignalSource`), `now-playing.css`
- Test: `tests/e2e/radio.spec.ts`

**Interfaces:**
- Consumes: `dialNeighbour`, `tuneStation`, `stationPlaying`.

- [ ] **Step 1: Write failing e2e tests:**
  - `while a station plays, ‹ › hop across the dial`: on YM's last station, `np-station-next` plays ZM's first; `np-station-prev` returns; on ZM's last, next plays YM's first.
  - `the hop buttons show only while a station itself plays (paused too)`: a station track from Liked has no `np-station-prev/next`; a paused station has them.
  - `offline, ‹ › change nothing and say No carrier`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `SignalSource`: when `stationPlaying(playContext, seed)` is the track's station, wrap the existing `SourceCard` with two 44 px `icon-btn`s (`back` and `chevron` icons; aria-labels "Previous station: <callsign>", "Next station: <callsign>") calling `tuneStation(dialNeighbour(s, ∓1))`. The card may wrap to two lines.
- [ ] **Step 4: Run** → PASS; `npm run check` passes.
- [ ] **Step 5: Commit** `Now Playing: ‹ › hop to the station before or after on the dial`.

### Task 5: Docs and screenshots

**Files:**
- Modify: `CHANGELOG.md` (`## [1.5.0]`), `docs/TESTING.md` (Signal Radio section), `README.md` (Radio bullet), `tests/screenshots/screens.spec.ts` (radio shots include the card; add a YM-filtered shot)

- [ ] **Step 1:** CHANGELOG lines (plain tone): the on-air card with Scan; the band filters; whole taglines; ‹ › in Now Playing.
- [ ] **Step 2:** TESTING steps for each, offline included; README Radio bullet.
- [ ] **Step 3:** Update the screenshot spec; run `npm run screenshots` (private config); look at radio shots in dark and c64.
- [ ] **Step 4:** `npm run check` and the full e2e on a private port pass (except the known local flakes).
- [ ] **Step 5: Commit** `Docs: the Radio page's card, filters and station hop`.
