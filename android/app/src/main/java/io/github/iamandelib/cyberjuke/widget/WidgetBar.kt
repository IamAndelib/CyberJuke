package io.github.iamandelib.cyberjuke.widget

import java.util.Locale

/**
 * The widget's progress bar as text, the mockup's `[██████░░░░] 1:42`: exactly [text]'s `chars`
 * long, so it fills the width it's measured for with no gap. Pure (WidgetBarTest).
 */
internal object WidgetBar {
    private const val FULL = '█'
    private const val EMPTY = '░'

    /** The bar and the time played, [chars] long; only the time when the bar doesn't fit. */
    fun text(chars: Int, positionMs: Long, durationMs: Long): String {
        val time = time(positionMs)
        // "[", "]", a space, and at least a few cells, or no bar at all.
        val cells = chars - time.length - 3
        if (cells < MIN_CELLS) return time
        val done = if (durationMs > 0) (cells * positionMs.coerceIn(0, durationMs) / durationMs).toInt() else 0
        return "[" + FULL.toString().repeat(done) + EMPTY.toString().repeat(cells - done) + "] " + time
    }

    /** m:ss, or h:mm:ss from an hour. */
    fun time(ms: Long): String {
        val s = ms.coerceAtLeast(0) / 1000
        return if (s >= 3600) String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) else String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60)
    }

    private const val MIN_CELLS = 3
}
