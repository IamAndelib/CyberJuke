package io.github.iamandelib.cyberjuke.playback

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SleepTimerTest {
    private val min = 60_000L

    /** A clock that moves when told, the steps it posted running as they come due. */
    private class FakeHost : SleepTimer.Host {
        var clock = 0L
        var trackLeft: Long? = 3 * 60_000L
        var level = 1f
        var pauses = 0
        var stopsAtEnd = false
        var changes = 0
        val posted = ArrayList<Pair<Long, Runnable>>()

        override fun now() = clock

        override fun trackLeftMs() = trackLeft

        override fun setVolume(v: Float) {
            level = v
        }

        override fun pause() {
            pauses++
        }

        override fun setPauseAtEnd(on: Boolean) {
            stopsAtEnd = on
        }

        override fun post(delayMs: Long, r: Runnable) {
            posted.add(clock + delayMs to r)
        }

        override fun remove(r: Runnable) {
            posted.removeAll { it.second === r }
        }

        override fun changed() {
            changes++
        }

        /** Moves the clock by [ms] (the track playing on), running each step as it comes due. */
        fun pass(ms: Long) {
            val end = clock + ms
            while (true) {
                val next = posted.minByOrNull { it.first }?.takeIf { it.first <= end } ?: break
                posted.remove(next)
                trackLeft = trackLeft?.let { (it - (next.first - clock)).coerceAtLeast(0L) }
                clock = next.first
                next.second.run()
            }
            trackLeft = trackLeft?.let { (it - (end - clock)).coerceAtLeast(0L) }
            clock = end
        }
    }

    private val host = FakeHost()
    private val timer = SleepTimer(host)

    /** [SleepInfo] is the process's: no test leaves a timer on for the next. */
    @After
    fun off() = timer.cancel()

    @Test
    fun theChoicesAreOffAndTheWheelsLengths() {
        // The wheel (maintainer, 2026-12-10): 5, 10, 15, then quarter hours to an hour, then 1 h 30 and 2 h.
        for (m in listOf(0, 5, 10, 15, 30, 45, 60, 90, 120)) assertEquals(m, SleepTimer.valid(m))
        for (m in listOf(-1, 1, 14, 20, 75, 180, Int.MAX_VALUE)) assertNull(SleepTimer.valid(m))
        assertNull(SleepTimer.valid(null))
    }

    @Test
    fun minutesPauseAtTheDeadlineThenTheVolumeIsBackAtFull() {
        timer.set(15)
        assertEquals(1, host.changes)
        assertEquals(15 * min, SleepInfo.leftMs(host.clock))
        host.pass(15 * min - 1)
        assertEquals(0, host.pauses)
        host.pass(1)
        assertEquals(1, host.pauses)
        assertEquals(1f, host.level)
        assertFalse(timer.on)
        assertNull(SleepInfo.leftMs(host.clock))
        assertEquals(2, host.changes)
        assertTrue("nothing left to run", host.posted.isEmpty())
    }

    @Test
    fun theLastTenSecondsFadeDown() {
        timer.set(15)
        host.pass(15 * min - 11_000)
        assertEquals(1f, host.level)
        host.pass(6_000)
        assertEquals(0.5f, host.level, 0.01f)
        host.pass(4_000)
        assertEquals(0.1f, host.level, 0.01f)
    }

    @Test
    fun itWaitsWithoutTickingUntilTheFade() {
        timer.set(60)
        host.pass(30 * min)
        // A step at most a minute apart: no wake-up every fraction of a second for an hour.
        assertEquals(1, host.posted.size)
    }

    @Test
    fun turnedOffMidFadeTheVolumeIsBackAndNothingRuns() {
        timer.set(15)
        host.pass(15 * min - 5_000)
        timer.cancel()
        assertEquals(1f, host.level)
        assertTrue(host.posted.isEmpty())
        host.pass(10 * min)
        assertEquals(0, host.pauses)
        assertEquals(2, host.changes)
    }

    @Test
    fun endOfTrackPausesThereFadingItsLastSeconds() {
        host.trackLeft = 2 * min
        timer.setEndOfTrack()
        assertTrue(host.stopsAtEnd)
        assertTrue(SleepInfo.endOfTrack)
        host.pass(2 * min - 5_000)
        assertEquals(0.5f, host.level, 0.01f)
        // ExoPlayer pauses at the track's end (pauseAtEndOfMediaItems), and says so.
        timer.onPausedAtEnd()
        assertFalse(host.stopsAtEnd)
        assertEquals(1f, host.level)
        assertFalse(timer.on)
        assertFalse(SleepInfo.endOfTrack)
        assertTrue(host.posted.isEmpty())
    }

    @Test
    fun endOfTrackFollowsASeek() {
        host.trackLeft = 3 * min
        timer.setEndOfTrack()
        host.pass(min)
        // Sought to 4 s from the end: the fade is under way at once.
        host.trackLeft = 4_000
        timer.onJump()
        assertEquals(0.4f, host.level, 0.01f)
    }

    @Test
    fun setAgainReplacesTheOne() {
        timer.setEndOfTrack()
        timer.set(30)
        assertFalse(host.stopsAtEnd)
        assertFalse(SleepInfo.endOfTrack)
        assertEquals(30 * min, SleepInfo.leftMs(host.clock))
        timer.setEndOfTrack()
        assertTrue(host.stopsAtEnd)
        assertNull(SleepInfo.endsAt)
    }

    @Test
    fun aNewMainPlayerGetsTheTimersPauseAtEndAndVolume() {
        timer.setEndOfTrack()
        host.stopsAtEnd = false
        host.level = 1f
        host.trackLeft = 5_000
        timer.reapply()
        assertTrue(host.stopsAtEnd)
        assertEquals(0.5f, host.level, 0.01f)
    }

    @Test
    fun itStopsWithinACrossfadeOnlyNearItsEnd() {
        assertFalse(timer.stopsWithin(20_000))
        timer.set(15)
        assertFalse(timer.stopsWithin(20_000))
        host.pass(15 * min - 15_000)
        assertTrue(timer.stopsWithin(20_000))
        timer.setEndOfTrack()
        assertTrue(timer.stopsWithin(0))
    }
}
