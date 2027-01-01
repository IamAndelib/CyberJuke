package io.github.iamandelib.cyberjuke.bridge

import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.util.Util
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import io.github.iamandelib.cyberjuke.net.NetBlock
import io.github.iamandelib.cyberjuke.playback.AudioCache
import io.github.iamandelib.cyberjuke.playback.MusicQueue
import io.github.iamandelib.cyberjuke.playback.QueueInfo
import io.github.iamandelib.cyberjuke.playback.SleepInfo
import io.github.iamandelib.cyberjuke.playback.kindOf
import io.github.iamandelib.cyberjuke.playback.nextLoaded
import org.json.JSONObject

/**
 * The JukePlayer `state` event (NativeState in the TS contract) from a player: position,
 * the list with each entry's kind ([putQueue]), and Up next with each entry's kind (l = a list song, q = queued by
 * you, a = autoplay) and index in the list (K1). The list order is the play order (NativeQueue). Main thread only
 * (the player's).
 */
internal object StateEncoder {
    /** Up next lists at most this many entries. */
    const val MAX_UP_NEXT = 50

    fun queueIdsOf(c: Player): List<String> {
        val count = c.mediaItemCount
        val ids = ArrayList<String>(count)
        for (i in 0 until count) ids.add(c.getMediaItemAt(i).mediaId)
        return ids
    }

    /** The state; [queueIds] null sends `queueIdsUnchanged: true` instead of the list. */
    fun encode(c: Player, queueIds: List<String>?): JSObject {
        val count = c.mediaItemCount
        val index = if (count == 0) -1 else c.currentMediaItemIndex
        val upNext = ArrayList<String>()
        val upNextIndex = JSArray()
        val kinds = StringBuilder()
        // To the end of the list, whatever the repeat mode, as the web Queue's upNext.
        for (i in index + 1 until minOf(count, index + 1 + MAX_UP_NEXT)) {
            val item = c.getMediaItemAt(i)
            upNext.add(item.mediaId)
            upNextIndex.put(i)
            kinds.append(LETTERS.getValue(kindOf(item)))
        }

        // Not loaded yet (a restored session): the length it had when it was saved.
        val duration = c.duration.takeIf { it != C.TIME_UNSET && it > 0L }
            ?: c.currentMediaItem?.mediaMetadata?.durationMs ?: 0L
        val state = JSObject()
        // Playing or about to, by Media3's own play/pause button rule: also while it loads
        // (isBuffering), not on a call or at the end. The page's button shows Pause then.
        state.put("isPlaying", !Util.shouldShowPlayButton(c))
        state.put("isBuffering", c.playbackState == Player.STATE_BUFFERING)
        state.put("index", index)
        state.put("trackId", if (index >= 0) c.currentMediaItem?.mediaId ?: JSONObject.NULL else JSONObject.NULL)
        state.put("positionMs", if (index >= 0) c.currentPosition.coerceAtLeast(0L) else 0L)
        state.put("durationMs", duration.coerceAtLeast(0L))
        // None for a restored session not loaded yet: offline, an unsaved one then can't resume.
        state.put("bufferedAheadMs", if (index >= 0) StateEvents.bufferedAheadMs(c.bufferedPosition, c.currentPosition) else 0L)
        // Offline, Next may go to it though it isn't saved.
        state.put("nextLoaded", c.nextLoaded())
        state.put("shuffle", c.shuffleModeEnabled)
        state.put(
            "repeat",
            when (c.repeatMode) {
                Player.REPEAT_MODE_ONE -> "one"
                Player.REPEAT_MODE_ALL -> "all"
                else -> "off"
            },
        )
        if (queueIds != null) {
            state.put("queueIds", JSArray(queueIds))
        } else {
            state.put("queueIdsUnchanged", true)
        }
        state.put("upNextIds", JSArray(upNext))
        state.put("upNextKinds", kinds.toString())
        state.put("upNextIndex", upNextIndex)
        putQueue(state, count, QueueInfo.filling) { kindOf(c.getMediaItemAt(it)) }
        val ctx = QueueInfo.context
        if (ctx != null && count > 0) {
            val o = JSObject()
            o.put("label", ctx.label)
            o.put("mode", ctx.mode)
            ctx.key?.let { o.put("key", it) }
            state.put("context", o)
        } else {
            state.put("context", JSONObject.NULL)
        }
        state.put("seedId", (if (count > 0) QueueInfo.seedId else null) ?: JSONObject.NULL)
        state.put("currentAuto", index >= 0 && c.currentMediaItem?.let(::kindOf) == MusicQueue.Kind.AUTO)
        // The music waits for the carrier: an outage paused it (it resumes by itself once the
        // network is back), or it stalled with the network gone (WaitingRule).
        state.put(
            "waitingForNetwork",
            WaitingRule.waiting(
                count = count,
                isPlaying = c.isPlaying,
                playWhenReady = c.playWhenReady,
                buffering = c.playbackState == Player.STATE_BUFFERING,
                outagePause = NetBlock.waitingForNetwork(),
                online = AudioCache.online,
            ),
        )
        putSleep(state, SleepInfo.leftMs(SystemClock.elapsedRealtime()), SleepInfo.endOfTrack)
        return state
    }

    /** The sleep timer (P1): `sleepMs`, what's left of its minutes (null when none), and `sleepEndOfTrack`. */
    fun putSleep(state: JSONObject, leftMs: Long?, endOfTrack: Boolean) {
        state.put("sleepMs", leftMs ?: JSONObject.NULL)
        state.put("sleepEndOfTrack", endOfTrack)
    }

    /**
     * `queueKinds`, one letter per entry of the [count] in the list, by [kindAt]: l = a list song, q = queued by you,
     * o = a queued one playing (it leaves the queue once another plays: a queued track as in Spotify),
     * a = autoplay; and `filling`: more is on its
     * way (the radio's next page).
     */
    fun putQueue(state: JSONObject, count: Int, filling: Boolean, kindAt: (Int) -> MusicQueue.Kind) {
        state.put("queueKinds", String(CharArray(count) { LETTERS.getValue(kindAt(it)) }))
        state.put("filling", filling)
    }

    private val LETTERS = mapOf(MusicQueue.Kind.LIST to 'l', MusicQueue.Kind.QUEUED to 'q', MusicQueue.Kind.ONCE to 'o', MusicQueue.Kind.AUTO to 'a')
}
