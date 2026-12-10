package io.github.iamandelib.cyberjuke.playback

import kotlin.math.min
import kotlin.math.pow

/**
 * Normalise volume (Settings → Playback): how much a track is turned down to reach YouTube's level,
 * -14 LUFS. As InnerTune: only ever down (a factor of at most 1, on the player's volume), and, as
 * Metrolist, never by more than 15 dB. A change is in dB; null means unknown, so no change.
 */
internal object Loudness {
    private const val MAX_CUT_DB = -15f

    /** ReplayGain's reference is -18 LUFS, R128's -23 (Q7.8 integer): YouTube's is -14. */
    private const val REPLAYGAIN_TO_YOUTUBE_DB = 4f
    private const val R128_TO_YOUTUBE_DB = 9f

    fun factor(changeDb: Float?): Float =
        if (changeDb == null) 1f else min(1f, 10f.pow(changeDb.coerceAtLeast(MAX_CUT_DB) / 20f))

    /** YouTube's loudnessDb is how far the track is above -14 LUFS. */
    fun fromYouTube(loudnessDb: Float?): Float? = loudnessDb?.let { -it }

    /** A file's own tags (Vorbis comments, MP4 freeform; MP3s' ID3 tags aren't read), as key to value. */
    fun fromTags(tags: List<Pair<String, String>>): Float? {
        fun tag(name: String) = tags.firstOrNull { it.first.equals(name, ignoreCase = true) }?.second?.trim()
        tag("REPLAYGAIN_TRACK_GAIN")?.let { v ->
            return v.removeSuffix("dB").removeSuffix("db").trim().toFloatOrNull()?.plus(REPLAYGAIN_TO_YOUTUBE_DB)
        }
        return tag("R128_TRACK_GAIN")?.toIntOrNull()?.let { it / 256f + R128_TO_YOUTUBE_DB }
    }
}
