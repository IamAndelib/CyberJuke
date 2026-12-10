package io.github.iamandelib.cyberjuke.playback

import java.util.concurrent.CyclicBarrier
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Playback an outage stopped picks up again when the network is back: once per gap, however
 * often the network says so, from the network's thread and the main thread both.
 */
class ResumeGapTest {
    @Test
    fun theFirstResumeGoes() {
        assertTrue(ResumeGap(10_000).tryStart(20_000))
    }

    @Test
    fun aSecondWithinTheGapDoesNot() {
        val gap = ResumeGap(10_000)
        assertTrue(gap.tryStart(20_000))
        assertFalse(gap.tryStart(25_000))
        assertTrue(gap.tryStart(30_001))
    }

    @Test
    fun anOutageRetryCounts() {
        val gap = ResumeGap(10_000)
        gap.started(20_000)
        assertFalse(gap.tryStart(25_000))
    }

    @Test
    fun onlyOneOfManyAtOnce() {
        val gap = ResumeGap(10_000)
        repeat(200) { round ->
            val now = round * 20_000L + 20_000
            val barrier = CyclicBarrier(8)
            val won = AtomicInteger()
            (1..8).map {
                thread {
                    barrier.await()
                    if (gap.tryStart(now)) won.incrementAndGet()
                }
            }.forEach { it.join() }
            assertEquals("round $round", 1, won.get())
        }
    }
}
