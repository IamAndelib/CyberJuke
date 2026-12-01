package io.github.iamandelib.cyberjuke.playback

import androidx.media3.common.Player

/**
 * Offline, a move forward goes to the next song saved on the phone (the web's offline guard
 * allows Next on the same rule). Like the players that keep downloads apart, but where they stop
 * at a song that isn't saved, this goes on to one that is.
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
     * Whether offline Next lands on an item: [saved] on the phone (or local), and not a played queued song ([once])
     * past repeat all's wrap ([wrapped]: an item before the one Next starts from), which the wrap leaves out (QB4).
     * Before the wrap it plays again. Player.offlineNext and the tests' rig both ask it.
     */
    fun lands(saved: Boolean, once: Boolean, wrapped: Boolean): Boolean = saved && !(once && wrapped)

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
 * ([QueueCommands.EXTRA_ONCE]) is passed over past repeat all's wrap, which leaves it out (QB4).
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
        { OfflineNext.lands(savedAt(it, saved), getMediaItemAt(it).mediaMetadata.extras?.getBoolean(QueueCommands.EXTRA_ONCE, false) == true, it < from) },
    )
}

/** Item [index] plays now: online any, offline a saved one ([savedAt]). Previous goes only to such a song (previousTarget). */
internal fun Player.playsNow(index: Int): Boolean = AudioCache.online || savedAt(index)

/** Item [index] plays offline: a saved liked song, or a song from a folder on the phone, which always plays. */
internal fun Player.savedAt(index: Int, saved: Set<String> = AudioCache.savedLiked): Boolean =
    getMediaItemAt(index).let { m -> JukeUris.isLocal(m) || JukeUris.audioIdOf(m) in saved }
