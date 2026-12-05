package io.github.iamandelib.cyberjuke.net

import okhttp3.Dns
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread

/** LatestRelease against a loopback HTTP server (as HostLockTest): one HEAD, its redirect read, never followed. */
class LatestReleaseTest {
    private val page = "https://github.com/IamAndelib/CyberJuke/releases/tag/"
    private val loopback = InetAddress.getByName("127.0.0.1")
    private lateinit var server: ServerSocket
    private val requests = ArrayList<String>()

    /** What the server answers: a status line and headers. */
    @Volatile
    private var answer = "HTTP/1.1 302 Found\r\nLocation: ${page}v1.5.1\r\n"

    @Before
    fun start() {
        server = ServerSocket(0, 8, loopback)
        thread(isDaemon = true) {
            while (!server.isClosed) {
                val socket = try { server.accept() } catch (_: IOException) { break }
                socket.use { s ->
                    val reader = s.getInputStream().bufferedReader()
                    val line = reader.readLine() ?: return@use
                    while (reader.readLine()?.isNotEmpty() == true) Unit
                    synchronized(requests) { requests.add(line.substringBeforeLast(' ')) }
                    s.getOutputStream().write("${answer}Content-Length: 0\r\nConnection: close\r\n\r\n".toByteArray())
                }
            }
        }
    }

    @After
    fun stop() = server.close()

    /**
     * Every name resolves to the loopback server, github.com too: a followed redirect would go to
     * 127.0.0.1:443, where nothing listens, and fail, so a tag proves it wasn't followed.
     */
    private val client = OkHttpClient.Builder()
        .dns(object : Dns {
            override fun lookup(hostname: String): List<InetAddress> = listOf(loopback)
        })
        .build()

    private fun fetch() = LatestRelease.fetch("http://127.0.0.1:${server.localPort}/IamAndelib/CyberJuke/releases/latest", client)

    @Test
    fun asksOnceWithAHeadAndReadsTheRedirectWithoutFollowingIt() {
        assertEquals("v1.5.1", fetch())
        assertEquals(listOf("HEAD /IamAndelib/CyberJuke/releases/latest"), synchronized(requests) { requests.toList() })
    }

    @Test
    fun anAnswerWithoutAReleaseFails() {
        for (a in listOf("HTTP/1.1 429 Too Many Requests\r\n", "HTTP/1.1 200 OK\r\n", "HTTP/1.1 302 Found\r\nLocation: https://github.com/login\r\n")) {
            answer = a
            assertThrows(IOException::class.java) { fetch() }
        }
    }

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
}
