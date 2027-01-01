package io.github.iamandelib.cyberjuke.net

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class NetBlockTest {
    private val min = 60_000L

    @After
    fun reset() = NetBlock.resetForTest()

    @Test
    fun theWaitsAreShortAndEndWhileTheMusicStillResumesByItself() {
        val s = BlockState()
        var now = 1_000_000L
        val steps = ArrayList<Long>()
        repeat(6) {
            val until = s.trip(BlockReason.BOT_CHECK, now)!!
            steps.add((until - now) / 1000)
            now = until // the back-off ran out; the next attempt fails again
        }
        assertEquals(listOf(30L, 60L, 180L, 480L, 480L, 480L), steps)
        // The message promises it: even the longest wait ends well before the resume is given up on.
        assertTrue(steps.max() * 1000 + 30_000L < NetBlock.RESUME_WINDOW_MS)
    }

    @Test
    fun theLadderRelaxesOneStepPerHalfHourWithoutABlock() {
        val s = BlockState()
        var now = 0L
        repeat(3) { now = s.trip(BlockReason.BOT_CHECK, now)!! } // half a minute, 1, 3: next would be 8
        // 30 minutes clean: one step down (3 again); 60 minutes: two steps (1).
        assertEquals(3 * min, s.trip(BlockReason.BOT_CHECK, now + 30 * min)!! - (now + 30 * min))
        val s2 = BlockState()
        now = 0L
        repeat(3) { now = s2.trip(BlockReason.BOT_CHECK, now)!! }
        assertEquals(1 * min, s2.trip(BlockReason.BOT_CHECK, now + 60 * min)!! - (now + 60 * min))
        // At the top (8 minutes), half an hour clean relaxes one step too: 3, not 8 again.
        val top = BlockState()
        now = 0L
        repeat(5) { now = top.trip(BlockReason.BOT_CHECK, now)!! }
        assertEquals(3 * min, top.trip(BlockReason.BOT_CHECK, now + 30 * min)!! - (now + 30 * min))
        // Hours later: back to the bottom.
        val s3 = BlockState()
        now = 0L
        repeat(4) { now = s3.trip(BlockReason.BOT_CHECK, now)!! }
        assertEquals(min / 2, s3.trip(BlockReason.BOT_CHECK, now + 5 * 60 * min)!! - (now + 5 * 60 * min))
    }

    @Test
    fun tripWhileBlockedDoesNotEscalate() {
        val s = BlockState()
        val until = s.trip(BlockReason.RATE_LIMIT, 0L)!!
        assertNull(s.trip(BlockReason.BOT_CHECK, until - 1))
        assertEquals(until, s.snapshot().until)
        assertEquals(BlockReason.RATE_LIMIT, s.snapshot().reason)
        assertEquals(1, s.snapshot().level)
    }

    @Test
    fun successEndsTheQuietButKeepsTheLadder() {
        val s = BlockState()
        val until = s.trip(BlockReason.BOT_CHECK, 0L)!!
        assertTrue(s.isBlocked(until - 1))
        assertFalse(s.isBlocked(until))
        // Ran out, nothing succeeded yet: still quiet (no prefetching).
        assertTrue(s.isQuiet(until))
        assertFalse(s.success(until - 1)) // during the back-off: proves nothing
        assertTrue(s.success(until))
        assertFalse(s.isQuiet(until))
        assertFalse(s.success(until)) // nothing to announce twice
        // Let through once and refused again right after: the next step, not half a minute again.
        assertEquals(1 * min, s.trip(BlockReason.BOT_CHECK, until + min)!! - (until + min))
    }

    @Test
    fun resetLiftsABackOffAtOnce() {
        val s = BlockState()
        val until = s.trip(BlockReason.BOT_CHECK, 0L)!!
        assertTrue(s.reset(10L, keepLevel = true))
        assertFalse(s.isBlocked(10L))
        assertFalse(s.reset(11L, keepLevel = true)) // nothing running: nothing to announce
        // "Try now" keeps the ladder: refused again, the next step.
        assertEquals(1 * min, s.trip(BlockReason.BOT_CHECK, 20L)!! - 20L)
        // A new network starts over.
        assertTrue(s.reset(30L, keepLevel = false))
        assertEquals(min / 2, s.trip(BlockReason.BOT_CHECK, 40L)!! - 40L)
        assertTrue(until > 0)
    }

    @Test
    fun aRequestThatSucceedsDuringABackOffDoesNotEndIt() {
        var now = 0L
        NetBlock.clock = { now }
        NetBlock.trip(BlockReason.BOT_CHECK)
        // An extraction that started before the trip finishes fine: still blocked and quiet.
        NetBlock.requestSucceeded()
        assertTrue(NetBlock.isBlocked())
        now = 2 * min
        assertTrue(NetBlock.isQuiet())
        NetBlock.requestSucceeded()
        assertFalse(NetBlock.isQuiet())
    }

    @Test
    fun aMusicBlockLeavesPlaybackAlone() {
        var now = 0L
        NetBlock.clock = { now }
        val events = recordEvents()
        NetBlock.trip(BlockReason.BOT_CHECK, Surface.MUSIC)
        assertTrue(NetBlock.isBlocked(Surface.MUSIC))
        assertFalse(NetBlock.isBlocked(Surface.PLAYBACK))
        NetBlock.check(Surface.PLAYBACK) // no throw: streams still resolve
        try {
            NetBlock.check(Surface.MUSIC)
            fail("expected BlockedException")
        } catch (e: BlockedException) {
            assertEquals(Surface.MUSIC, e.surface)
        }
        assertEquals(emptyList<String>(), events) // no banner for a music-only block
        assertEquals(Surface.MUSIC, NetBlock.lastLimit?.surface)
        // A playback block holds the music features too (the same IP).
        NetBlock.trip(BlockReason.RATE_LIMIT, Surface.PLAYBACK)
        assertEquals(BlockReason.RATE_LIMIT, NetBlock.active(Surface.MUSIC).second)
        now = 10 * min
        assertFalse(NetBlock.isBlocked(Surface.MUSIC))
    }

    @Test
    fun aLimitOnBackgroundWorkHoldsOnlyThatWithoutAWord() {
        var now = 0L
        NetBlock.clock = { now }
        val events = recordEvents()
        NetBlock.trip(BlockReason.BOT_CHECK, Surface.BACKGROUND)
        assertTrue(NetBlock.isBlocked(Surface.BACKGROUND))
        assertTrue(NetBlock.isQuiet(Surface.BACKGROUND))
        assertFalse(NetBlock.isBlocked())
        assertFalse(NetBlock.isQuiet())
        assertFalse(NetBlock.isBlocked(Surface.MUSIC))
        NetBlock.check(Surface.PLAYBACK) // no throw: the music plays on
        // Run out: it may try again, with nothing else there to prove YouTube answers.
        now = min
        assertFalse(NetBlock.isQuiet(Surface.BACKGROUND))
        // Nobody waits for it, so its waits are the long ones: 1, 3, 10, 30 minutes.
        val waits = (1..4).map {
            NetBlock.trip(BlockReason.BOT_CHECK, Surface.BACKGROUND)
            val until = NetBlock.active(Surface.BACKGROUND).first
            ((until - now) / min).also { now = until }
        }
        assertEquals(listOf(3L, 10L, 30L, 30L), waits)
        assertEquals(emptyList<String>(), events)
        // A playback block stops it too, and it stays quiet until YouTube has answered.
        NetBlock.trip(BlockReason.BOT_CHECK)
        assertTrue(NetBlock.isBlocked(Surface.BACKGROUND))
        now = NetBlock.active().first
        assertTrue(NetBlock.isQuiet(Surface.BACKGROUND))
        NetBlock.requestSucceeded()
        assertFalse(NetBlock.isQuiet(Surface.BACKGROUND))
    }

    @Test
    fun resetLiftsBothSurfacesAndAnnouncesTheEnd() {
        NetBlock.clock = { 0L }
        val events = recordEvents()
        NetBlock.trip(BlockReason.BOT_CHECK)
        NetBlock.trip(BlockReason.BOT_CHECK, Surface.MUSIC)
        NetBlock.reset(keepLevel = false)
        assertFalse(NetBlock.isBlocked(Surface.MUSIC))
        assertEquals(listOf("blocked ${min / 2} BOT_CHECK", "unblocked"), events)
    }

    @Test
    fun resumeIsWantedOnlyWithinItsWindow() {
        var now = 0L
        NetBlock.clock = { now }
        assertFalse(NetBlock.takeResume())
        NetBlock.wantResume()
        assertTrue(NetBlock.resumePending())
        assertTrue(NetBlock.takeResume())
        assertFalse(NetBlock.takeResume()) // once
        NetBlock.wantResume()
        NetBlock.cancelResume()
        assertFalse(NetBlock.takeResume())
        NetBlock.wantResume()
        now = NetBlock.RESUME_WINDOW_MS + 1
        assertFalse(NetBlock.takeResume()) // too late: no surprise music
    }

    @Test
    fun waitingForNetworkIsAnOutagesPendingResumeOnly() {
        var now = 0L
        NetBlock.clock = { now }
        val heard = mutableListOf<Boolean>()
        NetBlock.add(object : NetBlock.Listener {
            override fun onBlocked(until: Long, reason: BlockReason) {}
            override fun onUnblocked() {}
            override fun onWaitingChanged(waiting: Boolean) { heard += waiting }
        })
        assertFalse(NetBlock.waitingForNetwork())
        // A back-off's resume is no wait for the network.
        NetBlock.wantResume()
        assertFalse(NetBlock.waitingForNetwork())
        // An outage's is; a second pause changes nothing to hear.
        NetBlock.wantResume(outage = true)
        assertTrue(NetBlock.waitingForNetwork())
        NetBlock.wantResume(outage = true)
        // Resuming takes it.
        assertTrue(NetBlock.takeResume())
        assertFalse(NetBlock.waitingForNetwork())
        // The user's pause cancels it.
        NetBlock.wantResume(outage = true)
        NetBlock.cancelResume()
        assertFalse(NetBlock.waitingForNetwork())
        // A back-off after the outage turns it into the back-off's resume.
        NetBlock.wantResume(outage = true)
        NetBlock.wantResume()
        assertFalse(NetBlock.waitingForNetwork())
        // Past the window it is over.
        NetBlock.wantResume(outage = true)
        now = NetBlock.RESUME_WINDOW_MS + 1
        assertFalse(NetBlock.waitingForNetwork())
        assertEquals(listOf(true, false, true, false, true, false, true), heard)
    }

    @Test
    fun theResumeIsOneStateWithOneDeadline() {
        var now = 0L
        NetBlock.clock = { now }
        val heard = mutableListOf<String>()
        NetBlock.add(object : NetBlock.Listener {
            override fun onBlocked(until: Long, reason: BlockReason) {}
            override fun onUnblocked() {}
            override fun onResumeCancelled() { heard += "cancelled" }
            override fun onWaitingChanged(waiting: Boolean) { heard += "waiting $waiting" }
        })
        // An outage's resume, then a back-off's: the later one is the state, deadline and kind together.
        NetBlock.wantResume(outage = true)
        now = 1_000L
        NetBlock.wantResume()
        assertTrue(NetBlock.resumePending())
        assertFalse(NetBlock.waitingForNetwork())
        now = 1_000L + NetBlock.RESUME_WINDOW_MS
        assertTrue(NetBlock.resumePending()) // the window restarted with the second want
        now += 1
        assertFalse(NetBlock.resumePending())
        // Run out: taking it says no and clears it; a cancel after that has nothing to announce.
        assertFalse(NetBlock.takeResume())
        NetBlock.cancelResume()
        // An outage's resume that ran out is still cancelled aloud (the state was set), but was no wait any more.
        NetBlock.wantResume(outage = true)
        now += NetBlock.RESUME_WINDOW_MS + 1
        assertFalse(NetBlock.waitingForNetwork())
        NetBlock.cancelResume()
        assertFalse(NetBlock.resumePending())
        assertEquals(listOf("waiting true", "waiting false", "waiting true", "cancelled"), heard)
    }

    @Test
    fun listenersHearAResumeWantedAndCancelled() {
        val events = mutableListOf<String>()
        NetBlock.add(object : NetBlock.Listener {
            override fun onBlocked(until: Long, reason: BlockReason) {}
            override fun onUnblocked() {}
            override fun onResumeWanted() { events += "wanted" }
            override fun onResumeCancelled() { events += "cancelled" }
        })
        NetBlock.cancelResume() // nothing pending: nothing to hear
        NetBlock.wantResume()
        NetBlock.cancelResume()
        assertEquals(listOf("wanted", "cancelled"), events)
    }

    @Test
    fun activeReportsUntilAndReasonOnlyWhileBlocked() {
        val s = BlockState()
        assertEquals(0L to null, s.active(5L))
        val until = s.trip(BlockReason.STREAM_FORBIDDEN, 5L)!!
        assertEquals(until to BlockReason.STREAM_FORBIDDEN, s.active(6L))
        assertEquals(0L to null, s.active(until))
    }

    @Test
    fun listenersHearStartsAndTheEnd() {
        var now = 0L
        NetBlock.clock = { now }
        val events = recordEvents()
        NetBlock.trip(BlockReason.BOT_CHECK)
        NetBlock.trip(BlockReason.BOT_CHECK) // already blocked: silent
        try {
            NetBlock.check()
            fail("expected BlockedException")
        } catch (e: BlockedException) {
            assertEquals(BlockReason.BOT_CHECK, e.reason)
        }
        now = min
        NetBlock.check() // ran out: extraction may try once
        NetBlock.requestSucceeded()
        NetBlock.requestSucceeded()
        assertEquals(listOf("blocked ${min / 2} BOT_CHECK", "unblocked"), events)
    }

    private fun recordEvents(): MutableList<String> {
        val events = ArrayList<String>()
        NetBlock.add(object : NetBlock.Listener {
            override fun onBlocked(until: Long, reason: BlockReason) {
                events.add("blocked $until $reason")
            }

            override fun onUnblocked() {
                events.add("unblocked")
            }
        })
        return events
    }

    @Test
    fun aBackOffFromBeforeTheClockWasPutBackIsOver() {
        val s = BlockState()
        val day = 24 * 60 * min
        s.trip(BlockReason.BOT_CHECK, 2 * day)
        // The phone's clock was a day ahead, and is corrected.
        assertFalse(s.isBlocked(day))
        assertEquals(0L to null, s.active(day))
        // Still as careful as after any back-off, and the next one starts at once, a step up.
        assertTrue(s.isQuiet(day))
        assertEquals(day + min, s.trip(BlockReason.BOT_CHECK, day)!!)
        assertTrue(s.isBlocked(day + min / 2))
    }
}
