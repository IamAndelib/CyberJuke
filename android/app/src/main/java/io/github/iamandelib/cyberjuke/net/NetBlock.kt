package io.github.iamandelib.cyberjuke.net

import java.io.IOException
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicReference

/**
 * Why YouTube is refusing us. The names are the `reason` of the JukePlayer `blocked` event.
 * - BOT_CHECK: "Sign in to confirm you're not a bot" (or a reCAPTCHA page).
 * - RATE_LIMIT: HTTP 429 or a page with a 403 (or "content isn't available, try again later").
 * - STREAM_FORBIDDEN: HTTP 403 on stream URLs we had only just resolved, two songs in a row.
 */
internal enum class BlockReason { BOT_CHECK, RATE_LIMIT, STREAM_FORBIDDEN }

/**
 * Which features a back-off stops. YouTube judges its player and its music pages separately,
 * so a refused search must not stop the music:
 * - PLAYBACK: resolving streams. A playback block also stops MUSIC (the same IP is flagged).
 * - MUSIC: search, artist pages, playlists, radio and the lyrics' YouTube fallback.
 * - BACKGROUND: what nobody waits for (saving liked songs, a song's loudness). A limit it meets holds only itself,
 *   without a word; a playback block stops it too.
 */
internal enum class Surface { PLAYBACK, MUSIC, BACKGROUND }

/** Extraction is paused by [NetBlock]; thrown instead of making a request. Never retried. */
internal class BlockedException(
    val until: Long,
    val reason: BlockReason,
    val surface: Surface = Surface.PLAYBACK,
) : IOException("BLOCKED: YouTube back-off until $until ($reason, $surface)")

/**
 * One surface's YouTube back-off (Y1). A bot check or rate limit is a property of our IP, not
 * of the track, so nothing is requested for a while instead of skipping ahead (which would fire
 * more requests from an already flagged IP).
 *
 * Ladder ([LADDER_MS]): 30 seconds, 1, 3, then 8 minutes. A trip while a back-off is running does not escalate (a
 * prefetch and the playing item failing together count once); the first trip after one has run
 * out does, unless the ladder relaxed meanwhile: one step per [DECAY_MS] since the last back-off
 * ended. [success] (YouTube answered) ends the "unproven" state but keeps the ladder, so a
 * network that is let through once and refused again does not start over at the bottom.
 * [reset] lifts a running back-off at once (new network, IPv4 setting changed, "Try now").
 *
 * Pure: the clock is passed in, so the state machine is unit-tested (NetBlockTest). Thread-safe.
 */
internal class BlockState(private val ladderMs: LongArray = LADDER_MS) {
    data class Snapshot(val until: Long, val reason: BlockReason?, val level: Int)

    private var level = 0          // steps up the ladder; 0 = at the bottom
    private var until = 0L         // the end of the last back-off (in the past once it ran out)
    private var reason: BlockReason? = null
    private var unproven = false   // tripped, and nothing succeeded since

    /** Never longer than the top of the ladder: a back-off that looks longer began before the phone's clock was put back, and is over. */
    private fun running(now: Long): Boolean = now < until && until - now <= ladderMs.last()

    /** Tests only. */
    @Synchronized
    fun snapshot(): Snapshot = Snapshot(until, reason, level)

    @Synchronized
    fun isBlocked(now: Long): Boolean = running(now)

    /** Blocked, or the back-off ran out but nothing has succeeded since (no prefetching then). */
    @Synchronized
    fun isQuiet(now: Long): Boolean = running(now) || unproven

    /** The active back-off end (epoch ms) and reason, or (0, null) when not blocked. */
    @Synchronized
    fun active(now: Long): Pair<Long, BlockReason?> = if (running(now)) until to reason else 0L to null

