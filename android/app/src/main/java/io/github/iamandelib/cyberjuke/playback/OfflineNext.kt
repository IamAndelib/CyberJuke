package io.github.iamandelib.cyberjuke.playback

import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.Timeline

/**
 * Offline, a move forward goes to the next song that plays there: the very next one when it is loaded
 * to its end, else the next saved on the phone (the web's offline guard allows Next on the same rule).
 * Like the players that keep downloads apart, but where they stop at a song that isn't saved, this goes
 * on to one that is.
 */
internal object OfflineNext {
    /**
     * The first item after [from], in the order [next] gives (the timeline's: shuffle and repeat
     * all included, -1 = C.INDEX_UNSET at the end), that is [playable]; null when none is within
     * [count] steps or before the order comes back to [from].
     */
    fun target(from: Int, count: Int, next: (Int) -> Int, playable: (Int) -> Boolean): Int? {
        var i = from
        repeat(count) {
            i = next(i)
            if (i < 0 || i == from) return null
            if (playable(i)) return i
        }
        return null
    }

    /**
     * Whether offline Next lands on an item: [saved] on the phone (or local), and not a played queued song ([once]): the
     * one that just ended, before the queue hears of it, which leaves the queue then (QB4). Player.offlineNext and the
     * tests' rig both ask it.
     */
    fun lands(saved: Boolean, once: Boolean): Boolean = saved && !once

    /**
     * Whether the next song is loaded to its end, so it plays with no network: what is loaded past the position
     * ([loadedMs], this song's rest and on) covers what is left of this one ([leftMs]) and the whole next one ([nextMs], -1
     * when not known: not loaded yet).
     */
    fun nextLoaded(loadedMs: Long, leftMs: Long, nextMs: Long): Boolean = nextMs > 0L && loadedMs + ROUNDING_MS >= leftMs + nextMs

    private const val ROUNDING_MS = 100L

    /**
     * Where Next goes: null for the player's own move ([online], or the next song is [loaded] to its end), else the next
     * [saved] song, or with none C.INDEX_UNSET: it stays, rather than leave a playing song for one that can't load.
     */
    fun next(online: Boolean, loaded: Boolean, saved: () -> Int?): Int? = if (online || loaded) null else saved() ?: C.INDEX_UNSET

    /**
     * The song at [failed] is behind the player, which is on [now] already. Not the [next] one: loading the current one
     * again would only meet that one's error again, over and over until its turn.
     */
    fun behind(failed: Int, now: Int, next: Int): Boolean = failed != now && failed != next

    /**
     * Whether a song plays as things are: offline only a [saved] (or local) one; online any, but during a back-off
     * ([blocked]) only one that plays through it ([playsOn], [BackOffHold]).
     */
    fun playsNow(online: Boolean, blocked: Boolean, saved: Boolean, playsOn: Boolean): Boolean =
        if (online) !blocked || playsOn else saved

    /**
     * A transition by a song's end ([auto]) offline ([online] false) onto a song that can't play there ([playable]
     * false): the item to seek on to ([next]), else null. The caller then skips this transition's work, the queue's
     * too, and the seek's own transition does it: a queued song skipped stays queued (QB4).
     */
    fun skipOnArrival(auto: Boolean, online: Boolean, playable: Boolean, next: () -> Int?): Int? =
        if (auto && !online && !playable) next() else null
}

/**
 * Offline, the item a move forward from [from] goes to: the next liked song saved whole
 * ([AudioCache.savedLiked]), in play order, where Repeat one is as off (as Next). Null online,
 * or when no saved song is ahead: then the move is the player's own. A queued song that played
 * ([QueueCommands.EXTRA_ONCE]) is passed over: it leaves the queue (QB4).
 */
internal fun Player.offlineNext(from: Int = currentMediaItemIndex): Int? {
    val t = currentTimeline
    if (AudioCache.online || from < 0 || from >= t.windowCount) return null
    val saved = AudioCache.savedLiked
    val mode = if (repeatMode == Player.REPEAT_MODE_ONE) Player.REPEAT_MODE_OFF else repeatMode
    return OfflineNext.target(
        from,
        mediaItemCount,
        { t.getNextWindowIndex(it, mode, shuffleModeEnabled) },
        { OfflineNext.lands(savedAt(it, saved), getMediaItemAt(it).mediaMetadata.extras?.getBoolean(QueueCommands.EXTRA_ONCE, false) == true) },
    )
}

/** The next item (Repeat one as off) is loaded to its end ([OfflineNext.nextLoaded]). */
internal fun Player.nextLoaded(): Boolean {
    // Under Repeat one what is loaded ahead is this song again.
    if (repeatMode == Player.REPEAT_MODE_ONE || duration == C.TIME_UNSET) return false
    return OfflineNext.nextLoaded(totalBufferedDuration, duration - currentPosition, durationOf(this, nextMediaItemIndex, Timeline.Window()))
}

/** The current item is loaded to its end: it plays with no network. */
internal fun Player.currentLoaded(): Boolean = duration != C.TIME_UNSET && duration > 0L && bufferedPosition >= duration

/** Item [index] plays now: online any, offline a saved one ([savedAt]). Previous goes only to such a song (previousTarget). */
internal fun Player.playsNow(index: Int): Boolean = AudioCache.online || savedAt(index)

/** Item [index] plays offline: a saved liked song, or a song from a folder on the phone, which always plays. */
internal fun Player.savedAt(index: Int, saved: Set<String> = AudioCache.savedLiked): Boolean =
    getMediaItemAt(index).let { m -> JukeUris.isLocal(m) || JukeUris.audioIdOf(m) in saved }
