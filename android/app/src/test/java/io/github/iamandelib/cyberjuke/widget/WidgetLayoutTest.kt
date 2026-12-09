package io.github.iamandelib.cyberjuke.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The widget's layout for its size: One UI's sizes measured on a Galaxy M35, AOSP's from its cell formula. */
class WidgetLayoutTest {

    @Test
    fun oneUiThreeAndFourByOneAreTheStrip() {
        assertEquals(WidgetLayout.STRIP, WidgetLayout.of(294.4f, 96.4f))
        assertEquals(WidgetLayout.STRIP, WidgetLayout.of(400f, 96.4f))
    }

    @Test
    fun aNarrowerRowIsStillTheStrip() = assertEquals(WidgetLayout.STRIP, WidgetLayout.of(187.7f, 96.4f))

    @Test
    fun theThreeByOneStripShowsTheTitleNotTheArt() = assertFalse(WidgetLayout.stripShowsArt(294.4f))

    @Test
    fun theFourByOneStripHasRoomForTheArt() = assertTrue(WidgetLayout.stripShowsArt(400f))

    @Test
    fun oneUiFourAndThreeByTwoAreTheCard() {
        assertEquals(WidgetLayout.CARD, WidgetLayout.of(400f, 200f))
        assertEquals(WidgetLayout.CARD, WidgetLayout.of(294.4f, 200f))
    }

    @Test
    fun squareSizesGetTheBigArt() {
        assertEquals(WidgetLayout.SQUARE, WidgetLayout.of(187.7f, 200f))
        assertEquals(WidgetLayout.SQUARE, WidgetLayout.of(294.4f, 300f))
        assertEquals(WidgetLayout.SQUARE, WidgetLayout.of(400f, 300f))
        assertEquals(WidgetLayout.SQUARE, WidgetLayout.of(400f, 400f))
    }

    @Test
    fun aospFourByTwoTooShortForTheCardIsTheStrip() = assertEquals(WidgetLayout.STRIP, WidgetLayout.of(276f, 120f))

    @Test
    fun theCardsArtIsAboutAsTallAsItsTextNotTheCard() = assertEquals(112f, WidgetLayout.cardArtDp(400f, 200f), 0.01f)

    @Test
    fun theCardsArtLeavesTheTextItsRoom() = assertEquals(108.4f, WidgetLayout.cardArtDp(294.4f, 200f), 0.01f)

    @Test
    fun theCardsArtNeverGetsShorterThanItsText() = assertEquals(100f, WidgetLayout.cardArtDp(250f, 130f), 0.01f)
}
