package io.github.iamandelib.cyberjuke.yt

import io.github.iamandelib.cyberjuke.net.FailureKind
import io.github.iamandelib.cyberjuke.net.NetBlock
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import java.io.IOException

/** What YouTube's answers become ([DownloaderImpl]), given by an interceptor: nothing goes to the network. */
class DownloaderImplTest {
    private val url = "https://www.youtube.com/youtubei/v1/browse"

    @Before
    fun setUp() = NetBlock.resetForTest()

    private fun answering(code: Int, type: String, body: String) = DownloaderImpl(
        OkHttpClient.Builder().addInterceptor {
            Response.Builder().request(it.request()).protocol(Protocol.HTTP_2).code(code).message("")
                .header("Content-Type", type).body(body.toResponseBody(type.toMediaType())).build()
        }.build(),
    )

    @Test
    fun aServerErrorIsTheNetworksNotABrokenExtractor() {
        // Its page is HTML, which the extractor took for a change at YouTube ("Got HTML document, expected JSON response").
        for (code in listOf(500, 502, 503)) {
            val e = assertThrows(IOException::class.java) { answering(code, "text/html", "<html>That's an error.</html>").get(url) }
            assertEquals("$code", FailureKind.NETWORK, YtCompat.classify(e))
        }
    }

    @Test
    fun aRefusalIsALimit() {
        // A blocked address gets a 429, or a web page with a 403 (LibreTube #8941).
        for (code in listOf(429, 403)) {
            val e = assertThrows(RateLimitedException::class.java) { answering(code, "text/html; charset=UTF-8", "<html>Forbidden</html>").get(url) }
            assertEquals("$code", FailureKind.RATE_LIMIT, YtCompat.classify(e))
        }
    }

    @Test
    fun anyOtherAnswerIsTheExtractorsToRead() {
        for (code in listOf(200, 403, 404)) assertEquals(code, answering(code, "application/json", "{}").get(url).responseCode())
    }
}
