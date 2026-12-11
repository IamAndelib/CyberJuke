package io.github.iamandelib.cyberjuke.widget

import io.github.iamandelib.cyberjuke.playback.LastSession
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Test

/** What the home-screen widget shows: from the running player, or the saved session once it's gone. */
class WidgetStateTest {

    private fun entry(i: Int) = LastSession.Entry(
        id = "t$i", ytId = "video${i.toString().padStart(6, '0')}", title = "Title $i", artist = "Artist $i",
        artworkUrl = null, by = null, postUrl = null,
    )

    private fun session(n: Int, index: Int) = LastSession.of(
        (0 until n).map(::entry), index, 61_000L, 200_000L,
        shuffle = false, original = null, repeat = 0, context = null, seedId = null,
    )

    @Test
    fun aPlayingSongIsShownLiveWithPauseAndWhereItIs() {
        assertEquals(
            WidgetState.Song("t1", "Title", "Artist", playing = true, live = true, positionMs = 42_000, durationMs = 200_000),
            WidgetState.of("t1", "Title", "Artist", playing = true, positionMs = 42_000, durationMs = 200_000),
        )
    }

    @Test
    fun aPausedSongShowsPlay() {
        assertEquals(
            WidgetState.Song("t1", "Title", "Artist", playing = false, live = true),
            WidgetState.of("t1", "Title", "Artist", playing = false),
        )
    }

    @Test
    fun anEmptyQueueShowsNothingPlaying() {
        assertEquals(WidgetState.NothingPlaying, WidgetState.of(null, "Title", "Artist", playing = true))
    }

    @Test
    fun aTitleNotLoadedYetIsBlankNotNull() {
        assertEquals(
            WidgetState.Song("t1", "", "", playing = true, live = true),
            WidgetState.of("t1", null, null, playing = true),
        )
    }

    @Test
    fun anUnknownLengthIsZeroNotNegative() {
        // C.TIME_UNSET is a large negative number.
        assertEquals(
            WidgetState.Song("t1", "Title", "Artist", playing = true, live = true, positionMs = 0, durationMs = 0),
            WidgetState.of("t1", "Title", "Artist", playing = true, positionMs = -1, durationMs = Long.MIN_VALUE + 1),
        )
    }

    @Test
    fun noSavedSessionShowsNothingPlaying() {
        assertEquals(WidgetState.NothingPlaying, WidgetState.saved(null))
    }

    @Test
    fun theSavedSessionsCurrentSongIsShownPausedNotLiveWhereItStopped() {
        assertEquals(
            WidgetState.Song("t1", "Title 1", "Artist 1", playing = false, live = false, positionMs = 61_000, durationMs = 200_000),
            WidgetState.saved(session(3, index = 1)),
        )
    }

    @Test
    fun whenTheServiceGoesTheSongStaysPausedAndNotLive() {
        assertEquals(
            WidgetState.Song("t1", "Title", "Artist", playing = false, live = false, positionMs = 5_000),
            WidgetState.Song("t1", "Title", "Artist", playing = true, live = true, positionMs = 5_000).stopped(),
        )
        assertEquals(WidgetState.NothingPlaying, WidgetState.NothingPlaying.stopped())
    }

    // A theme change redraws the widgets: with none placed, the saved session isn't even read.
    @Test
    fun theSleepTimerShowsWithThePlayingSong() {
        val sleep = WidgetSleep(1_900_000, null)
        assertEquals(
            WidgetState.Song("t1", "Title", "Artist", playing = true, live = true, sleep = sleep),
            WidgetState.of("t1", "Title", "Artist", playing = true, sleep = sleep),
        )
    }

    @Test
    fun whenTheServiceGoesItsSleepTimerGoesToo() {
        val song = WidgetState.Song("t1", "Title", "Artist", playing = true, live = true, sleep = WidgetSleep(1_900_000, null))
        assertEquals(null, (song.stopped() as WidgetState.Song).sleep)
    }

    @Test
    fun noWidgetReadsNoSession() {
        redraw(intArrayOf(), { throw AssertionError("session read") }) { _, _ -> fail("drawn") }
    }

    @Test
    fun eachWidgetIsDrawnOnce() {
        var reads = 0
        val shown = WidgetState.saved(session(3, 1))
        val drawn = mutableListOf<Pair<Int, WidgetState>>()
        redraw(intArrayOf(3, 7), { reads++; shown }) { id, s -> drawn += id to s }
        assertEquals(1, reads)
        assertEquals(listOf(3 to shown, 7 to shown), drawn)
    }

    @Test
    fun noSessionStillRedraws() {
        val drawn = mutableListOf<Pair<Int, WidgetState>>()
        redraw(intArrayOf(3), { WidgetState.saved(null) }) { id, s -> drawn += id to s }
        assertEquals(listOf(3 to WidgetState.saved(null)), drawn)
    }
}
