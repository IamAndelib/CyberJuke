package io.github.iamandelib.cyberjuke.playback

import android.view.KeyEvent
import androidx.annotation.OptIn
import androidx.media3.common.PlaybackException
import androidx.media3.common.util.StuckPlayerException
import androidx.media3.common.util.UnstableApi
import io.github.iamandelib.cyberjuke.net.BlockReason
import io.github.iamandelib.cyberjuke.net.FailureKind

/**
 * The decision part of PlaybackService's error handling, as a pure function (TrackErrorPolicyTest).
 * Only real per-video failures skip ahead; a block, a network failure, a broken extractor or a failed sound output
 * pauses on the item, because every other track would fail the same way. So does an I/O
 * failure that is not clearly the network (a reset connection, a stream that ends early) when
 * the next track would fail too: offline ([io.github.iamandelib.cyberjuke.net.NetRule]), or this track had been playing. A
 * stream refusal
 * (429, or 403 on a fresh URL) gets one fresh link first, over IPv4 when it came over IPv6 and
 * the setting is Auto. A second 429 is a block. A second 403 may be this song's alone: it is
 * skipped, and only when the next one is refused too is it a block ([Facts.otherRefused]). A
 * Jukebox MP3 fails on its own host (latex.gg), where none of YouTube's rules apply ([Facts.mp3]).
 */
@OptIn(UnstableApi::class)
internal object TrackErrorPolicy {
    /** A 403 within this long of resolving the URL is stream-token enforcement, not expiry. */
    const val FRESH_URL_MS = 2L * 60L * 1000L

    const val MAX_CONSECUTIVE_FAILURES = 5

    /**
     * Outage pauses on one item in a row (nothing played between) that still resume by
     * themselves. Room for [ResumeSchedule]'s tries within its window (six) and a couple of
     * network-callback resumes; the window ends the streak in any case.
     */
    const val MAX_OUTAGE_RESUMES = 8

    /** An unclear I/O failure this many times at the same spot of a track is the track's. */
    const val MAX_FAILURES_HERE = 2

    data class Facts(
        /** From the resolver ([ResolveException.kind]) or null for a stream (HTTP) failure. */
        val kind: FailureKind?,
        /** HTTP status of a failed stream request, if any. */
        val httpCode: Int? = null,
        /** How long ago the failing stream URL was resolved, if known. */
        val urlAgeMs: Long? = null,
        /** The failing URL is past googlevideo's own `expire` ([StreamUrls.isExpired], Y5). */
        val urlExpired: Boolean = false,
        /** The failing URL was resolved on an earlier network ([io.github.iamandelib.cyberjuke.net.NetEpoch], H1). */
        val resolvedBeforeNetworkChange: Boolean = false,
        /** The item was already re-resolved once after a 403/410. */
        val alreadyReResolved: Boolean = false,
        /** Another song was [refused] just before this one, with nothing played between: it isn't the song. */
        val otherRefused: Boolean = false,
        /** The failing stream URL is bound to an IPv6 address ([StreamUrls.boundToIpv6]). */
        val viaIpv6: Boolean = false,
        /** The IPv4 setting is Auto and not on IPv4 yet ([io.github.iamandelib.cyberjuke.net.NetPrefs.canSwitchToIpv4]). */
        val canSwitchToIpv4: Boolean = false,
        /** Extraction was skipped because a back-off is running ([BlockedException]). */
        val blocked: Boolean = false,
        /** Generic I/O failure while streaming (connection failed, timeout). */
        val ioNetwork: Boolean = false,
        /**
         * Another I/O failure with no HTTP status: unspecified, a stream that ended early, a
         * reset connection. The network, or this file: [networkOnline] and [playedThisItem] tell.
         */
        val ioOther: Boolean = false,
        /** The app is online now ([io.github.iamandelib.cyberjuke.net.NetRule]). */
        val networkOnline: Boolean = true,
        /** The last item that played is this one: its stream worked until now. */
        val playedThisItem: Boolean = false,
        /** [ioOther] failures of this item at about this position before this one ([FailureSpot]). */
        val failuresHere: Int = 0,
        val isCurrent: Boolean = true,
        val hasNext: Boolean = true,
        /** Per-video failures in a row before this one. */
        val consecutiveFailures: Int = 0,
        /** Outage pauses ([Action.Pause] with resume) in a row before this one, nothing played between. */
        val outagePauses: Int = 0,
        /** The item is a Jukebox MP3 (a latex.gg file), not a YouTube video. */
        val mp3: Boolean = false,
        /** The item is a song from a folder on the phone: no network is involved, so a failure is the file's. */
        val local: Boolean = false,
        /** The phone's sound output failed, or the player got stuck: every song would fail the same way. */
        val outputFailed: Boolean = false,
    )

