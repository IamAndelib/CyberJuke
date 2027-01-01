package io.github.iamandelib.cyberjuke.playback

/**
 * The list played to its end, where ExoPlayer stays: songs added soon after (late autoplay, Add to queue, Undo) play on.
 * A shuffle, a reorder or Repeat all starts nothing, nor does a batch arriving much later (after a long back-off, or on
 * reopening the app). Pure: the clock is passed in (EndWatchTest). Main thread.
 */
internal class EndWatch {
    private var endedAt = 0L
    private var count = 0

    /** The list of [count] songs played to its end at [now]. */
    fun onEnded(now: Long, count: Int) {
        endedAt = now
        this.count = count
    }

    /** The ended list changed, to [count] songs: whether the music goes on. */
    fun goesOn(now: Long, count: Int): Boolean {
        val added = count > this.count
        this.count = count
        return added && now - endedAt < CONTINUE_MS
    }

    companion object {
        const val CONTINUE_MS = 2L * 60_000L
    }
}
