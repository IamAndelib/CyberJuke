package io.github.iamandelib.cyberjuke.yt

import io.github.iamandelib.cyberjuke.net.NetEpoch
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.downloader.Downloader
import org.schabi.newpipe.extractor.downloader.Request
import org.schabi.newpipe.extractor.downloader.Response
import org.schabi.newpipe.extractor.exceptions.SignInConfirmNotBotException
import java.io.IOException

/**
 * The lean stream resolver offline: a fake downloader answers the visionOS visitor id and
 * player request with a recorded-shape response, and counts what else the extractor asks for.
 */
class LeanResolverTest {
    private val sent = ArrayList<String>()
    private var player: (String) -> String = { playerResponse(it) }

    private val fake = object : Downloader() {
        override fun execute(request: Request): Response {
            val url = request.url()
            // What DownloaderImpl does first: the lean filter, then the kept visitor id.
            LeanRequests.answer(url, request.dataToSend())?.let { return it }
            VisitorId.answer(url, request.dataToSend())?.let { return it }
            sent.add(endpoint(url))
            val body = when {
                url.contains("/visitor_id") -> VISITOR
                url.contains("/player") -> player(VIDEO)
                // The WEB client version, fetched once per process (static in the extractor):
                // since v0.27.1 from sw.js_data, a JSON array with it at [0][2][0][0][16].
                url.endsWith("/sw.js_data") -> ")]}'[[null,null,[[[${"null,".repeat(16)}\"2.20260805.01.00\"]]]]]"
                else -> throw IOException("offline: $url")
            }
            // What DownloaderImpl does with every answer: the player response's loudness, a new visitor id.
            LeanRequests.heard(url, body)
            VisitorId.heard(url, request.dataToSend(), 200, body, NetEpoch.generation)
            return Response(200, "OK", mapOf("Content-Type" to listOf("application/json")), body, url)
        }
    }

    private fun endpoint(url: String) = url.substringBefore('?').substringAfterLast('/')

    @Before
    fun setUp() {
        YtCompat.ensureInit() // so later calls don't replace the fake
        NewPipe.init(fake)
        VisitorId.drop()
    }

    @After
    fun tearDown() {
        NewPipe.init(DownloaderImpl.get())
        YtCompat.lean = true
        VisitorId.drop()
    }

    @Test
    fun theTracksLoudnessComesWithTheStreams() {
        // visionOS (what the lean path gets): audioConfig has the track's LUFS, not loudnessDb.
        player = { playerResponse(it, audioConfig = VISIONOS_AUDIO_CONFIG) }
        assertEquals(5.71f, YtCompat.extractLean(VIDEO).loudnessDb!!, 0.01f)
        player = { playerResponse(it, formats = "[" + format(140, M4A, 130_000, loudnessDb = null) + "]") }
        assertNull(YtCompat.extractLean(VIDEO).loudnessDb)
    }

    @Test
    fun loudnessIsReadOnlyFromThePlayerResponse() {
        val body = playerResponse(VIDEO, audioConfig = VISIONOS_AUDIO_CONFIG)
        assertEquals(5.71f, LeanRequests.loudnessOf("https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false", body)!!, 0.01f)
        assertNull(LeanRequests.loudnessOf("https://youtubei.googleapis.com/youtubei/v1/next", body))
    }

    @Test
    fun loudnessComesFromWhicheverFieldTheResponseHas() {
        val url = "https://youtubei.googleapis.com/youtubei/v1/player"
        // WEB_REMIX/ANDROID_MUSIC (InnerTune's source): audioConfig.loudnessDb.
        val music = """"playerConfig":{"audioConfig":{"loudnessDb":-2.5,"perceptualLoudnessDb":-16.5}},"""
        assertEquals(-2.5f, LeanRequests.loudnessOf(url, playerResponse(VIDEO, audioConfig = music))!!, 0.01f)
        // Only the formats' own (Metrolist's fallback).
        val formatsOnly = "[" + format(140, M4A, 130_000, loudnessDb = "0.99") + "]"
        assertEquals(0.99f, LeanRequests.loudnessOf(url, playerResponse(VIDEO, formats = formatsOnly))!!, 0.01f)
        // None at all: no change.
        assertNull(LeanRequests.loudnessOf(url, playerResponse(VIDEO, formats = "[" + format(140, M4A, 130_000, loudnessDb = null) + "]")))
    }

    @Test
    fun twoRequestsGiveTheStreams() {
        val ex = YtCompat.extractLean(VIDEO)
        assertEquals(listOf("visitor_id", "player"), sent.filter { it == "visitor_id" || it == "player" })
        assertTrue("only the visionOS requests go out: $sent", sent.none { it == "next" })
        assertEquals(listOf(140, 251), ex.audio.map { it.itag }.sorted())
        val opus = ex.audio.first { it.itag == 251 }
        assertEquals(135_000, opus.bitrate)
        assertTrue(opus.url.startsWith("https://rr1---sn-test.googlevideo.com/videoplayback?"))
        assertEquals(213L, ex.durationSec)
    }

    @Test
    fun theNextSongAsksWithTheSameVisitorId() {
        repeat(2) { YtCompat.extract(VIDEO) }
        assertEquals(listOf("visitor_id", "player", "player"), sent.filter { it == "visitor_id" || it == "player" })
    }

    @Test
    fun afterAnAnswerWithoutStreamsTheNextRequestAsksWithANewVisitorId() {
        for (bad in listOf(UNPLAYABLE, BOT_CHECK, playerResponse(VIDEO, formats = "[]"))) {
            player = { playerResponse(it) }
            YtCompat.extract(VIDEO)
            val kept = VisitorId.number
            assertNotEquals(0, kept)
            player = { bad }
            runCatching { YtCompat.extract(VIDEO) }
            assertNotEquals(kept, VisitorId.number)
        }
    }

