package io.github.iamandelib.cyberjuke.playback

import java.util.concurrent.atomic.AtomicLong

/**
 * At most one network resume per [gapMs] (elapsedRealtime), asked for from the network's thread
 * and the main thread both: the one that claims the slot resumes, any other at once doesn't.
 */
internal class ResumeGap(private val gapMs: Long) {
    private val last = AtomicLong(0L)

    /** Whether a resume may start [now]; if so, it's counted. */
    fun tryStart(now: Long): Boolean {
        val before = last.get()
        return now - before > gapMs && last.compareAndSet(before, now)
    }

    /** A resume started [now] by other means (an outage's retry): the next one waits the gap. */
    fun started(now: Long) = last.set(now)
}
