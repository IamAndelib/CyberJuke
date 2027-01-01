package io.github.iamandelib.cyberjuke.playback

import io.github.iamandelib.cyberjuke.writeWhole
import org.json.JSONException
import org.json.JSONObject
import java.io.File

/**
 * The songs that played while the app's page was gone (swiped away, or started from a headset or the widget): only the
 * page writes Recently played, so they wait here until it opens and has saved them. One JSON line each, `{ at, track }` (a
 * wall-clock time and the NativeTrack fields): an app that dies mid-write loses that line at most. Any thread (HeardLogTest).
 */
internal class HeardLog(private val file: File) {
    fun add(entry: LastSession.Entry, at: Long) = synchronized(LOCK) {
        val lines = lines()
        if (lines.size >= MAX) keep(lines.takeLast(MAX / 2))
        file.appendText("${JSONObject().put("at", at).put("track", entry.toNativeTrack())}\n")
    }

    /** All of them, oldest first; they stay until the page has them saved ([saved]). */
    fun read(): List<JSONObject> = synchronized(LOCK) {
        lines().also { given = it.size }.mapNotNull {
            try {
                JSONObject(it)
            } catch (_: JSONException) {
                null
            }
        }
    }

    /** What was last [read] is in Recently played: gone from here. */
    fun saved() = synchronized(LOCK) { keep(lines().drop(given)) }

    private fun keep(lines: List<String>) {
        given = 0
        if (lines.isEmpty()) file.delete() else file.writeWhole(lines.joinToString("") { "$it\n" }.toByteArray())
    }

    private fun lines(): List<String> = if (file.exists()) file.readLines() else emptyList()

    companion object {
        /** About a day of music; past it the older half goes. */
        const val MAX = 500

        /** The service adds, the bridge takes. */
        private val LOCK = Any()

        /** How many lines the page was given and hasn't saved yet. */
        private var given = 0
    }
}
