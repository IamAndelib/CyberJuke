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
    fun aPlayingSongIsShownLiveWithPause() {
        assertEquals(
            WidgetState.Song("Title", "Artist", playing = true, live = true),
            WidgetState.of(hasItem = true, title = "Title", artist = "Artist", playWhenReady = true),
        )
    }

    @Test
    fun aPausedSongShowsPlay() {
        assertEquals(
            WidgetState.Song("Title", "Artist", playing = false, live = true),
            WidgetState.of(hasItem = true, title = "Title", artist = "Artist", playWhenReady = false),
        )
    }

    @Test
    fun anEmptyQueueShowsNothingPlaying() {
        assertEquals(WidgetState.NothingPlaying, WidgetState.of(hasItem = false, title = "Title", artist = "Artist", playWhenReady = true))
    }

    @Test
    fun aTitleNotLoadedYetIsBlankNotNull() {
        assertEquals(
            WidgetState.Song("", "", playing = true, live = true),
            WidgetState.of(hasItem = true, title = null, artist = null, playWhenReady = true),
        )
    }

    @Test
    fun noSavedSessionShowsNothingPlaying() {
        assertEquals(WidgetState.NothingPlaying, WidgetState.saved(null))
    }

    @Test
    fun theSavedSessionsCurrentSongIsShownPausedAndNotLive() {
        assertEquals(
            WidgetState.Song("Title 1", "Artist 1", playing = false, live = false),
            WidgetState.saved(session(3, index = 1)),
        )
    }

    @Test
    fun whenTheServiceGoesTheSongStaysPausedAndNotLive() {
        assertEquals(
            WidgetState.Song("Title", "Artist", playing = false, live = false),
            WidgetState.Song("Title", "Artist", playing = true, live = true).stopped(),
        )
        assertEquals(WidgetState.NothingPlaying, WidgetState.NothingPlaying.stopped())
    }
}