    /**
     * Records a block. Returns the new `until` when a back-off started (the caller announces
     * it), or null when one was already running and nothing changed.
     */
    @Synchronized
    fun trip(reason: BlockReason, now: Long): Long? {
        if (running(now)) return null
        if (level > 0 && until > 0L) {
            level = maxOf(0, level - ((now - until) / DECAY_MS).toInt().coerceAtLeast(0))
        }
        until = now + ladderMs[level]
        level = minOf(level + 1, ladderMs.size - 1)
        this.reason = reason
        unproven = true
        return until
    }

    /** YouTube answered. Returns true if that ends an unproven state (the caller announces it). */
    @Synchronized
    fun success(now: Long): Boolean {
        if (running(now)) return false
        if (!unproven) return false
        unproven = false
        return true
    }

    /**
     * Lifts a running back-off now. [keepLevel] false (a new network, so a new IP) also starts
     * the ladder over. Returns true if a back-off was running (the caller announces the end).
     */
    @Synchronized
    fun reset(now: Long, keepLevel: Boolean): Boolean {
        val was = running(now)
        if (was) until = now
        if (!keepLevel) level = 0
        return was
    }

    /** Tests only: back to the initial state. */
    @Synchronized
    fun clear() {
        level = 0
        until = 0L
        reason = null
        unproven = false
    }

    companion object {
        /**
         * Someone waits for it: short, and the longest ends well within [NetBlock.RESUME_WINDOW_MS], so the music
         * always comes back by itself, as the message says.
         */
        val LADDER_MS = longArrayOf(30_000L, 60_000L, 3 * 60_000L, 8 * 60_000L)

        /** Nobody waits for it ([Surface.BACKGROUND]). */
        val BACKGROUND_LADDER_MS = longArrayOf(60_000L, 3 * 60_000L, 10 * 60_000L, 30 * 60_000L)

        /** The ladder relaxes one step per this long without a block. */
        const val DECAY_MS = 30L * 60_000L
    }
}

/**
 * Process-wide back-offs, one per [Surface], plus the playback listeners (the JukePlayer plugin
 * turns them into events, PlaybackService resumes after one).
 */
internal object NetBlock {
    interface Listener {
        fun onBlocked(until: Long, reason: BlockReason)
        fun onUnblocked()

        /** Playback should start once the back-off ends ([wantResume]; any thread). */
        fun onResumeWanted() {}

        /** It no longer should ([cancelResume]; any thread). */
        fun onResumeCancelled() {}

        /** [waitingForNetwork] changed (any thread). */
        fun onWaitingChanged(waiting: Boolean) {}
    }

    /** The last limit YouTube put on us, for the Settings diagnostics line. */
    data class LastLimit(val at: Long, val reason: BlockReason, val surface: Surface)

    private val playback = BlockState()
    private val music = BlockState()
    private val background = BlockState(BlockState.BACKGROUND_LADDER_MS)
    private val listeners = CopyOnWriteArraySet<Listener>()

    @Volatile
    var lastLimit: LastLimit? = null
        private set

    /** Overridable clock for tests. */
    @Volatile
    var clock: () -> Long = { System.currentTimeMillis() }

    /**
     * Playback should start again by itself once the back-off ends or the network is back,
     * until [until]; [outage]: an outage's resume (the network), not a back-off's.
     */
    private data class Resume(val until: Long, val outage: Boolean)

    /** The pending resume, or null: one reference, so the deadline and its kind change together (three threads write it). */
    private val resume = AtomicReference<Resume?>(null)

    /**
     * Auto-resume only within this long of playback being interrupted: no surprise music much
     * later, and inside the 10 minutes Media3 keeps a paused service in the foreground (after
     * that, Android 12+ may refuse to restart playback from the background).
     */
    const val RESUME_WINDOW_MS = 9L * 60_000L

    private fun state(s: Surface) = when (s) {
        Surface.PLAYBACK -> playback
        Surface.MUSIC -> music
        Surface.BACKGROUND -> background
    }

    fun add(l: Listener) = listeners.add(l)
    fun remove(l: Listener) = listeners.remove(l)

