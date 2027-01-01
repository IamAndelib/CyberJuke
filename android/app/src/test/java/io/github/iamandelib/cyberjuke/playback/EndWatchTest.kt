package io.github.iamandelib.cyberjuke.playback

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EndWatchTest {
    private val watch = EndWatch().apply { onEnded(now = 1_000L, count = 10) }

    @Test
    fun songsAddedSoonAfterTheEndPlayOn() = assertTrue(watch.goesOn(now = 60_000L, count = 12))

    @Test
    fun aShuffleAReorderOrRepeatAllStartsNothing() = assertFalse(watch.goesOn(now = 2_000L, count = 10))

    @Test
    fun aRemovalStartsNothingAndItsUndoPlaysOn() {
        assertFalse(watch.goesOn(now = 2_000L, count = 9))
        assertTrue(watch.goesOn(now = 3_000L, count = 10))
    }

    @Test
    fun songsAddedMuchLaterStartNothing() = assertFalse(watch.goesOn(now = 1_000L + EndWatch.CONTINUE_MS, count = 12))
}
