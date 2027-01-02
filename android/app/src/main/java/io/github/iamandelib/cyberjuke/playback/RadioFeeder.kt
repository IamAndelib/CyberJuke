package io.github.iamandelib.cyberjuke.playback

import android.os.Handler
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.MediaItem
import io.github.iamandelib.cyberjuke.net.FailureKind
import io.github.iamandelib.cyberjuke.net.NetBlock
import io.github.iamandelib.cyberjuke.net.Surface
import io.github.iamandelib.cyberjuke.yt.MusicText
import io.github.iamandelib.cyberjuke.yt.Radio
import io.github.iamandelib.cyberjuke.yt.YtCompat
import io.github.iamandelib.cyberjuke.yt.YtGuard
import io.github.iamandelib.cyberjuke.yt.YtMusic
import org.json.JSONObject
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Autoplay for a Global seed: its YouTube Music radio, refilled in the service so it keeps
 * going with the screen off (AP3, AP4). One page at a time, on its own thread; never during a
 * back-off of the music features (Y1). A failed or all-duplicate page is retried a bounded
 * number of times (L5); at the end of a radio, a new one starts from its last song.
 *
 * Main thread only, apart from the page fetch itself.
 */
internal class RadioFeeder(private val handler: Handler, private val host: Host) {
    interface Host {
        /** The YouTube ids already in the player, so a page adds nothing twice. */
        fun ytIdsInPlayer(): Set<String>

        /** Adds a page's items as autoplay, if autoplay still applies; false if it doesn't. */
        fun addRadioItems(items: List<MediaItem>): Boolean

        /**
         * Forgets the last "low" state so the next check acts again, and checks again after
         * [delayMs] (null: no scheduled check).
         */
        fun recheckLow(delayMs: Long?)
    }

    /** The radio of [ytId], at its page token [next] (null: the first page). */
    data class State(val ytId: String, val next: String?)

    private var state: State? = null

    /** Bumped when the seed changes or autoplay stops: a page fetched for the old one is dropped. */
    private var gen = 0

    /** A page is on its way; Up next says more is loading meanwhile (QueueInfo.filling). */
    private var inFlight = false
        set(value) {
            field = value
            QueueInfo.filling = value
        }

    private val tries = Tries()

    private val executor: ExecutorService = Executors.newSingleThreadExecutor { r ->
        Thread(r, "JukeRadio").apply { isDaemon = true }
    }

    /** Whether autoplay is a radio (a Global seed) rather than the web side's Jukebox picks. */
    val active: Boolean get() = state != null

    /** Autoplay follows [seed] now: a radio for a Global track, nothing otherwise. */
    fun reseed(seed: MediaItem?) {
        reseedYt(seed?.takeIf { it.mediaId.startsWith(QueueCommands.GLOBAL_PREFIX) }?.let { JukeUris.ytIdOf(it) })
    }

    /**
     * From a seed's id alone (`ytm:<video id>`): a restored session, whose window of the list
     * may no longer hold the seed track.
     */
    fun reseedFromId(seedId: String?) {
        reseedYt(seedId?.takeIf { it.startsWith(QueueCommands.GLOBAL_PREFIX) }?.removePrefix(QueueCommands.GLOBAL_PREFIX)?.takeIf { SessionPolicy.isValidYtId(it) })
    }

    private fun reseedYt(ytId: String?) {
        stop()
        tries.reset()
        state = ytId?.let { State(it, null) }
    }

    /** Autoplay turned off: drop a page on its way. */
    fun stop() {
        gen++
        inFlight = false
    }

    fun shutdown() {
        stop()
        executor.shutdownNow()
    }

    /** Fetches the next page, unless one is on its way or a wait is running. */
    fun refill() {
        val r = state ?: return
        if (inFlight) return
        val wait = maxOf(
            NetBlock.active(Surface.MUSIC).first - System.currentTimeMillis(),
            tries.notBefore - SystemClock.elapsedRealtime(),
        )
        if (wait > 0) {
            // Try again once the back-off (or the retry delay) is over, even with no event.
            host.recheckLow(if (tries.left) wait + 1000L else null)
            return
        }
        inFlight = true
        val myGen = gen
        try {
            executor.execute {
                // A limit here holds the music features only, never playback (YtGuard).
                val result = runCatching { YtGuard.run(Surface.MUSIC) { YtMusic.radio(r.ytId, r.next) } }
                handler.post { onPage(myGen, r, result) }
            }
        } catch (_: Exception) { // RejectedExecutionException after shutdown
            inFlight = false
        }
    }

