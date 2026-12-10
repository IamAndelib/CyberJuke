package io.github.iamandelib.cyberjuke.playback

/**
 * Posts to the main thread ([send]) from other threads (the network, a back-off) while the
 * service runs. Once [stop]ped, nothing is sent, and what was already on its way doesn't run:
 * a destroyed service takes no wake lock and touches no released player.
 */
internal class MainPosts(private val send: (Runnable) -> Unit) {
    @Volatile
    private var stopped = false

    fun post(block: () -> Unit) {
        if (!stopped) send(Runnable { if (!stopped) block() })
    }

    /** Main thread, as the service goes. */
    fun stop() {
        stopped = true
    }
}
