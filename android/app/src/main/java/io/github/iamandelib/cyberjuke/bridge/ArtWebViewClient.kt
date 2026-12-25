package io.github.iamandelib.cyberjuke.bridge

import android.graphics.Bitmap
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeWebViewClient
import io.github.iamandelib.cyberjuke.local.LocalLibrary
import io.github.iamandelib.cyberjuke.playback.ArtStore
import io.github.iamandelib.cyberjuke.playback.LaunchOptions
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.IOException

/**
 * Capacitor's WebView client, plus the covers of liked songs saved on the phone: a page's
 * request for one is answered from [ArtStore] (offline too, and without the network online),
 * every other request as before. A local song's cover too ([localArtPath] on the page's own
 * origin), from local music's list. Capacitor's file routes are refused, and a navigation away
 * opens only an https page ([WebRules]).
 */
class ArtWebViewClient(private val host: Bridge, private val latePageStart: Boolean) : BridgeWebViewClient(host) {
    init {
        ArtStore.init(host.context)
    }

    /** A local song's cover, `/_local/art/<16 hex>.jpg` on the page's own origin, when the phone keeps one. */
    private fun localCover(request: WebResourceRequest): File? {
        if (request.method != "GET") return null
        val u = request.url
        if (u.host != host.host) return null
        val hex = LOCAL_ART.matchEntire(u.path ?: return null)?.groupValues?.get(1) ?: return null
        return LocalLibrary.coverFile("loc:$hex")
    }

    /** CI's late page start was held back once ([LaunchOptions.ciLatePageStart]). */
    private var heldBack = false

    /** The WebView's first page has started. */
    private var started = false

    /**
     * Capacitor's, but not on the WebView's first page: its bridge.reset() drops every plugin's listeners, an older
     * page's, and the first page has none; run on the main thread, it can come after this page has added its own (on
     * the plugins' thread), and the player's state and track names then never reached it (F-Droid's review of 1.8.5).
     * Nothing else is skipped: no WebViewListener (Capacitor's, the plugins', ours) uses onPageStarted.
     */
    override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
        if (latePageStart && !heldBack) {
            heldBack = true
            view.postDelayed({ onPageStarted(view, url, favicon) }, LATE_PAGE_START_MS)
            return
        }
        if (started) super.onPageStarted(view, url, favicon)
        started = true
    }

    companion object {
        /** ci-smoke.sh's Phase 2f waits past it (sleep 12) before it plays. */
        private const val LATE_PAGE_START_MS = 6_000L
        private const val LOCAL_ART_DIR = "/_local/art/"
        private val LOCAL_ART = Regex("^$LOCAL_ART_DIR([0-9a-f]{16})\\.jpg$")

        /** The page's URL of local song [id]'s cover, which [localCover] answers. */
        fun localArtPath(id: String): String = "$LOCAL_ART_DIR${id.removePrefix("loc:")}.jpg"
    }

    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        if (WebRules.isFileRoute(request.url.host, request.url.path, host.host)) {
            return WebResourceResponse("text/plain", null, 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
        val file = localCover(request) ?: ArtStore.files?.fileFor(request.method, request.url.toString()) ?: return super.shouldInterceptRequest(view, request)
        return try {
            WebResourceResponse("image/jpeg", null, FileInputStream(file))
        } catch (_: IOException) {
            super.shouldInterceptRequest(view, request)
        }
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
        if (WebRules.mayNavigate(request.url.scheme)) super.shouldOverrideUrlLoading(view, request) else true
}
