package io.github.iamandelib.cyberjuke.playback

import androidx.media3.common.Player

/**
 * When a queue wants more songs: a list's suggestions, and an endless queue's next songs (a Signal
 * Radio station and Home's Shuffle play on whatever the Autoplay setting, a song's radio only while it is on, D28).
 * Pure: no Android classes, Media3's repeat constants only (inlined), so JVM tests load it (QueueInfoTest).
 */
internal object Stations {
    /** A2: an endless queue loads more with this many items or fewer after the playing one (InnerTune). */
    const val AUTOPLAY_LOW = 5

    /** A1: a list with Autoplay on loads more suggestions once fewer than this are ahead. */
    const val AUTOPLAY_MIN_AHEAD = 10

    /**
     * Going to the background, the page tops an endless queue up to this many ahead (web
     * AUTOPLAY_RESERVE): its Jukebox songs come from the page, which Android may close meanwhile.
     */
    const val AUTOPLAY_RESERVE = 50

    /** A context mode from the page or a saved session: "radio" (a station, Home's Shuffle), "song" (a song's radio, D28), else "list". */
    fun mode(mode: String?): String = mode?.takeIf { it == "radio" || it == "song" } ?: "list"

    /** What turning Autoplay off drops: a list's suggestions (A3), a song's radio's similar songs (D28), nothing of a station or Home's Shuffle. */
    enum class AutoplayOffDrop { NONE, AUTO, LIST }

    /** What turning Autoplay off drops in a queue of context [mode] (web player/types.ts dropOnAutoplayOff, the same rule). */
    fun dropOnAutoplayOff(mode: String?): AutoplayOffDrop = when (mode) {
        "radio" -> AutoplayOffDrop.NONE
        "song" -> AutoplayOffDrop.LIST
        else -> AutoplayOffDrop.AUTO
    }

    /** S2: an endless queue ([mode] "radio" or "song"): its songs are list songs, and Repeat goes off, one, off (R1). */
    fun endless(mode: String?): Boolean = mode == "radio" || mode == "song"

    /**
     * The queue wants more (A1, A2), with repeat off only (R2, R3): a station or Home's Shuffle ([mode]
     * "radio") with [AUTOPLAY_LOW] or fewer [ahead] (with [reserve], below [AUTOPLAY_RESERVE]), whatever the
     * Autoplay setting, and a song's radio ("song") the same while [autoplay] is on (D28); a list with [autoplay]
     * on and fewer than [AUTOPLAY_MIN_AHEAD] suggestions ahead, from its start (web player/types.ts wantsMore, the same rule).
     */
    fun wantsMore(ahead: Int, autoAhead: Int, repeatMode: Int, mode: String?, autoplay: Boolean, reserve: Boolean = false): Boolean =
        repeatMode == Player.REPEAT_MODE_OFF &&
            if (mode == "radio" || (mode == "song" && autoplay)) ahead < (if (reserve) AUTOPLAY_RESERVE else AUTOPLAY_LOW + 1) else autoplay && autoAhead < AUTOPLAY_MIN_AHEAD
}
