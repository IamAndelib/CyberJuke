package io.github.iamandelib.cyberjuke.yt

import io.github.iamandelib.cyberjuke.net.NetEpoch
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.schabi.newpipe.extractor.downloader.Response

/**
 * The anonymous visitor id YouTube hands out for stream links, kept while it works.
 *
 * The extractor asks for a new one for every song, and 1 in 7 to 1 in 3 is bad: a link made with it
 * gives the song's first part only, and YouTube refuses the whole (HTTP 403). The same link and a new
 * link with the same id stay refused; a new id may work at once, and a good one stays good (measured
 * 2026-12-30: 5 of 36 bad, then 50 of 192, then 13 of 36; a good one 15 songs of 15; Metrolist's
 * InnerTubeX and Koda found the same and keep theirs). So a good one answers the extractor's next
 * requests; one whose link was refused ([refused]) or that got no streams ([drop]) is dropped.
 *
 * In memory only, for [MAX_AGE_MS] at most and never on another network. Thread-safe.
 */
internal object VisitorId {
    const val MAX_AGE_MS = 6L * 60L * 60L * 1000L

    private class Kept(val number: Int, val body: String, val at: Long, val network: Int)

    private var kept: Kept? = null
    private var count = 0

    /** Overridable for tests. */
    var clock: () -> Long = { System.currentTimeMillis() }
    var network: () -> Int = { NetEpoch.generation }

    /** Which id links are made with now, for [refused]; 0 when none is kept. */
    val number: Int @Synchronized get() = current()?.number ?: 0

    private fun current(): Kept? = kept?.takeIf { clock() - it.at in 0 until MAX_AGE_MS && it.network == network() }

    /** The kept id as YouTube's answer to the extractor's request for one, or null to ask YouTube. */
    @Synchronized
    fun answer(url: String, body: ByteArray?): Response? {
        if (!asksForOne(url, body)) return null
        val k = current() ?: return null
        return Response(200, "OK", mapOf("Content-Type" to listOf("application/json")), k.body, url)
    }

    /** YouTube's [answer] to a request for one, sent on network [askedOn] ([NetEpoch.generation] then): kept from now on, for that network. */
    @Synchronized
    fun heard(url: String, body: ByteArray?, code: Int, answer: String, askedOn: Int) {
        if (code == 200 && asksForOne(url, body) && answer.contains("\"visitorData\"")) {
            kept = Kept(++count, answer, clock(), askedOn)
        }
    }

    /** A link made with id [number] was refused: the next one gets a new id. A newer id stays. */
    @Synchronized
    fun refused(number: Int) {
        if (kept?.number == number) kept = null
    }

    /** YouTube gave no streams (a bot check, a video that can't play): whatever is tried next, not with this id. */
    @Synchronized
    fun drop() {
        kept = null
    }

    private fun asksForOne(url: String, body: ByteArray?): Boolean =
        url.toHttpUrlOrNull()?.encodedPath == "/youtubei/v1/visitor_id" &&
            body != null && String(body, Charsets.UTF_8).contains("\"clientName\":\"VISIONOS\"")
}
