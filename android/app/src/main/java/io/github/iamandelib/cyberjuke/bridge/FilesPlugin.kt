package io.github.iamandelib.cyberjuke.bridge

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import io.github.iamandelib.cyberjuke.unfinished
import io.github.iamandelib.cyberjuke.writeWhole
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * The page's saved lists (Liked, playlists, history, the catalog, lyrics). Contract (TS side,
 * src/core/storage.ts):
 *
 *   read({ path }): Promise<{ text: string | null }>    null: there is none; rejects when it can't be read
 *   write({ path, text }): Promise<void>                whole or not at all ([writeWhole]); rejects when it isn't saved
 *   remove({ path }): Promise<void>
 *
 * `path` is `cyberjuke/<name>.json` (the app's files, never backed up: data_extraction_rules.xml)
 * or `cyberjuke-cache/<name>.json` (its cache).
 */
@CapacitorPlugin(name = "JukeFiles")
class FilesPlugin : Plugin() {
    /** Saves an earlier run didn't finish; one may hold a list that was removed since (a sign-out). */
    override fun load() = io.execute { PageFiles(context.filesDir, context.cacheDir).dropUnfinished() }

    @PluginMethod
    fun read(call: PluginCall) = onFiles(call) { files, path ->
        JSObject().put("text", files.read(path) ?: JSONObject.NULL)
    }

    @PluginMethod
    fun write(call: PluginCall) = onFiles(call) { files, path ->
        files.write(path, call.getString("text") ?: throw IOException("text is required"))
        null
    }

    @PluginMethod
    fun remove(call: PluginCall) = onFiles(call) { files, path ->
        files.remove(path)
        null
    }

    private fun onFiles(call: PluginCall, work: (PageFiles, String) -> JSObject?) = io.execute {
        try {
            call.resolve(work(PageFiles(context.filesDir, context.cacheDir), call.getString("path").orEmpty()) ?: JSObject())
        } catch (t: Throwable) { // also out of memory on a very large list: the music plays on
            // The kind of failure only: a message could name the phone's folders.
            call.reject(t.javaClass.simpleName)
        }
    }

    private companion object {
        /** One for the process: a page opened anew never meets a save of the one before half done. */
        val io: ExecutorService = Executors.newSingleThreadExecutor { r -> Thread(r, "JukeFiles").apply { isDaemon = true } }
    }
}

/** [FilesPlugin]'s files under the app's [data] and [cache] folders. One thread (PageFilesTest). */
internal class PageFiles(private val data: File, private val cache: File) {
    fun read(path: String): String? = file(path).run { if (exists()) readText() else null }

    fun write(path: String, text: String) = file(path).writeWhole(text.toByteArray())

    fun remove(path: String) = file(path).run {
        unfinished.delete()
        if (!delete() && exists()) throw IOException("not deleted")
    }

    fun dropUnfinished() = listOf(File(data, DATA), File(cache, CACHE)).forEach { dir ->
        dir.listFiles()?.forEach { if (it.extension == "tmp") it.delete() }
    }

    private fun file(path: String): File {
        val (dir, name) = PATH.matchEntire(path)?.destructured ?: throw IOException("not one of the page's files")
        return File(File(if (dir == DATA) data else cache, dir), name)
    }

    private companion object {
        const val DATA = "cyberjuke"
        const val CACHE = "cyberjuke-cache"
        val PATH = Regex("($DATA|$CACHE)/([\\w-]+\\.json)")
    }
}
