package io.github.iamandelib.cyberjuke.widget

import org.junit.Assert.assertEquals
import org.junit.Test

/** The widget's bar: how far through the song it is, and the time played. */
class WidgetBarTest {
    @Test
    fun halfwayIsHalfTheBar() = assertEquals(500, WidgetBar.permille(100_000, 200_000))

    @Test
    fun anUnknownLengthIsAnEmptyBar() = assertEquals(0, WidgetBar.permille(5_000, 0))

    @Test
    fun aPositionPastTheEndIsAFullBarNotMore() = assertEquals(1000, WidgetBar.permille(250_000, 200_000))

    @Test
    fun aNegativePositionIsAnEmptyBar() = assertEquals(0, WidgetBar.permille(-1, 200_000))

    @Test
    fun timeIsMinutesAndSecondsThenHours() {
        assertEquals("0:00", WidgetBar.time(0))
        assertEquals("12:03", WidgetBar.time(723_000))
        assertEquals("1:02:03", WidgetBar.time(3_723_000))
    }
}
