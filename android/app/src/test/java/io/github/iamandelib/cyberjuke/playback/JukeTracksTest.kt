package io.github.iamandelib.cyberjuke.playback

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

/**
 * [JukeTracks.validate]: the plugin's checks of a track list. They are [JukeTracks.parse]'s own
 * (the caps, then each track's id and what it plays), so a list the plugin passes, the service
 * parses; parse itself builds MediaItems, which need Android, so it is not run here.
 */
class JukeTracksTest {
    private fun yt(id: String) = JSONObject().put("id", id).put("ytId", "fJ9rUzIMcZQ").put("title", "t")
    private fun mp3(id: String) = JSONObject().put("id", id).put("ytId", "").put("mp3", "https://latex.gg/share/IZq8cMcx.mp3")

    /** validate on a good track then [bad]: what it throws. */
    private fun rejects(bad: Any): Exception =
        assertThrows(Exception::class.java) { JukeTracks.validate(JSONArray().put(yt("ok")).put(bad)) }

    @Test
    fun countsAValidList() {
        assertEquals(0, JukeTracks.validate(null))
        assertEquals(0, JukeTracks.validate(JSONArray()))
        val local = JSONObject().put("id", "loc:0123456789abcdef").put("local", true)
        assertEquals(3, JukeTracks.validate(JSONArray().put(yt("a")).put(mp3("b")).put(local)))
    }

    @Test
    fun rejectsWhatParseRejectsWithTheSameTexts() {
        assertEquals("track.id missing", rejects(JSONObject().put("ytId", "fJ9rUzIMcZQ")).message)
        assertEquals("track.ytId invalid", rejects(yt("x").put("ytId", "nope")).message)
        assertEquals("track.mp3 invalid", rejects(mp3("x").put("mp3", "https://evil.example/x.mp3")).message)
        assertEquals("track.ytId missing", rejects(JSONObject().put("id", "x")).message)
        assertEquals("track.id invalid for a local song", rejects(JSONObject().put("id", "x").put("local", true)).message)
        assertEquals(JSONException::class.java, rejects("not a track").javaClass)
        assertEquals(TooLargeException::class.java, rejects(yt("x").put("title", "x".repeat(BridgeLimits.MAX_STRING + 1))).javaClass)
        assertThrows(TooLargeException::class.java) {
            JukeTracks.validate(JSONArray((0..BridgeLimits.MAX_ITEMS).map { yt("id$it") }))
        }
    }

    @Test
    fun membersOnlyAudioIdsComeAsOneBatchPerList() {
        val local = JSONObject().put("id", "loc:0123456789abcdef").put("local", true).put("membersOnly", true)
        val list = listOf(
            yt("a").put("membersOnly", true),
            yt("b").put("ytId", "dQw4w9WgXcQ"),
            mp3("c").put("membersOnly", true),
            local,
        )
        // parse hands this whole list to AudioCache.markMembers once (one Background task).
        assertEquals(listOf("fJ9rUzIMcZQ", "mp3:IZq8cMcx.mp3"), JukeTracks.membersOf(list))
        assertEquals(emptyList<String>(), JukeTracks.membersOf(listOf(yt("d"))))
    }

    @Test
    fun hasNoSideEffects() {
        JukeTracks.validate(JSONArray().put(yt("validated-only").put("membersOnly", true).put("by", "someone")))
        assertNull(TrackExtras.get("validated-only"))
    }
}
