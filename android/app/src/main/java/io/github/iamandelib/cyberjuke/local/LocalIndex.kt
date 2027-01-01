package io.github.iamandelib.cyberjuke.local

import io.github.iamandelib.cyberjuke.writeWhole
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * The chosen folders and the songs found in them, kept in `no_backup/local/index.json` (never
 * backed up), and the songs' covers in `no_backup/local/art/`. Written whole or not at all
 * ([writeWhole]); a file that can't be read, or of another version, reads
 * as empty.
 * Used from one thread at a time (LocalLibrary's). Pure but for the files (LocalIndexTest).
 */
internal class LocalIndex(private val dir: File) {
    /** A chosen folder: [id] is its tree URI (what Android's picker gave), [name] what it's shown as. */
    data class Folder(val id: String, val name: String)

    /**
     * A song. [uri] is its document URI under [folder]'s tree (what the player opens), [name] its
     * file name. [cover]: a cover is kept in [artFile]. [albumArtist] is the tag as it is ("" for
     * none); [track], [disc] and [year] are 0 when unknown. [tags]: the LocalRules.TAGS its tags
     * were read with (an older one is read again).
     */
    data class Entry(
        val id: String,
        val folder: String,
        val uri: String,
        val name: String,
        val title: String,
        val artist: String,
        val album: String,
        val durationMs: Long,
        val size: Long,
        val modified: Long,
        val cover: Boolean,
        val albumArtist: String = "",
        val track: Int = 0,
        val disc: Int = 0,
        val year: Int = 0,
        val tags: Int = LocalRules.TAGS,
    )

    val folders = mutableListOf<Folder>()
    val entries = LinkedHashMap<String, Entry>()

    private val file get() = File(dir, "index.json")

    /** The file is there but can't be read (or is a newer version's): nothing of it is thrown away for that. */
    var unreadable = false
        private set

    fun artFile(id: String): File = File(dir, "art/${id.removePrefix("loc:")}.jpg")

    fun load() {
        folders.clear()
        entries.clear()
        unreadable = false
        if (!file.isFile) return
        val (f, e) = try { decode(file.readText()) } catch (_: Exception) { null } ?: run {
            unreadable = true
            return
        }
        folders += f
        e.forEach { entries[it.id] = it }
    }

    /**
     * Keeps what's in memory: written down, or with nothing chosen any more, everything goes. Nothing in memory
     * because the file couldn't be read is neither: it stays for the next start.
     */
    fun store(): Boolean = when {
        folders.isNotEmpty() || entries.isNotEmpty() -> save()
        unreadable -> true
        else -> true.also { clear() }
    }

    /** Writes the file; false when it can't be (a full disk): what's in memory stays as it is. */
    fun save(): Boolean = try {
        file.writeWhole(encode(folders, entries.values).toByteArray())
        unreadable = false
        true
    } catch (_: Exception) {
        false
    }

    /** Deletes every cover no song has (one written while its folder was being removed, a half-written one). */
    fun dropStrayArt() {
        if (unreadable) return
        val kept = entries.values.filter { it.cover }.map { artFile(it.id).name }.toSet()
        File(dir, "art").listFiles()?.forEach { if (it.name !in kept) it.delete() }
    }

    /** The [inner] folders, which the chosen [folderId] holds, go: their songs are its own from now on, playing from where they were till it finds them. */
    fun absorb(folderId: String, inner: Collection<Folder>) {
        if (folders.none { it.id == folderId }) return // removed meanwhile
        folders.removeAll(inner.toSet())
        val ids = inner.map { it.id }.toSet()
        entries.values.filter { it.folder in ids }.forEach { entries[it.id] = it.copy(folder = folderId) }
    }

    /**
     * [found] under [folderId] becomes its songs. The ones not found go, with their covers, unless the look didn't reach
     * everything ([whole] false).
     */
    fun take(folderId: String, found: Map<String, Entry>, whole: Boolean) {
        if (folders.none { it.id == folderId }) return // removed meanwhile
        if (whole) entries.values.filter { it.folder == folderId && it.id !in found }.forEach { entries.remove(it.id); artFile(it.id).delete() }
        // Songs found again through this folder leave the folder they were under.
        entries.putAll(found)
    }

    /** Drops [folderId] and its songs (and their covers). */
    fun removeFolder(folderId: String) {
        folders.removeAll { it.id == folderId }
        val gone = entries.values.filter { it.folder == folderId }
        gone.forEach { entries.remove(it.id); artFile(it.id).delete() }
    }

    /** Everything: the list, the covers and the folders. */
    fun clear() {
        folders.clear()
        entries.clear()
        unreadable = false
        dir.deleteRecursively()
    }

    companion object {
        /** 2 added album artist, track, disc, year and tags; a version 1 index still reads (its songs are read again). */
        const val VERSION = 2

        fun encode(folders: Collection<Folder>, entries: Collection<Entry>): String = JSONObject()
            .put("version", VERSION)
            .put("folders", JSONArray().apply { folders.forEach { put(JSONObject().put("id", it.id).put("name", it.name)) } })
            .put(
                "songs",
                JSONArray().apply {
                    entries.forEach {
                        put(
                            JSONObject()
                                .put("id", it.id).put("folder", it.folder).put("uri", it.uri).put("name", it.name)
                                .put("title", it.title).put("artist", it.artist).put("album", it.album)
                                .put("albumArtist", it.albumArtist).put("track", it.track).put("disc", it.disc).put("year", it.year).put("tags", it.tags)
                                .put("durationMs", it.durationMs).put("size", it.size).put("modified", it.modified)
                                .put("cover", it.cover),
                        )
                    }
                },
            )
            .toString()

        /** Null for anything that isn't this version's index; a broken song is skipped. */
        fun decode(text: String): Pair<List<Folder>, List<Entry>>? = try {
            val o = JSONObject(text)
            if (o.optInt("version") !in 1..VERSION) null else {
                val f = o.getJSONArray("folders").let { a ->
                    (0 until a.length()).mapNotNull { i ->
                        a.optJSONObject(i)?.let { j -> Folder(j.getString("id"), j.optString("name")) }
                    }
                }
                val ids = f.map { it.id }.toSet()
                val e = o.getJSONArray("songs").let { a ->
                    (0 until a.length()).mapNotNull { i -> a.optJSONObject(i)?.let { entryOf(it) } }
                }.filter { it.folder in ids }
                f to e
            }
        } catch (_: Exception) {
            null
        }

        private fun entryOf(j: JSONObject): Entry? = try {
            Entry(
                id = j.getString("id").takeIf { LocalRules.isId(it) } ?: return null,
                folder = j.getString("folder"),
                uri = j.getString("uri"),
                name = j.optString("name"),
                title = j.getString("title"),
                artist = j.getString("artist"),
                album = j.optString("album"),
                albumArtist = j.optString("albumArtist"),
                track = j.optInt("track"),
                disc = j.optInt("disc"),
                year = j.optInt("year"),
                // Version 1 had no tags field: read with tag set 1.
                tags = j.optInt("tags", 1),
                durationMs = j.optLong("durationMs"),
                size = j.optLong("size"),
                modified = j.optLong("modified"),
                cover = j.optBoolean("cover"),
            )
        } catch (_: Exception) {
            null
        }
    }
}