    private fun onPage(myGen: Int, r: State, result: Result<Radio.Page>) {
        if (myGen != gen) return
        inFlight = false
        result.onFailure { t ->
            val kind = YtCompat.classify(t)
            Log.w(TAG, "Radio failed [$kind]: ${t.javaClass.simpleName}")
            if (kind == FailureKind.BROKEN) PlayerBus.emitExtractorBroken(YtCompat.describe(t))
            // A failed page must not stall the radio: retry later (bounded).
            retry()
        }
        val page = result.getOrNull() ?: return
        val have = HashSet(host.ytIdsInPlayer())
        val items = page.items.mapNotNull { it ->
            val ytId = it.ytId ?: return@mapNotNull null
            if (!have.add(ytId)) return@mapNotNull null
            runCatching {
                JukeTracks.toMediaItem(
                    JSONObject()
                        .put("id", QueueCommands.GLOBAL_PREFIX + ytId)
                        .put("ytId", ytId)
                        .put("title", it.title)
                        .put("artist", Radio.cleanCredit(it.subtitle))
                        .put("artworkUrl", "https://i.ytimg.com/vi/$ytId/hqdefault.jpg")
                        .apply { if (it.artists.isNotEmpty()) put("artists", MusicText.creditsJson(it.artists)) },
                )
            }.getOrNull()
        }
        state = afterPage(r, page.next, items.lastOrNull()?.let { JukeUris.ytIdOf(it) }, page.items.lastOrNull()?.ytId)
        Log.i(TAG, "Radio: ${items.size} new of ${page.items.size}, more=${page.next != null}")
        if (items.isNotEmpty()) {
            if (host.addRadioItems(items)) tries.reset()
        } else if (state != null) {
            // Nothing new on this page (all duplicates) but the radio goes on: the next page.
            retry(delayMs = 0L)
        }
    }

    /** Checks the low state again after [delayMs] (null: [Tries]' own wait), while there are tries left. */
    private fun retry(delayMs: Long? = null) {
        val wait = tries.next(SystemClock.elapsedRealtime(), delayMs)
        if (wait != null) host.recheckLow(wait) else Log.w(TAG, "Radio: giving up for now")
    }

    /** The signal is back: a page that failed meanwhile is asked for at once, with all its tries. */
    fun online() {
        if (tries.reset()) host.recheckLow(0L)
    }

    /** The tries after a failed page, or one with nothing new: [MAX_RETRIES] in a row, until a page adds songs or the signal is back. Pure (RadioFeederTest). */
    internal class Tries {
        private var used = 0

        /** No request before this (the clock of [next]). */
        var notBefore = 0L
            private set
        val left: Boolean get() = used < MAX_RETRIES

        /** The wait before one more try, from [now]: [delayMs], else longer each time; null when none is left. */
        fun next(now: Long, delayMs: Long? = null): Long? {
            if (!left) return null
            used++
            return (delayMs ?: (RETRY_MS * used)).also { notBefore = now + it }
        }

        /** All of them again; whether any was used. */
        fun reset(): Boolean {
            val had = used > 0
            used = 0
            notBefore = 0L
            return had
        }
    }

    companion object {
        private const val TAG = "CyberJukeRadio"
        private const val MAX_RETRIES = 3
        private const val RETRY_MS = 15_000L

        /**
         * Where the radio goes after a page of [r]: its next page, or at its end a new radio from
         * the last song added ([newLast]), else the page's last song even though the player has
         * it ([pageLast]); null when there is none (or it is [r]'s own seed, which would repeat).
         */
        internal fun afterPage(r: State, next: String?, newLast: String?, pageLast: String?): State? = when {
            next != null -> r.copy(next = next)
            else -> (newLast ?: pageLast?.takeIf { it != r.ytId })?.let { State(it, null) }
        }
    }
}
