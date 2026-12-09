package io.github.iamandelib.cyberjuke.widget

import org.junit.Assert.assertEquals
import org.junit.Test

/** The widget's layout for its size: One UI's sizes measured on a Galaxy M35, AOSP's from its cell formula. */
class WidgetLayoutTest {

    @Test
    fun oneUiTwoByOneIsArtAndControls() = assertEquals(WidgetLayout.SMALL, WidgetLayout.of(187.7f, 96.4f))

    @Test
    fun oneUiThreeAndFourByOneAreTheStrip() {
        assertEquals(WidgetLayout.STRIP, WidgetLayout.of(294.4f, 96.4f))
        assertEquals(WidgetLayout.STRIP, WidgetLayout.of(400f, 96.4f))
    }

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
    fun theCardsArtIsAsTallAsTheCard() = assertEquals(176f, WidgetLayout.cardArtDp(400f, 200f), 0.01f)

    @Test
    fun theCardsArtLeavesTheTextItsRoom() = assertEquals(108f, WidgetLayout.cardArtDp(294.4f, 200f), 0.5f)

    @Test
    fun theCardsArtLeavesRoomForTouchSizedButtons() = assertEquals(106f, WidgetLayout.cardArtDp(250f, 130f), 0.01f)
}
