package io.github.iamandelib.cyberjuke.playback

import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import io.github.iamandelib.cyberjuke.AppActivity

internal fun Context.isDebuggable(): Boolean =
    (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

/**
 * A CI hook's launch extra, read only on a debuggable build. The launcher activity is exported:
 * on Android 10 to 12 reading one extra unparcels them all, and one of a class the app doesn't
 * have (sent by another app) throws.
 */
internal inline fun <T> debugOnly(debuggable: Boolean, read: () -> T?): T? = if (debuggable) read() else null

/** Launch options from the activity intent (`--es autoplay latest`, debuggable builds), read by getLaunchOptions(). */
object LaunchOptions {
    @Volatile
    @JvmStatic
    var autoplay: String? = null

    /** The `autoplay` extra is a CI hook: honoured on debuggable builds only (S2). */
    @JvmStatic
    fun updateFrom(context: Context, intent: Intent?) {
        autoplay = debugOnly(context.isDebuggable()) {
            intent?.getStringExtra("autoplay")?.takeIf { it == "latest" || it == CI_TONE }
        }
        ciToneConsumed = false
    }

    /**
     * CI only: `--es autoplay ci-tone` makes the plugin queue a bundled test tone directly,
     * so the playback service, media session and background playback can be verified on
     * runners whose IPs YouTube blocks. The asset only exists in debug builds
     * (src/debug/assets), so in release this id just fails to load.
     */
    const val CI_TONE = "ci-tone"

    /** The media notification's tap (and the widget's): the app opens on Now Playing. */
    const val ACTION_NOW_PLAYING = "io.github.iamandelib.cyberjuke.NOW_PLAYING"

    /** Opens the app on Now Playing, over whatever it showed: the notification's and the widget's tap. */
    @JvmStatic
    fun nowPlaying(context: Context): Intent = Intent(context, AppActivity::class.java)
        .setAction(ACTION_NOW_PLAYING)
        .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)

    /**
     * [intent] is the notification's tap, as it happened (not the same intent replayed when the
     * app is reopened from Recents after Android stopped it).
     */
    @JvmStatic
    fun opensNowPlaying(intent: Intent?): Boolean = intent?.action == ACTION_NOW_PLAYING &&
        (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0

    /**
     * CI only (debuggable builds): `--es ci_renderer kill` (as when Android reclaims its memory)
     * or `crash` ends the WebView's renderer; the URL that does it, else null. `kill-later`:
     * a few seconds later, once the app is in the background ([ciRendererLater]).
     */
    @JvmStatic
    fun ciRendererUrl(context: Context, intent: Intent?): String? {
        if (!context.isDebuggable()) return null
        return when (intent?.getStringExtra("ci_renderer")) {
            "kill", "kill-later" -> "chrome://kill"
            "crash" -> "chrome://crash"
            else -> null
        }
    }

    /**
     * CI only (debuggable builds): `--es ci_page_start late` holds the WebView's first page start back until the page
     * has added its listeners, as it can come on a fast cold start ([io.github.iamandelib.cyberjuke.bridge.ArtWebViewClient]).
     */
    @JvmStatic
    fun ciLatePageStart(context: Context, intent: Intent?): Boolean = context.isDebuggable() && intent?.getStringExtra("ci_page_start") == "late"

    @JvmStatic
    fun ciRendererLater(intent: Intent?): Boolean = intent?.getStringExtra("ci_renderer") == "kill-later"
    const val CI_TONE_ASSET = "asset:///ci-tone.ogg"

    @Volatile
    @JvmStatic
    var ciToneConsumed = false
}
