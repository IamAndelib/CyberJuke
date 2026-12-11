package io.github.iamandelib.cyberjuke.playback

import java.util.concurrent.CopyOnWriteArraySet

/**
 * The sleep timer (P1), counted here so it stops the music with the screen off and the page gone,
 * as Gramophone's and Metrolist's are: minutes against elapsedRealtime, then a pause; or the end of
 * the playing track, where ExoPlayer pauses (`pauseAtEndOfMediaItems`, as Gramophone). Either way
 * its last seconds fade down (Metrolist's linear gain) over the Crossfade setting's length, one
 * setting for every fade (maintainer, 2026-12-11); Off, it stops without one. The volume is back at full after.
 * Set again, the new one replaces the old. Main thread only.
 */
internal class SleepTimer(private val host: Host) {
    interface Host {
        /** elapsedRealtime. */
        fun now(): Long

        /** The Crossfade setting (0 = Off): how long the fade before it stops is. */
        fun fadeMs(): Long

        /** What's left of the playing track, or null while its length is unknown. */
        fun trackLeftMs(): Long?

        fun setVolume(v: Float)

        /**
         * Stops the music as the user's pause does: a resume an outage or a back-off left pending
         * goes too (the music may already be paused for one), or it would play again later.
         */
        fun stop()

        /** The music plays (what's left of the track goes down). */
        fun playing(): Boolean

        fun setPauseAtEnd(on: Boolean)

        fun post(delayMs: Long, r: Runnable)

        fun remove(r: Runnable)

        /** Set, ran out or turned off: the page shows it. */
        fun changed()
    }

    private var endsAt: Long? = null

    /** It stops at the playing track's end: a stop there is its, not a crossfade's to resume. */
    var endOfTrack = false
        private set

    /** The volume it last set: set only when it changes, so it never steps on a crossfade's. */
    private var applied = 1f

    val on get() = endsAt != null || endOfTrack

    fun set(minutes: Int) {
        clear()
        endsAt = host.now() + minutes * 60_000L
        started()
    }

    fun setEndOfTrack() {
        clear()
        endOfTrack = true
        host.setPauseAtEnd(true)
        started()
    }

    fun cancel() {
        if (!on) return
        clear()
        publish()
    }

    /** ExoPlayer paused at the track's end, or the list ended. */
    fun onPausedAtEnd() {
        if (endOfTrack) cancel()
    }

    /** The position jumped (a seek, another track): what's left of the track changed. */
    fun onJump() {
        if (endOfTrack) tick.run()
    }

    /**
     * It plays or stopped playing: paused, what's left of the track stands still, so End of track
     * waits. Minutes that ran out while paused (its step waits while the phone sleeps) are spent:
     * the music the user starts then plays on. Still ahead, they count again from now ([wake]).
     */
    fun onPlayingChanged() {
        if (host.playing() && endsAt?.let { it <= host.now() } == true) return cancel()
        wake()
    }

    /**
     * The phone woke (the screen came on, or the music plays again). A handler's clock stands still
     * in deep sleep, so the step it waits on may be up to a minute late: it runs from now instead,
     * and a deadline that passed meanwhile is spent at once.
     */
    fun wake() {
        if (on) tick.run()
    }

    /** A new main player (a crossfade's hand-over): it gets the timer's pause at the end and volume. */
    fun reapply() {
        if (!on) return
        host.setPauseAtEnd(endOfTrack)
        applied = -1f
        tick.run()
    }

    /** It stops the music within [ms] (or at this track's end): a crossfade there would fight its fade. */
    fun stopsWithin(ms: Long): Boolean = endOfTrack || endsAt?.let { it - host.now() <= ms } == true

    private fun leftMs(): Long? = endsAt?.let { (it - host.now()).coerceAtLeast(0L) } ?: host.trackLeftMs()

    private val tick: Runnable = Runnable {
        host.remove(tick)
        val left = leftMs()
        if (endsAt != null && left == 0L) {
            host.stop()
            cancel()
            return@Runnable
        }
        val fade = host.fadeMs()
        val g = gain(left, fade)
        if (g != applied) host.setVolume(g)
        applied = g
        host.post(if (endsAt == null && !host.playing()) WAIT_MAX_MS else nextTickMs(left, fade), tick)
    }

    private fun started() {
        tick.run()
        publish()
    }

    private fun clear() {
        host.remove(tick)
        if (endOfTrack) host.setPauseAtEnd(false)
        endsAt = null
        endOfTrack = false
        if (applied != 1f) host.setVolume(1f)
        applied = 1f
    }

    private fun publish() {
        SleepInfo.endsAt = endsAt
        SleepInfo.endOfTrack = endOfTrack
        host.changed()
    }

    companion object {
        /** Until the fade, a step at most this far apart: a track's end moves when it's paused. */
        private const val WAIT_MAX_MS = 60_000L

        /** The wheel's minutes (maintainer, 2026-12-10), and 0 = off. */
        private val CHOICES = setOf(0, 5, 10, 15, 30, 45, 60, 90, 120)

        fun valid(minutes: Int?): Int? = minutes?.takeIf { it in CHOICES }

        /** The volume with [leftMs] to go: full until the last [fadeMs], then down in a line to silence; no fade, full. */
        fun gain(leftMs: Long?, fadeMs: Long): Float = if (leftMs == null || fadeMs <= 0L) 1f else (leftMs.toFloat() / fadeMs).coerceIn(0f, 1f)

        private fun nextTickMs(leftMs: Long?, fadeMs: Long): Long = when {
            leftMs == null -> WAIT_MAX_MS
            leftMs > fadeMs -> (leftMs - fadeMs).coerceAtMost(WAIT_MAX_MS)
            // No fade: at the end, minutes stop on this step and a track's end pauses by itself.
            fadeMs <= 0L -> WAIT_MAX_MS
            else -> CrossfadePlan.STEP_MS.coerceAtMost(leftMs.coerceAtLeast(1L))
        }
    }
}

/** The sleep timer as the page (StateEncoder) and the widget (WidgetUpdater) show it, and its changes, as [QueueInfo.filling]. */
internal object SleepInfo {
    /** When it stops (elapsedRealtime), for minutes. */
    @Volatile
    var endsAt: Long? = null

    /** It stops at the playing track's end. */
    @Volatile
    var endOfTrack = false

    fun leftMs(now: Long): Long? = endsAt?.let { (it - now).coerceAtLeast(0L) }

    private val listeners = CopyOnWriteArraySet<Runnable>()

    fun add(l: Runnable) = listeners.add(l)

    fun remove(l: Runnable) = listeners.remove(l)

    fun changed() = listeners.forEach { it.run() }
}
