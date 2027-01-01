package io.github.iamandelib.cyberjuke.playback

import com.google.common.util.concurrent.Futures
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.util.concurrent.ExecutionException

class RetryingTest {
    private val waits = ArrayList<Long>()
    private var due: (() -> Unit)? = null
    private var asked = 0
    private var wanted = true

    private fun load(failures: Int) = retrying(listOf(10L, 60L), { ms, task -> waits.add(ms); due = task }, { wanted }) {
        if (++asked <= failures) Futures.immediateFailedFuture(IOException("no signal")) else Futures.immediateFuture("cover")
    }

    private fun waited() = due!!.also { due = null }()

    @Test
    fun oneThatComesAtOnceIsAskedOnce() {
        assertEquals("cover", load(failures = 0).get())
        assertEquals(1, asked)
        assertTrue(waits.isEmpty())
    }

    @Test
    fun aFailedOneIsAskedAgainAndComes() {
        val cover = load(failures = 2)
        assertFalse(cover.isDone)
        waited()
        waited()
        assertEquals("cover", cover.get())
        assertEquals(listOf(10L, 60L), waits)
    }

    @Test
    fun afterTheLastWaitItHasFailed() {
        val cover = load(failures = 9)
        waited()
        waited()
        assertThrows(ExecutionException::class.java) { cover.get() }
        assertEquals(3, asked)
    }

    @Test
    fun notOnceNobodyWantsIt() {
        val cover = load(failures = 9)
        wanted = false
        waited()
        assertThrows(ExecutionException::class.java) { cover.get() }
        assertEquals(1, asked)
    }
}
