package io.github.iamandelib.cyberjuke.net

import com.sun.net.httpserver.HttpServer
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.fail
import org.junit.Test
import java.io.IOException
import java.net.InetSocketAddress

class LatestReleaseTest {
    private val page = "https://github.com/IamAndelib/CyberJuke/releases/tag/"

    @Test
    fun theTagComesOnlyFromARedirectToThisReposReleasePage() {
        assertEquals("v1.5.1", LatestRelease.tagOf("${page}v1.5.1"))
        assertNull(LatestRelease.tagOf(null))
        assertNull(LatestRelease.tagOf("https://github.com/IamAndelib/CyberJuke/releases")) // no release yet
        assertNull(LatestRelease.tagOf("${page}v1.6.0-beta.1"))
        assertNull(LatestRelease.tagOf("${page}preview"))
        assertNull(LatestRelease.tagOf("https://evil.example/IamAndelib/CyberJuke/releases/tag/v9.0.0"))
        assertNull(LatestRelease.tagOf("${page}v1.5.1/../../x"))
    }

    /** One HEAD; the redirect is read, never followed (it points at github.com, not this server). */
    private fun serve(status: Int, location: String?, body: (String) -> Unit): String {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val methods = mutableListOf<String>()
        server.createContext("/") { ex ->
            methods += "${ex.requestMethod} ${ex.requestURI}"
            if (location != null) ex.responseHeaders.add("Location", location)
            ex.sendResponseHeaders(status, -1)
            ex.close()
        }
        server.start()
        try {
            body("http://127.0.0.1:${server.address.port}/IamAndelib/CyberJuke/releases/latest")
        } finally {
            server.stop(0)
        }
        return methods.joinToString()
    }

    @Test
    fun asksOnceWithAHeadAndReadsTheRedirect() {
        var tag = ""
        val asked = serve(302, "${page}v1.5.1") { tag = LatestRelease.fetch(it, OkHttpClient()) }
        assertEquals("v1.5.1", tag)
        assertEquals("HEAD /IamAndelib/CyberJuke/releases/latest", asked)
    }

    @Test
    fun anAnswerWithoutAReleaseFails() {
        for ((status, location) in listOf(429 to null, 200 to null, 302 to "https://github.com/login")) {
            serve(status, location) {
                try {
                    LatestRelease.fetch(it, OkHttpClient())
                    fail("$status $location gave a tag")
                } catch (_: IOException) {
                }
            }
        }
    }
}