    /** The others also see a playback block (the same IP is flagged). */
    fun isBlocked(surface: Surface = Surface.PLAYBACK): Boolean = active(surface).second != null

    /** See [BlockState.isQuiet]. BACKGROUND's own back-off is over once it ran out: nothing else would prove it is. */
    fun isQuiet(surface: Surface = Surface.PLAYBACK): Boolean = playback.isQuiet(clock()) || isBlocked(surface)

    /** The back-off in force for [surface] (a playback one first), or (0, null). */
    fun active(surface: Surface = Surface.PLAYBACK): Pair<Long, BlockReason?> {
        val now = clock()
        val p = playback.active(now)
        return if (p.second != null) p else state(surface).active(now)
    }

    /** Throws [BlockedException] while a back-off for [surface] is running. */
    fun check(surface: Surface = Surface.PLAYBACK) {
        for (s in setOf(Surface.PLAYBACK, surface)) {
            val (until, reason) = state(s).active(clock())
            if (reason != null) throw BlockedException(until, reason, s)
        }
    }

    /** See [BlockState.trip]; listeners hear about a new playback back-off only. */
    fun trip(reason: BlockReason, surface: Surface = Surface.PLAYBACK) {
        val now = clock()
        val until = state(surface).trip(reason, now) ?: return
        lastLimit = LastLimit(now, reason, surface)
        if (surface == Surface.PLAYBACK) listeners.forEach { it.onBlocked(until, reason) }
    }

    /**
     * A YouTube request on [surface] succeeded. Ends the unproven state unless a back-off is
     * running (a request that started before the trip proves nothing about now).
     */
    fun requestSucceeded(surface: Surface = Surface.PLAYBACK) {
        if (state(surface).success(clock()) && surface == Surface.PLAYBACK) {
            listeners.forEach { it.onUnblocked() }
        }
    }

    /**
     * Lifts every back-off now: the network or the IPv4 setting changed ([keepLevel] false), or
     * the user asked to try again. Listeners hear the end of a playback back-off.
     */
    fun reset(keepLevel: Boolean) {
        val now = clock()
        music.reset(now, keepLevel)
        background.reset(now, keepLevel)
        if (playback.reset(now, keepLevel)) listeners.forEach { it.onUnblocked() }
    }

    /**
     * Playback was playing (or asked to) when a back-off stopped it: resume once it ends.
     * [outage]: an outage stopped it instead, so it resumes once the network is back.
     */
    fun wantResume(outage: Boolean = false) {
        val before = waitingForNetwork()
        resume.set(Resume(clock() + RESUME_WINDOW_MS, outage))
        listeners.forEach { it.onResumeWanted() }
        waitingChanged(before)
    }

    /** The user paused or stopped: no resume. */
    fun cancelResume() {
        val before = waitingForNetwork()
        if (resume.getAndSet(null) != null) listeners.forEach { it.onResumeCancelled() }
        waitingChanged(before)
    }

    /** True once if playback should resume now (and clears it); false if too late or not wanted. */
    fun takeResume(): Boolean {
        val before = waitingForNetwork()
        val wanted = resume.getAndSet(null)
        waitingChanged(before)
        return wanted != null && clock() <= wanted.until
    }

    fun resumePending(): Boolean = resume.get().let { it != null && clock() <= it.until }

    /** An outage paused playback and it resumes once the network is back (the `state` event's `waitingForNetwork`). */
    fun waitingForNetwork(): Boolean = resume.get().let { it != null && it.outage && clock() <= it.until }

    private fun waitingChanged(before: Boolean) {
        val now = waitingForNetwork()
        if (now != before) listeners.forEach { it.onWaitingChanged(now) }
    }

    /** Tests only. */
    internal fun resetForTest() {
        playback.clear()
        music.clear()
        background.clear()
        listeners.clear()
        lastLimit = null
        resume.set(null)
        clock = { System.currentTimeMillis() }
    }
}