    sealed class Action {
        /** A back-off is already running: pause where we are, announce nothing new. */
        object WaitBlocked : Action()

        /** Start or extend the network-wide back-off and pause where we are. */
        data class Block(val reason: BlockReason) : Action()

        /** Expired stream URL: resolve again (same itag) and resume at the same position. */
        object ReResolve : Action()

        /** Refused over IPv6 with the IPv4 setting on Auto: switch to IPv4, then [ReResolve]. */
        object SwitchToIpv4 : Action()

        /**
         * Pause on the item without skipping. [resume]: an outage, so it plays on by itself once
         * the network is back (not for a broken extractor, a failed sound output, nor an outage that keeps coming back).
         * [freshLink]: the stream's server failed, so that resume must not reuse its URL.
         * [network]: an outage (the connection failed, not the track); false for the other two.
         */
        data class Pause(val resume: Boolean, val freshLink: Boolean = false, val network: Boolean = true) : Action()

        /** Per-video failure: skip the current item (or drop an upcoming one). */
        object Skip : Action()

        /** Per-video failure on the last item: stay on it, paused. */
        object PauseAtEnd : Action()

        /** Too many per-video failures in a row: stop. */
        object Stop : Action()
    }

    fun decide(f: Facts): Action {
        // A file on the phone that can't be read (deleted, the card taken out): skip it.
        if (f.local) return perVideo(f)
        if (f.outputFailed) return Action.Pause(resume = false, network = false)
        if (f.mp3) return mp3(f)
        if (f.blocked) return Action.WaitBlocked
        f.kind?.blockReason?.let { return Action.Block(it) }
        when (f.kind) {
            FailureKind.NETWORK -> return outage(f)
            FailureKind.BROKEN -> return Action.Pause(resume = false, network = false)
            else -> Unit
        }
        f.httpCode?.let { code ->
            val fresh403 = fresh403(f)
            when {
                // A refusal (429, or a 403 on a fresh link) over IPv6: try IPv4 first.
                (code == 429 || fresh403) && f.viaIpv6 && f.canSwitchToIpv4 && !f.alreadyReResolved -> return Action.SwitchToIpv4
                // One fresh link first: the extraction itself tells whether we're blocked.
                code == 429 && !f.alreadyReResolved -> return Action.ReResolve
                code == 429 -> return Action.Block(BlockReason.RATE_LIMIT)
                // An expired URL, or one bound to the old network's IP, is no sign of a block: a
                // fresh link, even a second time (the network changed again meanwhile).
                (code == 403 || code == 410) && (stale(f) || !f.alreadyReResolved) -> return Action.ReResolve
                fresh403 && f.otherRefused -> return Action.Block(BlockReason.STREAM_FORBIDDEN)
                code >= 500 -> return outage(f, freshLink = true)
                else -> Unit
            }
        }
        if (f.kind == null && f.httpCode == null) {
            if (f.ioNetwork) return outage(f)
            // Not clearly the network: an outage only when the next track would fail too. Then a
            // good track is not skipped, and a flapping link doesn't stop playback.
            // But the same failure at the same spot again is the file (broken at that point):
            // skip it rather than loop on it.
            if (f.ioOther && (!f.networkOnline || f.playedThisItem) && f.failuresHere + 1 < MAX_FAILURES_HERE) {
                return outage(f)
            }
        }
        return perVideo(f)
    }

    /**
     * [Facts.outputFailed] from the player's [errorCode] and, of a player that got [stuck] (Media3's
     * StuckPlayerDetector), how: one playing on past the song's declared end is that song's fault.
     */
    fun outputFailed(errorCode: Int, stuck: Int?): Boolean =
        errorCode in PlaybackException.ERROR_CODE_AUDIO_TRACK_INIT_FAILED..PlaybackException.ERROR_CODE_AUDIO_TRACK_OFFLOAD_INIT_FAILED ||
            (stuck != null && stuck != StuckPlayerException.STUCK_PLAYING_NOT_ENDING)

    /** A 403 on a URL from an earlier network or past its own expire is no refusal: it is bound to the old IP, or simply too old. */
    private fun stale(f: Facts) = f.urlExpired || f.resolvedBeforeNetworkChange

    private fun fresh403(f: Facts) = f.httpCode == 403 && !stale(f) && f.urlAgeMs != null && f.urlAgeMs < FRESH_URL_MS

    /** YouTube refuses this song's links, fresh ones too ([Facts.otherRefused] for the next song). */
    fun refused(f: Facts): Boolean = fresh403(f) && f.alreadyReResolved && !f.mp3 && !f.local

    /**
     * Whether [f] is decided by the unclear I/O failure, so it counts at its spot
     * ([FailureSpot], [Facts.failuresHere]): not a resolver, HTTP or plain connection failure.
     */
    fun countsAtSpot(f: Facts): Boolean = f.ioOther && f.kind == null && f.httpCode == null && !f.ioNetwork && !f.blocked

