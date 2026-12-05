package io.github.iamandelib.cyberjuke.net

import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * The latest CyberJuke release, as the README's download link finds it: github.com's
 * `/releases/latest` answers with a redirect to `/releases/tag/<tag>` (drafts and pre-releases
 * are never "latest"). One HEAD request; the redirect is read, not followed.
 *
 * Not GitHub's REST API: without an account it allows 60 requests an hour per IP address,
 * and an ISP's shared address (carrier-grade NAT) uses that up for everyone behind it.
 */
internal object LatestRelease {
    private const val RELEASES = "https://github.com/IamAndelib/CyberJuke/releases"
    private const val URL = "$RELEASES/latest"
    private const val TAG_PAGE = "$RELEASES/tag/"
    private val TAG = Regex("^v\\d+\\.\\d+\\.\\d+$")

    /** The tag ("v1.5.1") a redirect to this repo's release page names, or null. */
    fun tagOf(location: String?): String? =
        location?.takeIf { it.startsWith(TAG_PAGE) }?.removePrefix(TAG_PAGE)?.takeIf { TAG.matches(it) }

    /** Asks github.com which release is the latest; throws IOException when it doesn't say. */
    fun fetch(url: String = URL, client: OkHttpClient = Http.current()): String {
        val c = client.newBuilder().followRedirects(false).callTimeout(TIMEOUT_S, TimeUnit.SECONDS).build()
        c.newCall(Request.Builder().url(url).head().build()).execute().use { r ->
            return tagOf(r.header("Location")) ?: throw IOException("HTTP ${r.code}, no release tag")
        }
    }

    private const val TIMEOUT_S = 10L
}
