package io.github.iamandelib.cyberjuke.playback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RadioFeederTest {
    private val r = RadioFeeder.State("seed", null)

    @Test
    fun theNextPageOfTheSameRadio() {
        assertEquals(RadioFeeder.State("seed", "tok"), RadioFeeder.afterPage(r, next = "tok", newLast = "b", pageLast = "b"))
    }

    @Test
    fun atTheEndANewRadioFromItsLastSong() {
        assertEquals(RadioFeeder.State("b", null), RadioFeeder.afterPage(r, next = null, newLast = "b", pageLast = "c"))
    }

    @Test
    fun aLastPageOfDuplicatesStillGoesOnFromItsLastSong() {
        // Everything on it is in the player already: a new radio, not a silent stop.
        assertEquals(RadioFeeder.State("c", null), RadioFeeder.afterPage(r, next = null, newLast = null, pageLast = "c"))
    }

    @Test
    fun stopsOnlyWhenThereIsNothingToGoOnFrom() {
        assertNull(RadioFeeder.afterPage(r, next = null, newLast = null, pageLast = null))
        // Its last song is the seed itself: the same radio again would bring the same songs.
        assertNull(RadioFeeder.afterPage(r, next = null, newLast = null, pageLast = "seed"))
    }

    @Test
    fun aFailedPageIsAskedForThreeTimesMoreAndAllAgainOnceTheSignalIsBack() {
        val tries = RadioFeeder.Tries()
        assertFalse(tries.reset()) // nothing failed: the signal's return asks for nothing
        assertEquals(listOf(15_000L, 30_000L, 45_000L, null), List(4) { tries.next(now = 0L) })
        assertEquals(45_000L, tries.notBefore)
        // Given up, on the list's last song maybe, with no other song to ask again at: the music ended there.
        assertTrue(tries.reset())
        assertEquals(0L, tries.notBefore)
        assertEquals(15_000L, tries.next(now = 0L))
    }

    @Test
    fun aPageOfDuplicatesCountsAsATryToo() {
        val tries = RadioFeeder.Tries()
        assertEquals(listOf(0L, 0L, 0L, null), List(4) { tries.next(now = 0L, delayMs = 0L) })
    }
}
