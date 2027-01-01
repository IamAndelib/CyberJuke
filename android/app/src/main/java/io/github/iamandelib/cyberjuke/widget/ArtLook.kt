package io.github.iamandelib.cyberjuke.widget

import kotlin.math.roundToInt

/**
 * The app's pixel look for covers (`.art` in src/ui/ui.css), for the widget, which can't run CSS:
 * a square crop, grayscale with contrast 1.45 and brightness 1.08, then multiplied by the theme's
 * tint with scanlines (the bottom of every 3 px, 22 % dark) and ordered-dither dots (a 1 px
 * checkerboard, 28 % dark). Soft colours: less contrast, and nothing darker than [FLOOR] of the tint,
 * which is about every theme's own background (the page's `--art-lift`). [unit] is how many bitmap pixels make one of the page's CSS pixels.
 * Pure (ArtLookTest).
 */
internal object ArtLook {
    /** The square of a picture to keep: x, y and its side. */
    data class Square(val x: Int, val y: Int, val size: Int)

    /**
     * YouTube's hqdefault is 4:3 with the 16:9 picture letterboxed inside: the square from that
     * picture's centre, as the app crops it. Any other picture: the square from its centre.
     */
    fun square(w: Int, h: Int): Square {
        if (w * 3 == h * 4) {
            val picture = w * 9 / 16
            val size = minOf(picture, w)
            return Square((w - size) / 2, (h - size) / 2, size)
        }
        val size = minOf(w, h)
        return Square((w - size) / 2, (h - size) / 2, size)
    }

    /** Gives [pixels] (ARGB, [w] wide) the look, in place, tinted with [tint] (RGB). */
    fun apply(pixels: IntArray, w: Int, tint: Int, unit: Int, soft: Boolean) {
        val u = unit.coerceAtLeast(1)
        val tr = (tint shr 16 and 0xFF) / 255.0
        val tg = (tint shr 8 and 0xFF) / 255.0
        val tb = (tint and 0xFF) / 255.0
        for (i in pixels.indices) {
            val c = pixels[i]
            val x = i % w / u
            val y = i / w / u
            // CSS grayscale(1), then contrast, then brightness(1.08), each clamped.
            var v = (0.2126 * (c shr 16 and 0xFF) + 0.7152 * (c shr 8 and 0xFF) + 0.0722 * (c and 0xFF)) / 255.0
            v = ((v - 0.5) * (if (soft) SOFT_CONTRAST else CONTRAST) + 0.5).coerceIn(0.0, 1.0)
            v = (v * BRIGHTNESS).coerceIn(0.0, 1.0)
            // The overlay: the tint, darkened by a scanline and a dither dot; multiplied in.
            val shade = (if (y % 3 == 2) 1 - SCANLINE else 1.0) * (if ((x + y) % 2 == 1) 1 - DOT else 1.0)
            v = maxOf(v * shade, if (soft) FLOOR else 0.0)
            pixels[i] = (0xFF shl 24) or (channel(v * tr) shl 16) or (channel(v * tg) shl 8) or channel(v * tb)
        }
    }

    private fun channel(v: Double) = (v * 255).roundToInt().coerceIn(0, 255)

    private const val CONTRAST = 1.45
    private const val SOFT_CONTRAST = 1.15
    private const val BRIGHTNESS = 1.08
    private const val SCANLINE = 0.22
    private const val DOT = 0.28
    private const val FLOOR = 0.15
}
