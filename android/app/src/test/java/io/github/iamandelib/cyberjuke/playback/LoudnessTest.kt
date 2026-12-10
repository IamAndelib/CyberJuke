package io.github.iamandelib.cyberjuke.playback

import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.cache.ContentMetadataMutations
import androidx.media3.datasource.cache.DefaultContentMetadata
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LoudnessTest {
    @Test
    fun theChangeBecomesAVolumeFactor() {
        assertEquals(1f, Loudness.factor(null), 0f)
        assertEquals(0.5f, Loudness.factor(-6.02f), 0.01f)
    }

    @Test
    fun neverRaises() {
        assertEquals(1f, Loudness.factor(3f), 0f)
        assertEquals(1f, Loudness.factor(Loudness.fromYouTube(-4f)), 0f)
    }

    @Test
    fun aCutStopsAt15Db() {
        // Metrolist's floor: a wrong value can't nearly mute a track.
        assertEquals(Loudness.factor(-15f), Loudness.factor(-30f), 0f)
        assertEquals(0.178f, Loudness.factor(-30f), 0.01f)
    }

    @Test
    fun youTubesValueIsHowFarAboveItsLevel() {
        assertEquals(-5.71f, Loudness.fromYouTube(5.71f)!!, 0.001f)
        assertNull(Loudness.fromYouTube(null))
    }

    @Test
    fun replayGainAndR128TagsReachYouTubesLevel() {
        // ReplayGain's reference is -18 LUFS, R128's -23: YouTube's is -14.
        assertEquals(-5.2f, Loudness.fromTags(listOf("replaygain_track_gain" to "-9.20 dB"))!!, 0.01f)
        assertEquals(4f, Loudness.fromTags(listOf("R128_TRACK_GAIN" to "-1280"))!!, 0.01f)
        assertNull(Loudness.fromTags(listOf("REPLAYGAIN_TRACK_GAIN" to "loud")))
        assertNull(Loudness.fromTags(listOf("REPLAYGAIN_ALBUM_GAIN" to "-3 dB")))
        assertNull(Loudness.fromTags(emptyList()))
    }

    @OptIn(UnstableApi::class)
    @Test
    fun cachedCopyKeepsItsLoudness() {
        val kept = DefaultContentMetadata.EMPTY.copyWithMutationsApplied(Loudness.write(ContentMetadataMutations(), 5.71f))
        assertEquals(5.71f, Loudness.read(kept)!!, 0.001f)
        assertNull(Loudness.read(DefaultContentMetadata.EMPTY))
    }
}
