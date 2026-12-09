package io.github.iamandelib.cyberjuke.widget

import io.github.iamandelib.cyberjuke.playback.LastSession
import org.junit.Assert.assertEquals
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
            WidgetState.of("t1", "Title", "Artist", playWhenReady = true, positionMs = 42_000, durationMs = 200_000),
        )
    }

    @Test
    fun aPausedSongShowsPlay() {
        assertEquals(
            WidgetState.Song("t1", "Title", "Artist", playing = false, live = true),
            WidgetState.of("t1", "Title", "Artist", playWhenReady = false),
        )
    }

    @Test
    fun anEmptyQueueShowsNothingPlaying() {
        assertEquals(WidgetState.NothingPlaying, WidgetState.of(null, "Title", "Artist", playWhenReady = true))
    }

    @Test
    fun aTitleNotLoadedYetIsBlankNotNull() {
        assertEquals(
            WidgetState.Song("t1", "", "", playing = true, live = true),
            WidgetState.of("t1", null, null, playWhenReady = true),
        )
    }

    @Test
    fun anUnknownLengthIsZeroNotNegative() {
        // C.TIME_UNSET is a large negative number.
        assertEquals(
            WidgetState.Song("t1", "Title", "Artist", playing = true, live = true, positionMs = 0, durationMs = 0),
            WidgetState.of("t1", "Title", "Artist", playWhenReady = true, positionMs = -1, durationMs = Long.MIN_VALUE + 1),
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
}
