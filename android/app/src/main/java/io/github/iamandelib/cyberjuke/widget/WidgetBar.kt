package io.github.iamandelib.cyberjuke.widget

import java.util.Locale

/**
 * The widget's progress bar, the mockup's `[██████░░░░] 1:42`: a pixel progress bar between
 * brackets (any font, any width) and the time played. Pure (WidgetBarTest).
 */
internal object WidgetBar {
    /** The bar's whole, for [permille]. */
    const val MAX = 1000

    /** How far through the song, out of [MAX]: empty while its length is unknown. */
    fun permille(positionMs: Long, durationMs: Long): Int =
        if (durationMs > 0) (MAX * positionMs.coerceIn(0, durationMs) / durationMs).toInt() else 0

    /** m:ss, or h:mm:ss from an hour. */
    fun time(ms: Long): String {
        val s = ms.coerceAtLeast(0) / 1000
        return if (s >= 3600) String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) else String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60)
    }
}
