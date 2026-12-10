package io.github.iamandelib.cyberjuke.playback

import android.content.Context

/**
 * Normalise volume: each YouTube track's loudness (its loudnessDb) by video id, so a cached,
 * saved or offline play keeps its level (InnerTune keeps it with each song too). Kept only while
 * the setting is on, and [clear]ed when it goes off and at a sign-out (members-only tracks among
 * them); a track is learnt again as it plays ([StreamResolver.learnLoudness]). A few bytes each;
 * past [MAX] it starts over. Never backed up (data_extraction_rules.xml). Any thread.
 */
internal class LoudnessStore(context: Context) {
    private val prefs = context.getSharedPreferences("loudness", Context.MODE_PRIVATE)

    fun get(ytId: String): Float? = if (prefs.contains(ytId)) prefs.getFloat(ytId, 0f) else null

    fun put(ytId: String, loudnessDb: Float) {
        if (get(ytId) == loudnessDb) return
        val edit = prefs.edit()
        if (prefs.all.size >= MAX) edit.clear()
        edit.putFloat(ytId, loudnessDb).apply()
    }

    fun clear() = prefs.edit().clear().apply()

    private companion object {
        const val MAX = 3000
    }
}
