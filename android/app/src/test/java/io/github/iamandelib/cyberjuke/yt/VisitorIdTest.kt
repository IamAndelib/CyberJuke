package io.github.iamandelib.cyberjuke.yt

import io.github.iamandelib.cyberjuke.net.NetEpoch
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

/** The visitor id kept for stream links ([VisitorId]): reused while it works, never after a refusal. */
class VisitorIdTest {
    private val url = "https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false"
    private val vision = """{"context":{"client":{"clientName":"VISIONOS","clientVersion":"1.04"}}}""".toByteArray()
    private var now = 1_000L
    private var net = 1

    private fun id(name: String) = """{"responseContext":{"visitorData":"$name"}}"""
    private fun kept() = VisitorId.answer(url, vision)?.responseBody()
    private fun heard(url: String, body: ByteArray?, code: Int, answer: String, askedOn: Int = net) = VisitorId.heard(url, body, code, answer, askedOn)

    @Before
    fun setUp() {
        VisitorId.drop()
        VisitorId.clock = { now }
        VisitorId.network = { net }
    }

    @After
    fun tearDown() {
        VisitorId.drop()
        VisitorId.clock = { System.currentTimeMillis() }
        VisitorId.network = { NetEpoch.generation }
    }

    @Test
    fun aGoodIdAnswersTheNextSongsRequests() {
        assertNull(kept())
        assertEquals(0, VisitorId.number)
        heard(url, vision, 200, id("A"))
        repeat(3) { assertEquals(id("A"), kept()) }
        assertNotEquals(0, VisitorId.number)
    }

    @Test
    fun anIdWhoseLinkWasRefusedIsNeverUsedAgain() {
        heard(url, vision, 200, id("bad"))
        val bad = VisitorId.number
        VisitorId.refused(bad)
        assertNull(kept())
        heard(url, vision, 200, id("good"))
        // The bad one's other links fail later (one prefetched with it): the good one stays.
        VisitorId.refused(bad)
        VisitorId.refused(0)
        assertEquals(id("good"), kept())
    }

    @Test
    fun itIsNotKeptForeverNorTakenToAnotherNetwork() {
        heard(url, vision, 200, id("A"))
        now += VisitorId.MAX_AGE_MS - 1
        assertEquals(id("A"), kept())
        now += 1
        assertNull(kept())
        heard(url, vision, 200, id("B"))
        net = 2
        assertNull(kept())
        assertEquals(0, VisitorId.number)
        // The phone's clock put back: its age is unknown.
        heard(url, vision, 200, id("C"))
        now -= 5_000
        assertNull(kept())
    }

    @Test
    fun anIdAskedForBeforeTheNetworkChangedIsNotKeptForTheNewOne() {
        val wifi = net
        net = 2 // the phone switches to mobile data while YouTube answers
        heard(url, vision, 200, id("wifi"), askedOn = wifi)
        assertNull(kept())
        assertEquals(0, VisitorId.number)
    }

    @Test
    fun onlyTheStreamClientsIdIsKept() {
        val web = """{"context":{"client":{"clientName":"WEB"}}}""".toByteArray()
        heard(url, web, 200, id("web"))
        heard("https://www.youtube.com/youtubei/v1/player", vision, 200, id("player"))
        heard(url, vision, 500, id("error"))
        heard(url, vision, 200, "{}")
        assertNull(kept())
        heard(url, vision, 200, id("A"))
        assertNull(VisitorId.answer(url, web))
        assertNull(VisitorId.answer("https://youtubei.googleapis.com/youtubei/v1/player", vision))
        assertNull(VisitorId.answer(url, null))
    }
}
