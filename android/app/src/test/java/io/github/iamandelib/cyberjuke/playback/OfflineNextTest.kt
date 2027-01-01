package io.github.iamandelib.cyberjuke.playback

import androidx.media3.common.C
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OfflineNextTest {
    /** List order over [n] items, ending after the last (repeat off). */
    private fun inOrder(n: Int): (Int) -> Int = { i -> if (i + 1 < n) i + 1 else -1 }

    /** List order over [n] items, wrapping round (repeat all). */
    private fun wrapping(n: Int): (Int) -> Int = { i -> (i + 1) % n }

    @Test
    fun onlyASongsEndOfflineOntoASongThatCantPlaySeeksOn() {
        val next = { 4 }
        assertEquals(4, OfflineNext.skipOnArrival(auto = true, online = false, playable = false, next))
        assertNull(OfflineNext.skipOnArrival(auto = false, online = false, playable = false, next))
        assertNull(OfflineNext.skipOnArrival(auto = true, online = true, playable = false, next))
        assertNull(OfflineNext.skipOnArrival(auto = true, online = false, playable = true, next))
        assertNull(OfflineNext.skipOnArrival(auto = true, online = false, playable = false) { null })
    }

    @Test
    fun aNextSongLoadedToItsEndPlaysSignalOrNot() {
        // 40 s left of this one and the whole next one of 200 s.
        assertTrue(OfflineNext.nextLoaded(loadedMs = 240_000L, leftMs = 40_000L, nextMs = 200_000L))
        assertTrue(OfflineNext.nextLoaded(loadedMs = 239_950L, leftMs = 40_000L, nextMs = 200_000L)) // rounded
        assertFalse(OfflineNext.nextLoaded(loadedMs = 200_000L, leftMs = 40_000L, nextMs = 200_000L))
        // Not known yet: not loaded.
        assertFalse(OfflineNext.nextLoaded(loadedMs = 40_000L, leftMs = 40_000L, nextMs = -1L))
    }

    @Test
    fun nextOfflineNeverLeavesAPlayingSongForOneThatCantLoad() {
        assertNull(OfflineNext.next(online = true, loaded = false) { 4 }) // the player's own
        assertNull(OfflineNext.next(online = false, loaded = true) { 4 })
        assertEquals(4, OfflineNext.next(online = false, loaded = false) { 4 })
        assertEquals(C.INDEX_UNSET, OfflineNext.next(online = false, loaded = false) { null })
    }

    @Test
    fun onlyASongThePlayerLeftIsBehind() {
        assertTrue(OfflineNext.behind(failed = 1, now = 2, next = 3))
        assertTrue(OfflineNext.behind(failed = 9, now = 0, next = 1)) // round the list
        assertFalse(OfflineNext.behind(failed = 2, now = 2, next = 3))
        // Read ahead while this one still plays.
        assertFalse(OfflineNext.behind(failed = 3, now = 2, next = 3))
    }

    @Test
    fun aSongFailingAfterThePlayerMovedOnDoesNotStopTheOneThatPlays() {
        fun plays(online: Boolean, blocked: Boolean, saved: Boolean, playsOn: Boolean) = OfflineNext.playsNow(online, blocked, saved, playsOn)
        // Offline: on with a saved song, not with one that isn't (nor an MP3, which plays through a back-off but needs the network).
        assertTrue(plays(online = false, blocked = false, saved = true, playsOn = true))
        assertFalse(plays(online = false, blocked = false, saved = false, playsOn = true))
        // A back-off: on with one that plays through it only.
        assertTrue(plays(online = true, blocked = true, saved = true, playsOn = true))
        assertFalse(plays(online = true, blocked = true, saved = false, playsOn = false))
        assertTrue(plays(online = true, blocked = false, saved = false, playsOn = false))
    }

    @Test
    fun skipsTheSongsNotSaved() {
        assertEquals(3, OfflineNext.target(0, 5, inOrder(5)) { it == 3 })
    }

    @Test
    fun theNextSongWhenItIsSaved() {
        assertEquals(1, OfflineNext.target(0, 5, inOrder(5)) { it == 1 || it == 3 })
    }

    @Test
    fun wrapsRoundWhenTheOrderDoes() {
        assertEquals(1, OfflineNext.target(3, 4, wrapping(4)) { it == 1 })
    }

    @Test
    fun noneAfterTheEnd() {
        assertNull(OfflineNext.target(2, 5, inOrder(5)) { it == 1 })
    }

    @Test
    fun allUnsavedGivesNoneWithoutLooping() {
        assertNull(OfflineNext.target(0, 4, wrapping(4)) { false })
    }

    @Test
    fun theCurrentSongIsNeverItsOwnNext() {
        // Repeat all round to where it started: only the current one is saved.
        assertNull(OfflineNext.target(2, 4, wrapping(4)) { it == 2 })
    }

    @Test
    fun followsTheShuffleOrder() {
        val order = mapOf(0 to 3, 3 to 1, 1 to 2, 2 to -1)
        assertEquals(2, OfflineNext.target(0, 4, { order.getValue(it) }) { it == 2 || it == 4 })
    }
}
