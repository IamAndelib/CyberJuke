package io.github.iamandelib.cyberjuke.widget

import org.junit.Assert.assertEquals
import org.junit.Test

/** The widget's text progress bar: always exactly as long as measured, so it fills the width. */
class WidgetBarTest {

    @Test
    fun halfwayFillsHalfTheCells() = assertEquals("[█████░░░░░] 1:40", WidgetBar.text(17, 100_000, 200_000))

    @Test
    fun itIsAlwaysExactlyTheMeasuredLength() {
        for (chars in 10..60) assertEquals(chars, WidgetBar.text(chars, 61_000, 245_000).length)
    }

    @Test
    fun anUnknownLengthShowsAnEmptyBarAndTheTime() = assertEquals("[░░░░] 0:05", WidgetBar.text(11, 5_000, 0))

    @Test
    fun aPositionPastTheEndIsFullNotLonger() = assertEquals("[████] 4:10", WidgetBar.text(11, 250_000, 200_000))

    @Test
    fun tooNarrowForABarShowsOnlyTheTime() = assertEquals("1:42", WidgetBar.text(8, 102_000, 200_000))

    @Test
    fun timesAreMinutesAndSecondsOrHours() {
        assertEquals("0:00", WidgetBar.time(0))
        assertEquals("12:03", WidgetBar.time(723_000))
        assertEquals("1:02:03", WidgetBar.time(3_723_000))
    }
}
