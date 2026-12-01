# Signal Radio page: Scan, band filters, full taglines, station hop

Status: design, approved through Q&A with the maintainer on 2026-12-01 (mockups in the maintainer's `~/Pictures/CyberJuke-mockups/radio/`, files `01`/`02` for the top card, `08`/`09`/`09b` for the filters).

## Intent and the why

The maintainer, looking at the Radio tab on the phone: the top bar's right side "looks empty", and each station's tagline "is cut off". They asked for ideas to make the page more useful, in the spirit of Home's "Shuffle the Jukebox". The goal is a Radio page that answers "what's on, and what else is there?" at a glance, with one obvious tap for "just play me something", and nothing hidden.

## Goals

1. **On air + Scan card** at the top of the page (option A in the mockups):
   - While a station plays:
     ```
     ON AIR · 273.0
     COLD WAVE                         (⟳)
     Bizarre Love Triangle · New Order
     ```
   - With nothing from Signal Radio playing:
     ```
     FEELING LUCKY?
     Scan the dial                     (⟳)
     Tunes to a random station
     ```
   - It reuses Home's hero card look (`button.hero.dos-frame`, `Home.tsx`). The round button scans; the rest of the card, while a station is on air, opens Now Playing (as the on-air row does today).
2. **Scan** tunes to a random station and starts a fresh round, exactly as tapping that station's row does (`tuneIn`). It picks from **the band you're viewing** (All: any of the 16; YM or ZM: that band), and never the station already on air. Offline it is refused the same way a station row is ("No carrier"), with the same toast.
3. **Band filters "All | YM | ZM"** in the top bar's right slot, the same rail and look as Genres' and Artists' "Popular | A–Z" (`GridSortRail`, `src/ui/components/GridSort.tsx`).
   - All: "// YM BAND · 8 stations" then "// ZM BAND · 8 stations", as today.
   - YM or ZM: only that band, its heading kept.
   - The choice is remembered like the Genres/Artists sort (the same prefs mechanism), and it's a `radiogroup` for screen readers.
4. **Full taglines:** in each station row the tagline wraps to as many as two lines instead of ending in "…". The callsign and frequency keep their current look.
5. **Station hop in Now Playing:** while a Signal Radio station plays, Now Playing's source card ("On Signal Radio · COLD WAVE") gets **‹** and **›** buttons on either side (44 px targets, the app's icons).
   - They tune to the previous or next station **across the whole dial, YM and ZM together**, by frequency: › on YM's last station goes to ZM's first, and › on ZM's last wraps round to YM's first (‹ the reverse). The maintainer first said "within its band", then corrected it to across both bands.
   - They start the station as tuning in does. A tap on the card itself still opens the station on the Radio tab (as since #183).
   - **When they show (maintainer):** only while a Signal Radio station itself is playing (paused included), i.e. `stationPlaying()` in `player/radio.ts` (the play context is the station and the seed belongs to it). A station track played from Liked, a playlist or Recently played shows the card without ‹ ›, so one stray tap can't replace that list. The Radio page's `onAir` uses the same helper, so both screens agree.
   - **Going to a station the filter hides (maintainer):** when the card's tap (`openStation`) targets a station whose band the filter hides, the filter switches to that station's band and stays there (as if tapped), then the page scrolls to its row.
   - Offline: refused as above.
   - The card may wrap to two lines at 360 px with the buttons beside it; that's accepted.

## Non-goals

- No favourite stations (the maintainer ruled them out).
- No grid view and no grid/list button (the filters take that slot).
- No change to how a station plays (rounds, feeding, `Stations.kt`), its sheet (ⓘ), or the station data.

## Anti-goals

- Motion: no animation on the card, Scan or the hop buttons (the maintainer rejects screen transitions); taglines don't scroll as tickers.
- Nothing hidden: Scan's range follows what's on screen; no gesture-only controls (hop is buttons, not a swipe).

## Constraints

- The app's layer rules (a feature never imports another feature): Now Playing's hop goes through `src/player/radio.ts` helpers and `ui/playAll`, not through `features/radio`.
- "tracks" in UI text; "//" headings; the wording guide.
- The c64 theme's on-air highlight is faint (its accent is close to its text colour); the on-air card and row must stay clearly marked in all 8 themes, so check contrast there and use a stronger marker if needed.
- The search button floats over the list's bottom right (existing); leave room so the last row's ⓘ isn't covered when scrolled to the end.

## Approaches considered

- **A (picked): one combined card** holding the on-air state and Scan. Keeps the first station near the top on a 360 px phone.
- B: a separate on-air strip plus a Scan card. Clearer roles, but the first station started about 40% down the screen.
- Grid/list toggle with a presets grid: mocked, then dropped by the maintainer in favour of the band filters.
- Favourite stations as a pinned band: dropped by the maintainer.

## Decided calls (Claude's, recorded)

- Scan never repeats the station already on air.
- The card's text area does exactly what the on-air row does today: playing → opens Now Playing; paused → plays. With nothing on air, the whole card scans (like Home's hero).
- Taglines cap at two lines; a longer one (none today) ends in "…" on the second line.

## Left to the builder

- The scan icon (reuse an existing one such as the shuffle or a refresh-like glyph, in the app's icon set).
- Where exactly the filter preference lives (`stores/prefs` next to `GridSort`).
- Test design: unit tests for Scan's pick (band, not the current one) and the hop's whole-dial wrap (YM's last → ZM's first, ZM's last → YM's first); e2e for the card states, the filters, and the hop buttons.
