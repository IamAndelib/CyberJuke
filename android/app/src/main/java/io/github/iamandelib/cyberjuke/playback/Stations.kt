package io.github.iamandelib.cyberjuke.playback

import androidx.media3.common.Player

/**
 * When a queue wants more songs: a list's suggestions, and an endless queue's next songs (a song's
 * radio, a Signal Radio station, Home's Shuffle all play on, whatever the Autoplay setting).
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

    /**
     * The queue wants more (A1, A2), with repeat off only (R2, R3): an [endless] queue (context mode
     * "radio": a song's radio, a station, Home's Shuffle) with [AUTOPLAY_LOW] or fewer [ahead] (with
     * [reserve], below [AUTOPLAY_RESERVE]), whatever the Autoplay setting; a list with [autoplay] on and fewer than [AUTOPLAY_MIN_AHEAD]
     * suggestions ahead, from its start (web player/types.ts wantsMore, the same rule).
     */
    fun wantsMore(ahead: Int, autoAhead: Int, repeatMode: Int, endless: Boolean, autoplay: Boolean, reserve: Boolean = false): Boolean =
        repeatMode == Player.REPEAT_MODE_OFF &&
            if (endless) ahead < (if (reserve) AUTOPLAY_RESERVE else AUTOPLAY_LOW + 1) else autoplay && autoAhead < AUTOPLAY_MIN_AHEAD
}
