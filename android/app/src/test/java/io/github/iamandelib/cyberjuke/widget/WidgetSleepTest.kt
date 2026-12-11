package io.github.iamandelib.cyberjuke.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The sleep timer on the widget: zZ, and the time left as the app's chip counts it. */
class WidgetSleepTest {

    private val now = 100_000L

    @Test
    fun noTimerShowsNoChip() {
        assertNull(WidgetSleep.of(endsAt = null, endOfTrack = false, now = now, trackLeftMs = 50_000, playing = true))
    }

    @Test
    fun minutesCountDownToWhenItStopsPlayingOrPaused() {
        val endsAt = now + 1_796_000
        assertEquals(WidgetSleep(endsAt, null), WidgetSleep.of(endsAt, endOfTrack = false, now = now, trackLeftMs = 50_000, playing = true))
        assertEquals(WidgetSleep(endsAt, null), WidgetSleep.of(endsAt, endOfTrack = false, now = now, trackLeftMs = 50_000, playing = false))
    }

    @Test
    fun minutesThatRanOutShowZeroNeverBelow() {
        assertEquals(WidgetSleep(null, 0L), WidgetSleep.of(now - 5_000, endOfTrack = false, now = now, trackLeftMs = null, playing = false))
        assertEquals(WidgetSleep(null, 0L), WidgetSleep.of(now, endOfTrack = false, now = now, trackLeftMs = null, playing = false))
    }

    @Test
    fun endOfTrackPlayingCountsDownWhatIsLeftOfTheTrack() {
        assertEquals(WidgetSleep(now + 144_000, null), WidgetSleep.of(null, endOfTrack = true, now = now, trackLeftMs = 144_000, playing = true))
    }

    @Test
    fun endOfTrackPausedHoldsStill() {
        assertEquals(WidgetSleep(null, 144_000L), WidgetSleep.of(null, endOfTrack = true, now = now, trackLeftMs = 144_000, playing = false))
    }

    @Test
    fun endOfTrackWithTheLengthUnknownShowsZzAlone() {
        assertEquals(WidgetSleep(null, null), WidgetSleep.of(null, endOfTrack = true, now = now, trackLeftMs = null, playing = true))
    }

    @Test
    fun theTimeHeldStillReadsAsTheTickingOne() {
        // Android's Chronometer (DateUtils.formatElapsedTime): whole seconds, minutes in two digits under an hour.
        assertEquals("04:51", WidgetSleep.text(291_000))
        assertEquals("02:24", WidgetSleep.text(144_999))
        assertEquals("29:56", WidgetSleep.text(1_796_000))
        assertEquals("1:04:12", WidgetSleep.text(3_852_000))
        assertEquals("00:00", WidgetSleep.text(0))
    }

    @Test
    fun theSmallestStripShowsZzWithoutTheTime() {
        // The maintainer (2026-12-11): at 3×1 the icon alone; every bigger size shows the time.
        assertFalse(WidgetLayout.sleepShowsTime(WidgetLayout.STRIP, 250f))
        assertTrue(WidgetLayout.sleepShowsTime(WidgetLayout.STRIP, 360f))
        assertTrue(WidgetLayout.sleepShowsTime(WidgetLayout.CARD, 300f))
        assertTrue(WidgetLayout.sleepShowsTime(WidgetLayout.SQUARE, 160f))
    }
}
