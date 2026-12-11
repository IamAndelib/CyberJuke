package io.github.iamandelib.cyberjuke.widget

import java.util.Locale

/**
 * The sleep timer on the widget, like the app's chip (maintainer, 2026-12-11): zZ and the time left,
 * display only, in the Chronometer's format (04:51; the app keeps its 4:51). A count that runs is Android's Chronometer counting down to [endsAt]
 * (elapsedRealtime), so the launcher ticks it with no update from us; one that stands still is
 * [leftMs] as text. Neither: zZ alone (End of track with the track's length unknown). Pure (WidgetSleepTest).
 */
internal data class WidgetSleep(val endsAt: Long?, val leftMs: Long?) {
    companion object {
        /**
         * From the timer ([endsAt]: minutes; [endOfTrack]: the playing track's end, [trackLeftMs] of it
         * left). Minutes run on while paused, as in the app; ran out (the phone slept through the
         * stop), 00:00, never a count below zero. End of track stands still while paused.
         */
        fun of(endsAt: Long?, endOfTrack: Boolean, now: Long, trackLeftMs: Long?, playing: Boolean): WidgetSleep? = when {
            endsAt != null -> if (endsAt > now) WidgetSleep(endsAt, null) else WidgetSleep(null, 0L)
            !endOfTrack -> null
            trackLeftMs == null -> WidgetSleep(null, null)
            playing -> WidgetSleep(now + trackLeftMs, null)
            else -> WidgetSleep(null, trackLeftMs)
        }

        /** [ms] as the Chronometer shows it (DateUtils.formatElapsedTime): 04:51, 1:04:12. */
        fun text(ms: Long): String {
            val s = ms.coerceAtLeast(0L) / 1000
            val h = s / 3600
            val m = s % 3600 / 60
            // The phone's digits, as the Chronometer's.
            val l = Locale.getDefault()
            return if (h > 0) String.format(l, "%d:%02d:%02d", h, m, s % 60) else String.format(l, "%02d:%02d", m, s % 60)
        }
    }
}
