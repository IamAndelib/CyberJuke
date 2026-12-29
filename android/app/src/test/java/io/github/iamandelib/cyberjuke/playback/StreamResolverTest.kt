package io.github.iamandelib.cyberjuke.playback

import io.github.iamandelib.cyberjuke.net.NetEpoch
import io.github.iamandelib.cyberjuke.yt.VisitorId
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class StreamResolverTest {
    @After
    fun tearDown() = VisitorId.drop()

    @Test
    fun aRefusedLiveStreamGetsANewVisitorIdToo() {
        val url = "https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false"
        val body = """{"context":{"client":{"clientName":"VISIONOS"}}}""".toByteArray()
        VisitorId.heard(url, body, 200, """{"responseContext":{"visitorData":"A"}}""", NetEpoch.generation)
        assertNotEquals(0, VisitorId.number)
        // It plays from a manifest: no link was served, so none says which id it was made with.
        StreamResolver.reResolve("live0000000")
        assertEquals(0, VisitorId.number)
    }
}
