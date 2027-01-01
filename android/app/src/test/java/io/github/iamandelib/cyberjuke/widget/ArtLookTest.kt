package io.github.iamandelib.cyberjuke.widget

import org.junit.Assert.assertEquals
import org.junit.Test

/** The widget's covers in the app's pixel look (src/ui/ui.css .art), in the Dark theme's tint. */
class ArtLookTest {
    private val tint = 0xEFE5C0

    private fun look(color: Int, x: Int, y: Int, unit: Int = 1, soft: Boolean = false, tint: Int = this.tint): Int {
        val w = 4
        val pixels = IntArray(w * 4) { color }
        ArtLook.apply(pixels, w, tint, unit, soft)
        return pixels[y * w + x]
    }

    @Test
    fun youtubesLetterboxedThumbnailKeepsTheSquareFromItsPicture() =
        assertEquals(ArtLook.Square(105, 45, 270), ArtLook.square(480, 360))

    @Test
    fun aWidePictureKeepsItsCentre() = assertEquals(ArtLook.Square(70, 0, 180), ArtLook.square(320, 180))

    @Test
    fun aSquareCoverKeepsAll() = assertEquals(ArtLook.Square(0, 0, 500), ArtLook.square(500, 500))

    @Test
    fun whiteBecomesTheTint() = assertEquals(0xFFEFE5C0.toInt(), look(0xFFFFFFFF.toInt(), 0, 0))

    @Test
    fun blackStaysBlack() = assertEquals(0xFF000000.toInt(), look(0xFF000000.toInt(), 0, 0))

    @Test
    fun colourBecomesGrey() {
        // Pure red: grey 0.2126, contrast to 0.083, brightness to 0.090, times the tint.
        assertEquals(0xFF151511.toInt(), look(0xFFFF0000.toInt(), 0, 0))
    }

    @Test
    fun softColoursLiftBlackToAboutTheWidgetsBackground() {
        // Dark's: a cover's black (0.15 of the tint E8D2A4) next to its background, 1F1D19.
        assertEquals(0xFF231F19.toInt(), look(0xFF000000.toInt(), 0, 0, soft = true, tint = 0xE8D2A4))
        assertEquals("a dot too", 0xFF231F19.toInt(), look(0xFF000000.toInt(), 1, 0, soft = true, tint = 0xE8D2A4))
        assertEquals("white is the tint still", 0xFFE8D2A4.toInt(), look(0xFFFFFFFF.toInt(), 0, 0, soft = true, tint = 0xE8D2A4))
    }

    @Test
    fun softColoursHaveLessContrast() {
        // A grey of 0.25: 0.150 after contrast 1.45 and brightness 1.08, 0.23 after 1.15 and 1.08.
        assertEquals(0xFF262626.toInt(), look(0xFF404040.toInt(), 0, 0, tint = 0xFFFFFF))
        assertEquals(0xFF3B3B3B.toInt(), look(0xFF404040.toInt(), 0, 0, soft = true, tint = 0xFFFFFF))
    }

    @Test
    fun aDitherDotDarkensBy28Percent() = assertEquals(0xFFACA58A.toInt(), look(0xFFFFFFFF.toInt(), 1, 0))

    @Test
    fun theBottomOfEveryThreeRowsIsAScanline() = assertEquals(0xFFBAB396.toInt(), look(0xFFFFFFFF.toInt(), 0, 2))

    @Test
    fun thePatternScalesWithTheScreensDensity() {
        // Two bitmap pixels per CSS pixel: (1, 0) is still the first cell, (2, 0) the dot.
        assertEquals(0xFFEFE5C0.toInt(), look(0xFFFFFFFF.toInt(), 1, 0, unit = 2))
        assertEquals(0xFFACA58A.toInt(), look(0xFFFFFFFF.toInt(), 2, 0, unit = 2))
    }
}
