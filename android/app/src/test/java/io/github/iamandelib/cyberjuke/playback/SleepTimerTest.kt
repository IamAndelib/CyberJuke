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
        var stops = 0
        var playing = true
        var posts = 0
        var stopsAtEnd = false
        var changes = 0
        var volumeSets = 0

        /** The Crossfade setting: 10 s unless a test turns it off or shortens it. */
        var fade = 10_000L
        val posted = ArrayList<Pair<Long, Runnable>>()

        override fun now() = clock

        override fun fadeMs() = fade

        override fun trackLeftMs() = trackLeft

        override fun setVolume(v: Float) {
            volumeSets++
            level = v
        }

        override fun stop() {
            stops++
        }

        override fun playing() = playing

        override fun setPauseAtEnd(on: Boolean) {
            stopsAtEnd = on
        }

        override fun post(delayMs: Long, r: Runnable) {
            posts++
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
                if (playing) trackLeft = trackLeft?.let { (it - (next.first - clock)).coerceAtLeast(0L) }
                clock = next.first
                next.second.run()
            }
            if (playing) trackLeft = trackLeft?.let { (it - (end - clock)).coerceAtLeast(0L) }
            clock = end
        }

        /** Deep sleep for [ms]: the clock moves on, but a handler's steps wait (its clock stands still). */
        fun sleep(ms: Long) {
            clock += ms
            posted.replaceAll { (it.first + ms) to it.second }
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
    fun minutesStopAtTheDeadlineThenTheVolumeIsBackAtFull() {
        // At 0:00 it stops as the user's pause does (Host.stop): a resume an outage or a back-off left
        // pending goes too, or the music would come back at full volume when the network does.
        timer.set(15)
        assertEquals(1, host.changes)
        assertEquals(15 * min, SleepInfo.leftMs(host.clock))
        host.pass(15 * min - 1)
        assertEquals(0, host.stops)
        host.pass(1)
        assertEquals(1, host.stops)
        assertEquals(1f, host.level)
        assertFalse(timer.on)
        assertNull(SleepInfo.leftMs(host.clock))
        assertEquals(2, host.changes)
        assertTrue("nothing left to run", host.posted.isEmpty())
    }

    @Test
    fun ranOutWhilePausedItIsSpentAndNeverStopsMusicStartedLater() {
        // Paused with the screen off, the phone sleeps: its step waits (a handler's clock stands
        // still in deep sleep) while the deadline passes. Play then is the user's: it plays on.
        timer.set(5)
        host.pass(1 * min)
        host.playing = false
        timer.onPlayingChanged()
        host.clock += 10 * min
        host.playing = true
        timer.onPlayingChanged()
        host.pass(2 * min)
        assertEquals(0, host.stops)
        assertFalse(timer.on)
        assertEquals(1f, host.level)
        assertTrue("nothing left to run", host.posted.isEmpty())
    }

    @Test
    fun playedAgainAfterADeepSleepItStillStopsOnTimeWithItsFade() {
        // Paused at 1 min with the screen off, the phone sleeps until 29:30; then Play. Its step
        // waited through the sleep: it must run again from now, or the music plays past 0:00.
        timer.set(30)
        host.pass(1 * min)
        host.playing = false
        timer.onPlayingChanged()
        host.sleep(28 * min + 30_000)
        host.playing = true
        timer.onPlayingChanged()
        host.pass(25_000)
        assertTrue("fading in its last seconds", host.level < 1f)
        host.pass(5_000)
        assertEquals(1, host.stops)
        assertFalse(timer.on)
    }

    @Test
    fun aDeadlinePassedInDeepSleepIsSpentAsThePhoneWakes() {
        // Paused, the phone sleeps past the deadline; the screen comes on: it's over then, not up
        // to a minute later (the widget's count would go below zero meanwhile).
        timer.set(5)
        host.pass(1 * min)
        host.playing = false
        timer.onPlayingChanged()
        host.sleep(10 * min)
        timer.wake()
        assertFalse(timer.on)
        assertTrue("nothing left to run", host.posted.isEmpty())
    }

    @Test
    fun wakingWithNoTimerDoesNothing() {
        timer.wake()
        assertEquals(0, host.posts)
        assertEquals(0, host.changes)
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
    fun itFadesAsLongAsTheCrossfadeSetting() {
        // One setting for every fade (maintainer, 2026-12-11): Crossfade at 3 s fades the timer out over 3 s.
        host.fade = 3_000L
        timer.set(15)
        host.pass(15 * min - 3_000)
        assertEquals(1f, host.level, 0.01f)
        host.pass(1_500)
        assertEquals(0.5f, host.level, 0.01f)
        host.pass(1_500)
        assertEquals(1, host.stops)
    }

    @Test
    fun withCrossfadeOffItStopsWithoutFading() {
        // Off is off: the music plays at full volume to the deadline, then pauses.
        host.fade = 0L
        timer.set(15)
        host.pass(15 * min - 1)
        assertEquals(0, host.stops)
        host.pass(1)
        assertEquals(1, host.stops)
        assertEquals(0, host.volumeSets)
        assertTrue("nothing left to run", host.posted.isEmpty())
    }

    @Test
    fun withCrossfadeOffEndOfTrackPausesThereAtFullVolume() {
        host.fade = 0L
        host.trackLeft = 2 * min
        timer.setEndOfTrack()
        host.pass(2 * min - 1)
        assertEquals(0, host.volumeSets)
        timer.onPausedAtEnd()
        assertFalse(timer.on)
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
        assertEquals(0, host.stops)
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

    @Test
    fun pausedInTheFadeOfEndOfTrackItWaitsInsteadOfTicking() {
        // Paused in the track's last seconds: what's left stands still, so no step every 50 ms meanwhile.
        host.trackLeft = 5_000L
        timer.setEndOfTrack()
        host.playing = false
        timer.onPlayingChanged()
        val before = host.posts
        host.pass(10 * min)
        assertTrue("a step a minute at most while paused", host.posts - before <= 11)
        // Playing again: the fade goes on at once, in its small steps.
        host.playing = true
        timer.onPlayingChanged()
        assertEquals(CrossfadePlan.STEP_MS, host.posted.minOf { it.first } - host.clock)
        assertTrue(timer.on)
    }
}