    /**
     * After [action], the failed item keeps its format when it loads again from its start: it
     * is paused on, it is the current one and it was playing ([played], or a position past 0).
     */
    fun keepsFormat(action: Action, isCurrent: Boolean, played: Boolean, positionMs: Long): Boolean {
        val pausedOn = action is Action.Pause || action is Action.Block || action == Action.WaitBlocked
        return pausedOn && isCurrent && (played || positionMs > 0L)
    }

    /**
     * A Jukebox MP3: no back-off, fresh link or IPv4 switch (they are about YouTube), and its
     * host failing says nothing about the next track, which is most likely on YouTube. So an
     * outage only when the device has no network, or a connection that drops while this file was
     * playing (an unclear failure once at its spot, as for a video); anything else (an HTTP
     * error, latex.gg not answering, the file gone) is this track's: skip it.
     */
    private fun mp3(f: Facts): Action {
        if (f.httpCode == null && (f.ioNetwork || f.ioOther)) {
            if (!f.networkOnline) return outage(f)
            if (f.playedThisItem && f.failuresHere + 1 < MAX_FAILURES_HERE) return outage(f)
        }
        return perVideo(f)
    }

    private fun outage(f: Facts, freshLink: Boolean = false) =
        Action.Pause(resume = f.outagePauses + 1 < MAX_OUTAGE_RESUMES, freshLink = freshLink)

    /** Skip, PauseAtEnd or Stop: what a real per-video failure does. */
    fun perVideo(f: Facts): Action = when {
        f.consecutiveFailures + 1 >= MAX_CONSECUTIVE_FAILURES -> Action.Stop
        !f.isCurrent || f.hasNext -> Action.Skip
        else -> Action.PauseAtEnd
    }
}

/**
 * What a YouTube back-off holds back, as pure rules (TrackErrorPolicyTest). A song that asks
 * nothing of YouTube plays through it ([playsOn]), so nothing about it waits for one.
 */
internal object BackOffHold {
    /** It isn't YouTube's ([ownFile]: a Jukebox MP3, a local song), or it is a liked song [saved] whole on the phone. */
    fun playsOn(ownFile: Boolean, audioId: String?, saved: Set<String>): Boolean = ownFile || audioId in saved

    /** A resume of the current item (after an outage or the back-off) waits for the back-off to end. */
    fun resumeWaits(blocked: Boolean, currentPlaysOn: Boolean): Boolean = blocked && !currentPlaysOn

    /**
     * A pause is the user's, so nothing resumes later; during a back-off a pause on a song it holds
     * is a refused play (the plugin made it one) and keeps its resume.
     */
    fun pauseIsUsers(blocked: Boolean, currentPlaysOn: Boolean): Boolean = !blocked || currentPlaysOn

    /** Playing again: a pending resume is spent (an outage's, or one a song played through a back-off). */
    fun playingSpendsResume(waitingForNetwork: Boolean, blocked: Boolean, currentPlaysOn: Boolean): Boolean =
        waitingForNetwork || (blocked && currentPlaysOn)

    /**
     * A media key that calls a pending resume off: pause and stop, and a headset's play/pause
     * while an outage waits, since the app shows Pause then (a play/pause key would play now).
     * The notification shows Play then, so its button still plays.
     */
    fun keyStopsWait(keyCode: Int, waitingForNetwork: Boolean, fromNotification: Boolean): Boolean = when (keyCode) {
        KeyEvent.KEYCODE_MEDIA_PAUSE, KeyEvent.KEYCODE_MEDIA_STOP -> true
        KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_HEADSETHOOK -> waitingForNetwork && !fromNotification
        else -> false
    }
}

/**
 * Counts unclear I/O failures of one item at about one position ([TrackErrorPolicy.Facts.failuresHere]).
 * Reaching READY again doesn't reset it (a resume plays the buffer up to the same bad spot); a
 * new item, or a failure more than [NEAR_MS] away from the last one, starts over. Pure
 * (TrackErrorPolicyTest). Main thread.
 */
internal class FailureSpot {
    private var id: String? = null
    private var positionMs = 0L
    private var count = 0

    /** An unclear I/O failure of [id] at [positionMs]. Returns how many came before it at this spot. */
    fun onFailure(id: String, positionMs: Long): Int {
        if (id != this.id || kotlin.math.abs(positionMs - this.positionMs) > NEAR_MS) {
            this.id = id
            count = 0
        }
        this.positionMs = positionMs
        return count++
    }

    /** Another item plays. */
    fun clear() {
        id = null
        count = 0
    }

    companion object {
        /** Failures this close to each other are at the same spot. */
        const val NEAR_MS = 30_000L
    }
}
