package io.github.iamandelib.cyberjuke.playback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The service's news from other threads (the network, a back-off): posted to the main thread
 * while it runs, and nothing once it's gone, not even what was already on its way.
 */
class MainPostsTest {
    private val queue = mutableListOf<Runnable>()
    private val posts = MainPosts { queue += it }

    private fun runQueue() = queue.toList().also { queue.clear() }.forEach { it.run() }

    @Test
    fun aPostRunsWhileAlive() {
        var ran = false
        posts.post { ran = true }
        runQueue()
        assertTrue(ran)
    }

    @Test
    fun aPostQueuedBeforeStopDoesNotRunAfter() {
        var ran = false
        posts.post { ran = true }
        posts.stop()
        runQueue()
        assertFalse(ran)
    }

    @Test
    fun aPostAfterStopIsNeverSent() {
        posts.stop()
        posts.post { throw AssertionError("ran") }
        assertEquals(0, queue.size)
    }
}
