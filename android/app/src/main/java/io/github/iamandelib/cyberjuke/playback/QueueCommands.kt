package io.github.iamandelib.cyberjuke.playback

import android.os.Bundle
import androidx.media3.session.SessionCommand
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Custom session commands for the queue between JukePlayerPlugin and PlaybackService. Custom
 * commands because the queue model ([NativeQueue]) and the radio state live in the service, next
 * to its ExoPlayer (a MediaController can't set them).
 */
internal object QueueCommands {
    /** Add to queue (QB1, QB2): [ARG_TRACKS], at the bottom of Queued by you. */
    const val ACTION_ADD_TO_QUEUE = "io.github.iamandelib.cyberjuke.ADD_TO_QUEUE"

    /** A new list replacing the queue (S1): [ARG_TRACKS], [ARG_START], [ARG_POSITION], [ARG_LABEL], [ARG_MODE], [ARG_SHUFFLE]. */
    const val ACTION_SET_LIST = "io.github.iamandelib.cyberjuke.SET_LIST"

    /** Autoplay tracks computed by the web side: [ARG_TRACKS] and the [ARG_SEED] they follow. */
    const val ACTION_ADD_AUTOPLAY = "io.github.iamandelib.cyberjuke.ADD_AUTOPLAY"

    /** The Autoplay setting: [ARG_ENABLED]. Off drops the autoplay items still to come. */
    const val ACTION_SET_AUTOPLAY = "io.github.iamandelib.cyberjuke.SET_AUTOPLAY"

    /** The Crossfade setting: [ARG_MS], 0 (Off) or a fade's length ([CrossfadePlan.CHOICES_MS]). */
    const val ACTION_SET_CROSSFADE = "io.github.iamandelib.cyberjuke.SET_CROSSFADE"

    /** The Gapless playback setting: [ARG_ENABLED]. Off loads the next track only once it is current ([LoadAhead]). */
    const val ACTION_SET_GAPLESS = "io.github.iamandelib.cyberjuke.SET_GAPLESS"

    /** The Normalise volume setting: [ARG_ENABLED]. On, loud tracks are turned down ([PlayerGain]). */
    const val ACTION_SET_NORMALISE = "io.github.iamandelib.cyberjuke.SET_NORMALISE"

    /** The sleep timer (P1): [ARG_MINUTES] ([SleepTimer.valid]; 0 = off), or [ARG_END_OF_TRACK]. */
    const val ACTION_SET_SLEEP = "io.github.iamandelib.cyberjuke.SET_SLEEP"

    /**
     * A tap in Up next: [ARG_INDEX] (and [ARG_EXPECT]). On an autoplay item the radio continues
     * from it.
     */
    const val ACTION_SKIP_TO = "io.github.iamandelib.cyberjuke.SKIP_TO"

    /** ✕ (J2): removes the item at [ARG_INDEX] if its id is [ARG_EXPECT] (when given); the result's extras carry [ARG_REMOVAL]. */
    const val ACTION_REMOVE = "io.github.iamandelib.cyberjuke.REMOVE"

    /** Moves [ARG_FROM] to [ARG_TO] if the item at [ARG_FROM] has id [ARG_EXPECT] (when given). */
    const val ACTION_MOVE = "io.github.iamandelib.cyberjuke.MOVE"

    /** Removes every item whose id is in [ARG_IDS] (K5, sign-out); with [ARG_AUTO_ONLY], only the autoplay ones (NSFW off). */
    const val ACTION_REMOVE_IDS = "io.github.iamandelib.cyberjuke.REMOVE_IDS"

    /** Clear (QB9): removes the queued songs still to come; the result's extras carry [ARG_REMOVAL]. */
    const val ACTION_CLEAR_QUEUED = "io.github.iamandelib.cyberjuke.CLEAR_QUEUED"

    /** Undo of a removal (J2, QB9): [ARG_REMOVAL], the token REMOVE or CLEAR_QUEUED gave. */
    const val ACTION_RESTORE = "io.github.iamandelib.cyberjuke.RESTORE"

    /** The NativeTrack[] JSON. */
    const val ARG_TRACKS = "tracks"
    const val ARG_START = "startIndex"
    const val ARG_POSITION = "positionMs"
    const val ARG_LABEL = "label"
    const val ARG_MODE = "mode"
    const val ARG_KEY = "key"
    const val ARG_SEED = "seedId"
    const val ARG_ENABLED = "enabled"
    const val ARG_INDEX = "index"
    const val ARG_FROM = "from"
    const val ARG_TO = "to"
    const val ARG_EXPECT = "expectId"
    const val ARG_IDS = "ids"
    const val ARG_AUTO_ONLY = "autoOnly"

    /** A Shuffle button's start (SH1). */
    const val ARG_SHUFFLE = "shuffle"

    /** An Undo token (Long), [NativeQueue.remove]'s or [NativeQueue.clearQueued]'s. */
    const val ARG_REMOVAL = "removal"
    const val ARG_MS = "ms"
    const val ARG_MINUTES = "minutes"
    const val ARG_END_OF_TRACK = "endOfTrack"

    /** SessionResult extra: the reject code for the web (see [STALE_INDEX], [TOO_LARGE]). */
    const val RESULT_CODE = "code"

    /** SET_LIST's result: the playing song's item was kept (NativeQueue.setList), so nothing is to be prepared or refused. */
    const val RESULT_KEPT = "kept"

    /**
     * Of every command that worked: a YouTube back-off holds the song that is current now ([BackOffHold.resumeWaits]). From the
     * service's player: a MediaController hears of the change only after this result, and still has the song before.
     */
    const val RESULT_HELD = "held"

    /** The item at the index has another id than the caller saw (K2): nothing changed. */
    const val STALE_INDEX = "STALE_INDEX"

    /** Over a bridge size cap (K6, [BridgeLimits]). */
    const val TOO_LARGE = "TOO_LARGE"

    val ADD_TO_QUEUE = SessionCommand(ACTION_ADD_TO_QUEUE, Bundle.EMPTY)
    val SET_LIST = SessionCommand(ACTION_SET_LIST, Bundle.EMPTY)
    val ADD_AUTOPLAY = SessionCommand(ACTION_ADD_AUTOPLAY, Bundle.EMPTY)
    val SET_AUTOPLAY = SessionCommand(ACTION_SET_AUTOPLAY, Bundle.EMPTY)
    val SKIP_TO = SessionCommand(ACTION_SKIP_TO, Bundle.EMPTY)
    val REMOVE = SessionCommand(ACTION_REMOVE, Bundle.EMPTY)
    val MOVE = SessionCommand(ACTION_MOVE, Bundle.EMPTY)
    val REMOVE_IDS = SessionCommand(ACTION_REMOVE_IDS, Bundle.EMPTY)
    val CLEAR_QUEUED = SessionCommand(ACTION_CLEAR_QUEUED, Bundle.EMPTY)
    val RESTORE = SessionCommand(ACTION_RESTORE, Bundle.EMPTY)
    val SET_CROSSFADE = SessionCommand(ACTION_SET_CROSSFADE, Bundle.EMPTY)
    val SET_GAPLESS = SessionCommand(ACTION_SET_GAPLESS, Bundle.EMPTY)
    val SET_NORMALISE = SessionCommand(ACTION_SET_NORMALISE, Bundle.EMPTY)
    val SET_SLEEP = SessionCommand(ACTION_SET_SLEEP, Bundle.EMPTY)
    val ALL = listOf(ADD_TO_QUEUE, SET_LIST, ADD_AUTOPLAY, SET_AUTOPLAY, SKIP_TO, REMOVE, MOVE, REMOVE_IDS, CLEAR_QUEUED, RESTORE, SET_CROSSFADE, SET_GAPLESS, SET_NORMALISE, SET_SLEEP)

    /** Played autoplay items kept behind the current one, or played items of any kind on an endless queue (older ones are trimmed). */
    const val KEEP_PLAYED_AUTO = 50

    /**
     * P1: Previous goes back one only before 5 s have played (Metrolist's 5 s), else restarts the
     * song. Media3 goes back while the position is at most this (ExoPlayer.Builder.setMaxSeekToPreviousPositionMs).
     */
    const val MAX_SEEK_TO_PREVIOUS_MS = 4_999L

    /** MediaMetadata extra (Boolean) marking an item added by autoplay. */
    const val EXTRA_AUTOPLAY = "cyberjukeAutoplay"

    /** MediaMetadata extra (Boolean) marking an item queued by the user (QB1). */
    const val EXTRA_QUEUED = "cyberjukeQueued"

    /** MediaMetadata extra (Boolean) marking a queued item that played: it leaves the queue once another plays (QB4). */
    const val EXTRA_ONCE = "cyberjukeOnce"

    /** Track ids of Global (YouTube Music) tracks: `ytm:<ytId>`, as on the web side. */
    const val GLOBAL_PREFIX = "ytm:"
}

/** SKIP_TO, REMOVE and MOVE's index check, on the player's own count (the plugin's MediaController may lag it). */
internal enum class IndexCheck {
    OK, BAD, STALE;

    companion object {
        /**
         * [index] (and a move's [to]) against [count]. With [expect], the id the caller saw at [index] (K2), an index
         * past the end or holding another id is STALE: the caller's list is out of date and resyncs quietly. Without,
         * past the end is BAD.
         */
        fun of(index: Int, count: Int, expect: String?, to: Int = index, idAt: (Int) -> String): IndexCheck = when {
            index !in 0 until count || to !in 0 until count -> if (expect == null) BAD else STALE
            expect != null && idAt(index) != expect -> STALE
            else -> OK
        }
    }
}

/** Where a list came from (C2): its label, its mode ([Stations.mode]) and the page's key for it, kept for a recreated page. */
internal data class PlayContext(val label: String, val mode: String, val key: String? = null)

/**
 * Queue facts the state event carries beyond what a MediaController sees: written by
 * PlaybackService, read by JukePlayerPlugin, both on the main thread of the app process.
 */
internal object QueueInfo {
    /** The play context of the current list (C2); null before the first list. */
    @Volatile
    var context: PlayContext? = null

    /** The track autoplay follows (the started track, or the autoplay track tapped). */
    @Volatile
    var seedId: String? = null

    /**
     * The radio's next page is on its way ([RadioFeeder]): Up next says more is loading. A change tells the
     * [addFilling] listeners, as no player event carries it (a page that adds nothing changes no item).
     */
    @Volatile
    var filling = false
        set(value) {
            if (field == value) return
            field = value
            fillingListeners.forEach { it.run() }
        }

    private val fillingListeners = CopyOnWriteArraySet<Runnable>()

    fun addFilling(l: Runnable) = fillingListeners.add(l)

    fun removeFilling(l: Runnable) = fillingListeners.remove(l)

    fun interface QueueLowListener {
        /** Autoplay has [left] items to go and the web side should add more after [seedId]. */
        fun onQueueLow(left: Int, seedId: String?)
    }

    private val lowListeners = CopyOnWriteArraySet<QueueLowListener>()

    /**
     * The last "running low" not answered yet (left, seedId). The service only says it once per
     * state; if nobody was listening then (the app swiped away, the WebView reloading), the
     * plugin repeats it to the page's new `queueLow` listener, so autoplay doesn't run dry.
     */
    @Volatile
    var lastLow: Pair<Int, String?>? = null
        private set

    fun addLow(l: QueueLowListener) = lowListeners.add(l)

    fun removeLow(l: QueueLowListener) = lowListeners.remove(l)

    fun emitQueueLow(left: Int, seedId: String?) {
        lastLow = left to seedId
        lowListeners.forEach { it.onQueueLow(left, seedId) }
    }

    /** Autoplay has enough ahead again (or stopped): nothing to repeat to a new listener. */
    fun clearLow() {
        lastLow = null
    }
}