    @Test
    fun aLostConnectionKeepsTheVisitorId() {
        YtCompat.extract(VIDEO)
        val kept = VisitorId.number
        player = { throw IOException("offline") }
        runCatching { YtCompat.extract(VIDEO) }
        assertEquals(kept, VisitorId.number)
    }

    @Test
    fun theWebAndNextRequestsAreAnsweredLocally() {
        val web = """{"context":{"client":{"clientName":"WEB","clientVersion":"2.2025"}}}""".toByteArray()
        val vision = """{"context":{"client":{"clientName":"VISIONOS","clientVersion":"0.1"}}}""".toByteArray()
        val remix = """{"context":{"client":{"clientName":"WEB_REMIX"}}}""".toByteArray()
        val v1 = "https://www.youtube.com/youtubei/v1"
        assertEquals(LeanRequests.Skip.REFUSE, LeanRequests.classify("$v1/visitor_id?prettyPrint=false", web))
        assertEquals(LeanRequests.Skip.NONE, LeanRequests.classify("$v1/visitor_id?prettyPrint=false", vision))
        assertEquals(LeanRequests.Skip.NONE, LeanRequests.classify("$v1/visitor_id?prettyPrint=false", remix))
        assertEquals(
            LeanRequests.Skip.REFUSE,
            LeanRequests.classify("$v1/player?prettyPrint=false&\$fields=microformat,videoDetails.videoId", null),
        )
        assertEquals(LeanRequests.Skip.NONE, LeanRequests.classify("https://youtubei.googleapis.com/youtubei/v1/player?id=x", vision))
        assertEquals(LeanRequests.Skip.EMPTY_JSON, LeanRequests.classify("$v1/next?prettyPrint=false", web))
        assertEquals(LeanRequests.Skip.NONE, LeanRequests.classify("https://evil.example/youtubei/v1/next", web))
        // Only while the lean resolver runs on this thread.
        assertNull(LeanRequests.answer("$v1/next?prettyPrint=false", web))
    }

    @Test
    fun aBotCheckIsYouTubesAnswerNotAReasonToFallBack() {
        player = { BOT_CHECK }
        try {
            YtCompat.extract(VIDEO)
            fail("expected the bot check")
        } catch (e: SignInConfirmNotBotException) {
        }
        assertEquals(1, sent.count { it == "player" }) // no second, full extraction
    }

    @Test
    fun anythingUnexpectedFallsBackToTheFullExtraction() {
        player = { playerResponse(it, formats = "[]") }
        try {
            YtCompat.extract(VIDEO)
            fail("the fake has no streams for the full path either")
        } catch (e: Exception) {
        }
        assertTrue(YtCompat.lastLeanFallback!!.contains("no streams"))
        // The full path ran, with all its requests: visionOS and WEB player, and next.
        assertEquals(3, sent.count { it == "player" })
        assertTrue(sent.contains("next"))
    }

    companion object {
        const val VIDEO = "dQw4w9WgXcQ"
        private const val M4A = "audio/mp4; codecs=\\\"mp4a.40.2\\\""

        private const val VISITOR =
            """{"responseContext":{"visitorData":"CgtUZXN0VmlzaXRvchIA","serviceTrackingParams":[]}}"""

        private const val BOT_CHECK =
            """{"responseContext":{},"playabilityStatus":{"status":"LOGIN_REQUIRED",""" +
                """"reason":"Sign in to confirm you're not a bot","messages":["This helps protect our community."]}}"""

        private const val UNPLAYABLE =
            """{"responseContext":{},"playabilityStatus":{"status":"UNPLAYABLE","reason":"This video is not available"}}"""

        private fun format(itag: Int, mime: String, bitrate: Int, loudnessDb: String? = "5.71") =
            """{"itag":$itag,"url":"https://rr1---sn-test.googlevideo.com/videoplayback?expire=1999999999&itag=$itag""" +
                """&ip=203.0.113.9&mime=audio%2Fx","mimeType":"$mime","bitrate":$bitrate,"averageBitrate":$bitrate,""" +
                """"contentLength":"3500000","approxDurationMs":"213000","audioQuality":"AUDIO_QUALITY_MEDIUM",""" +
                """"audioSampleRate":"48000","audioChannels":2,${loudnessDb?.let { "\"loudnessDb\":$it," } ?: ""}"lastModified":"1","quality":"tiny"}"""

        /** Recorded (visionOS 1.04, Despacito): no loudnessDb here; each format has 5.71. */
        const val VISIONOS_AUDIO_CONFIG = """"playerConfig":{"audioConfig":{"perceptualLoudnessDb":-8.29,"trackAbsoluteLoudnessLkfs":-8.29,"loudnessTargetLkfs":-14,"enablePerFormatLoudness":true}},"""

        fun playerResponse(
            id: String,
            formats: String = "[" + format(140, "audio/mp4; codecs=\\\"mp4a.40.2\\\"", 130_000) + "," +
                format(251, "audio/webm; codecs=\\\"opus\\\"", 135_000) + "]",
            audioConfig: String = "",
        ) = """{"responseContext":{},"playabilityStatus":{"status":"OK"},$audioConfig""" +
            """"streamingData":{"expiresInSeconds":"21540","formats":[],"adaptiveFormats":$formats},""" +
            """"videoDetails":{"videoId":"$id","title":"Test","lengthSeconds":"213","isLive":false,""" +
            """"author":"Test","channelId":"UC0000000000000000000000","thumbnail":{"thumbnails":[]}}}"""
    }
}
