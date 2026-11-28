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
     * The queue wants more (A1, A2), with repeat off only (R2, R3): an [endless] queue (context mode
     * "radio": a song's radio, a station, Home's Shuffle) with [AUTOPLAY_LOW] or fewer [ahead],
     * whatever the Autoplay setting; a list with [autoplay] on and fewer than [AUTOPLAY_MIN_AHEAD]
     * suggestions ahead, from its start (web player/types.ts wantsMore, the same rule).
     */
    fun wantsMore(ahead: Int, autoAhead: Int, repeatMode: Int, endless: Boolean, autoplay: Boolean): Boolean =
        repeatMode == Player.REPEAT_MODE_OFF && if (endless) ahead <= AUTOPLAY_LOW else autoplay && autoAhead < AUTOPLAY_MIN_AHEAD
}
