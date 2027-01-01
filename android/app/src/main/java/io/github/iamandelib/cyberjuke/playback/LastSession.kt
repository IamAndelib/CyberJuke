package io.github.iamandelib.cyberjuke.playback

import android.content.Context
import android.util.AtomicFile
import android.util.Log
import io.github.iamandelib.cyberjuke.local.LocalRules
import io.github.iamandelib.cyberjuke.yt.MusicText
import io.github.iamandelib.cyberjuke.yt.YtMusic
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * What was playing: the queue in play order (with which songs are autoplay's or queued) and, while
 * shuffled, its list order; the current track and position, shuffle and repeat, where it came
 * from and what autoplay follows. The service saves it while it runs, so the app opens on it
 * again, paused, after it was stopped, killed or crashed. Pure (LastSessionTest);
 * [LastSessionStore] keeps it on disk.
 */
internal data class LastSession(
    /** In play order: the player's playlist. */
    val entries: List<Entry>,
    val index: Int,
    val positionMs: Long,
    /** The current track's length, when known: Now Playing shows it before the track loads. */
    val durationMs: Long,
    val shuffle: Boolean,
    /** While shuffled, the list order (indices into [entries]) that shuffle off goes back to; else null. */
    val original: IntArray?,
    /** Player.REPEAT_MODE_OFF / ONE / ALL. */
    val repeat: Int,
    /** Where it came from, as in SET_LIST. */
    val context: PlayContext?,
    val seedId: String?,
    /** When it was saved (wall clock): a position saved later is newer than this list's. */
    val savedAtMs: Long = 0L,
    /** Where [entries] start in the player's whole list (a long list keeps a window of it). */
    val offset: Int = 0,
) {
    /** One track: the NativeTrack fields, and whether autoplay added it or it is queued. */
    data class Entry(
        val id: String,
        /** The video id; "" for a Jukebox MP3 ([mp3]). */
        val ytId: String,
        val title: String?,
        val artist: String?,
        val artworkUrl: String?,
        val by: String?,
        val postUrl: String?,
        /** An autoplay song (MusicQueue.Entry.auto). */
        val auto: Boolean = false,
        /** A song queued by the user (MusicQueue.Entry.queued, QB7); 1.4.0 saved it as "q". */
        val queued: Boolean = false,
        /** A queued song that played (MusicQueue.Kind.ONCE, QB4): it leaves the queue once another plays. Files before it have none. */
        val once: Boolean = false,
        /** A members-only post: the page drops it when signed out. */
        val membersOnly: Boolean = false,
        /** The album it was opened from (MediaMetadata.albumTitle): Crossfade's same-album rule needs it back. */
        val album: String? = null,
        /** A Jukebox MP3's latex.gg link ([SessionPolicy.isValidMp3Url]); then [ytId] is "". */
        val mp3: String? = null,
        /** A song from a folder on the phone, by its id; then [ytId] is "" and there is no [mp3]. */
        val local: Boolean = false,
        /** A Global song's credited artists ([TrackExtras.Extra.artists]): its artist page opens by channel. */
        val artists: List<YtMusic.Credit> = emptyList(),
        val genre: String? = null,
        /** The page hides it with the NSFW setting, from Recently played too. */
        val nsfw: Boolean = false,
    ) {
        /** Its kind in the queue. */
        val kind: MusicQueue.Kind get() = when {
            auto -> MusicQueue.Kind.AUTO
            queued -> MusicQueue.Kind.QUEUED
            once -> MusicQueue.Kind.ONCE
            else -> MusicQueue.Kind.LIST
        }

        /** The NativeTrack JSON that [JukeTracks.toMediaItem] takes. */
        fun toNativeTrack(): JSONObject = JSONObject().apply {
            put("id", id)
            put("ytId", ytId)
            mp3?.let { put("mp3", it) }
            if (local) put("local", true)
            title?.let { put("title", it) }
            artist?.let { put("artist", it) }
            artworkUrl?.let { put("artworkUrl", it) }
            by?.let { put("by", it) }
            postUrl?.let { put("postUrl", it) }
            if (membersOnly) put("membersOnly", true)
            album?.let { put("album", it) }
            if (artists.isNotEmpty()) put("artists", MusicText.creditsJson(artists))
            genre?.let { put("genre", it) }
            if (nsfw) put("nsfw", true)
        }
    }

    /** [old] has a members-only song this one is without: signed out since, or another list. */
    fun dropsMembersOnly(old: LastSession): Boolean = old.entries.any { it.membersOnly && entries.none { e -> e.id == it.id } }

    fun encode(): String {
        val tracks = JSONArray()
        for (e in entries) tracks.put(
            e.toNativeTrack().apply {
                if (e.auto) put("auto", true)
                if (e.queued) put("queued", true)
                if (e.once) put("once", true)
            },
        )
        return JSONObject().apply {
            put("v", VERSION)
            put("tracks", tracks)
            put("index", index)
            put("positionMs", positionMs)
            put("durationMs", durationMs)
            put("shuffle", shuffle)
            original?.let { put("original", JSONArray(it.toList())) }
            put("repeat", repeat)
            context?.let {
                put("label", it.label)
                put("mode", it.mode)
                it.key?.let { k -> put("key", k) }
            }
            seedId?.let { put("seedId", it) }
            put("savedAtMs", savedAtMs)
            put("offset", offset)
        }.toString()
    }

    /**
     * The position preference ([positionPref], an index in the whole list) applied: only one
     * saved no earlier than this list, for the track still at its index. Anything else (older,
     * stale, malformed) is ignored.
     */
    fun withPositionPref(pref: String?): LastSession {
        val f = pref?.split('|', limit = 5)?.takeIf { it.size == 5 } ?: return this
        val savedAt = f[3].toLongOrNull() ?: return this
        if (savedAt < savedAtMs) return this
        val index = (f[0].toIntOrNull() ?: return this) - offset
        return withPosition(index, f[4], f[1].toLongOrNull() ?: 0L, f[2].toLongOrNull() ?: 0L)
    }

    /** [atIndex] current at [positionMs] (a later position than the list's), if it is still [id]. */
    fun withPosition(atIndex: Int, id: String, positionMs: Long, durationMs: Long): LastSession {
        if (entries.getOrNull(atIndex)?.id != id) return this
        return copy(
            index = atIndex,
            positionMs = positionMs.coerceAtLeast(0L),
            durationMs = durationMs.takeIf { it > 0L } ?: if (atIndex == index) this.durationMs else 0L,
        )
    }

    /**
     * A 1.4.0 (v1) session, saved in list order with [order] its shuffle play order (null
     * unshuffled), in play order: [original] is then the list order, as indices into the play order.
     */
    private fun inPlayOrder(order: IntArray?): LastSession {
        order ?: return this
        val original = IntArray(order.size).also { a -> order.forEachIndexed { at, i -> a[i] = at } }
        return copy(entries = order.map(entries::get), index = original[index], original = original)
    }

    // Arrays don't compare by content in a data class: compare and hash them by hand.
    override fun equals(other: Any?): Boolean = other is LastSession &&
        entries == other.entries && index == other.index && positionMs == other.positionMs &&
        durationMs == other.durationMs && shuffle == other.shuffle &&
        (original?.contentEquals(other.original) ?: (other.original == null)) && repeat == other.repeat &&
        context == other.context && seedId == other.seedId && savedAtMs == other.savedAtMs && offset == other.offset

    override fun hashCode(): Int = listOf(entries, index, positionMs, durationMs, shuffle, original?.contentHashCode(), repeat, context, seedId, savedAtMs, offset).hashCode()

    companion object {
        /** 2: the play order and [original]. 1 (1.4.0): the list order, its shuffle `order` and each song's part of Up next. */
        private const val VERSION = 2

        /** The position preference: where in the list playback is, and when that was. */
        fun positionPref(index: Int, id: String, positionMs: Long, durationMs: Long, savedAtMs: Long): String =
            "$index|${positionMs.coerceAtLeast(0L)}|${durationMs.coerceAtLeast(0L)}|$savedAtMs|$id"

        /**
         * At most this many tracks are kept, a window around the current one: as many as the longest list
         * ([BridgeLimits.MAX_ITEMS]), so a list comes back whole, and a playlist queued while it plays (there twice) up to
         * half that. The work it adds is the file's (its own thread, a second after a change).
         */
        const val MAX_ENTRIES = BridgeLimits.MAX_ITEMS

        /** Of which at most this many before it (already played). */
        private const val MAX_BEFORE = 100

        /**
         * A session of the whole queue: [MAX_ENTRIES] around [index] at most ([original] keeps
         * the ones in the window, in its order). Null when there is nothing to keep.
         */
        fun of(
            entries: List<Entry>,
            index: Int,
            positionMs: Long,
            durationMs: Long,
            shuffle: Boolean,
            original: IntArray?,
            repeat: Int,
            context: PlayContext?,
            seedId: String?,
            savedAtMs: Long = 0L,
        ): LastSession? {
            if (entries.isEmpty() || index !in entries.indices) return null
            var lo = 0
            var hi = entries.size
            if (entries.size > MAX_ENTRIES) {
                lo = (index - MAX_BEFORE).coerceIn(0, entries.size - MAX_ENTRIES)
                hi = lo + MAX_ENTRIES
            }
            val kept = original?.takeIf { shuffle && QueueOrder.isPermutation(it, entries.size) }
                ?.filter { it in lo until hi }?.map { it - lo }?.toIntArray()
            return LastSession(
                entries = entries.subList(lo, hi).toList(),
                index = index - lo,
                positionMs = positionMs.coerceAtLeast(0L),
                durationMs = durationMs.coerceAtLeast(0L),
                shuffle = shuffle,
                original = kept,
                repeat = repeat,
                context = context,
                seedId = seedId,
                savedAtMs = savedAtMs,
                offset = lo,
            )
        }

        /**
         * The session in [text] with the position preference [positionPref] applied, or null for
         * anything that isn't a session this version or 1.4.0 wrote, or one with a track it
         * can't play (neither a [validYtId], a local song nor a Jukebox MP3 link): a broken file
         * is dropped, never half restored. A 1.4.0 file comes back in play order; its position
         * applies before that, as its index is in list order.
         */
        fun decode(
            text: String,
            positionPref: String? = null,
            validYtId: (String) -> Boolean = SessionPolicy::isValidYtId,
        ): LastSession? = try {
            val o = JSONObject(text)
            val v1 = when (o.optInt("v")) {
                VERSION -> false
                1 -> true
                else -> return null
            }
            val mode = o.str("mode")
            val arr = o.getJSONArray("tracks")
            if (arr.length() == 0 || arr.length() > MAX_ENTRIES) return null
            val entries = (0 until arr.length()).map { i ->
                val t = arr.getJSONObject(i)
                val ytId = t.str("ytId")
                val mp3 = t.str("mp3")
                // A local song: its own id, nothing else to play it by.
                val local = ytId == null && mp3 == null && t.optBoolean("local", false) && LocalRules.isId(t.optString("id"))
                when {
                    ytId != null -> if (!validYtId(ytId)) return null
                    local -> Unit
                    !SessionPolicy.isValidMp3Url(mp3) -> return null
                }
                Entry(
                    id = t.str("id") ?: return null,
                    ytId = ytId ?: "",
                    mp3 = mp3.takeIf { ytId == null },
                    title = t.str("title"),
                    artist = t.str("artist"),
                    artworkUrl = t.str("artworkUrl"),
                    by = t.str("by"),
                    postUrl = t.str("postUrl"),
                    // 1.4.0's parts of Up next: queued by you ("q") stays queued, the list ("l") are list songs,
                    // and so is every song of an endless queue (S2), which 1.4.0 tagged autoplay's.
                    auto = !Stations.endless(mode) && (if (v1) t.optString("k") == "a" else t.optBoolean("auto", false)),
                    queued = if (v1) t.optString("k") == "q" else t.optBoolean("queued", false),
                    once = !v1 && t.optBoolean("once", false),
                    membersOnly = t.optBoolean("membersOnly", false),
                    album = t.str("album"),
                    artists = MusicText.creditsOf(t.optJSONArray("artists")),
                    genre = t.str("genre"),
                    nsfw = t.optBoolean("nsfw", false),
                    local = local,
                )
            }
            val index = o.getInt("index")
            if (index !in entries.indices) return null
            val shuffle = o.optBoolean("shuffle", false)
            val order = o.optJSONArray(if (v1) "order" else "original")?.let { a -> IntArray(a.length()) { a.getInt(it) } }
                ?.takeIf { shuffle && QueueOrder.isPermutation(it, entries.size) }
            val label = o.str("label")
            val s = LastSession(
                entries = entries,
                index = index,
                positionMs = o.optLong("positionMs", 0L).coerceAtLeast(0L),
                durationMs = o.optLong("durationMs", 0L).coerceAtLeast(0L),
                shuffle = shuffle,
                original = if (v1) null else order,
                repeat = o.optInt("repeat", 0).takeIf { it in 0..2 } ?: 0,
                context = if (label != null && mode != null && Stations.mode(mode) == mode) PlayContext(label, mode, o.str("key")) else null,
                seedId = o.str("seedId"),
                savedAtMs = o.optLong("savedAtMs", 0L),
                offset = o.optInt("offset", 0).coerceAtLeast(0),
            ).withPositionPref(positionPref)
            if (v1) s.inPlayOrder(order) else s
        } catch (e: Exception) { // not JSON, or a field of the wrong type
            null
        }

        private fun JSONObject.str(key: String): String? {
            if (!has(key) || isNull(key)) return null
            val v = opt(key) as? String ?: return null
            return v.takeIf { it.isNotEmpty() && it.length <= BridgeLimits.MAX_STRING }
        }
    }
}

/**
 * The last complete copy of AtomicFile [base], read only. AtomicFile's own read tidies up as it
 * goes: it deletes a write in progress (`.new`, API 30+) or puts the backup back over it (`.bak`,
 * API 29 and older), and that save is lost. Here a `.bak` is the last complete copy (the base is
 * being written), else the base (a `.new` is still being written); one that goes as it's read
 * (the write just finished) leaves the base, complete again, and one that appears while the base
 * is read (a legacy write just started) is read instead. Null with neither.
 */
internal fun readSettled(base: File, open: (File) -> ByteArray = File::readBytes): ByteArray? {
    val backup = File(base.path + ".bak")
    fun backupOrNull() = try {
        if (backup.exists()) open(backup) else null
    } catch (_: FileNotFoundException) {
        null
    }
    backupOrNull()?.let { return it }
    val read = try {
        open(base)
    } catch (_: FileNotFoundException) {
        null
    }
    // A legacy write may have started during that read (the base moved to .bak, a new one half
    // written or not there yet): its backup is the complete copy.
    return backupOrNull() ?: read
}

/**
 * There's a saved copy of AtomicFile [base] to read at start: the base, or the backup of a legacy
 * write (API 29 and older) the process died in, which AtomicFile's read puts back.
 */
internal fun hasSavedCopy(base: File): Boolean = base.exists() || File(base.path + ".bak").exists()

private fun sessionFile(context: Context) = File(context.noBackupFilesDir, "last-session.json")

/** The songs heard with no page there ([HeardLog]), in the app's no-backup files too. */
internal fun heardLog(context: Context) = HeardLog(File(context.noBackupFilesDir, "heard.jsonl"))

/** Whether a last session is saved (any thread, nothing read): a Play key may start the player. */
internal fun hasSavedSession(context: Context): Boolean = hasSavedCopy(sessionFile(context))

/**
 * [LastSession] on disk, in the app's no-backup files (a session is no use on another phone).
 * The list is written whenever it changes (off the main thread, the newest one only, atomically,
 * so a crash mid-write leaves the previous one); the position, which changes all the time, goes
 * into a tiny preference instead.
 */
internal class LastSessionStore(context: Context) {
    private val file = AtomicFile(sessionFile(context))
    private val prefs = context.getSharedPreferences("last_session", Context.MODE_PRIVATE)
    private val heard = heardLog(context)
    private val io: ExecutorService = Executors.newSingleThreadExecutor { r ->
        Thread(r, "JukeSession").apply { isDaemon = true }
    }

    /** The newest list to write (null: delete); a write already queued picks it up. */
    private val toWrite = AtomicReference<Pending?>(null)

    /** A list to write (encoded on the writer's thread), or null to delete. */
    private class Pending(val session: LastSession?)

    /** Main thread, at service start (one small file). */
    fun load(validYtId: (String) -> Boolean): LastSession? {
        val text = try {
            if (!hasSavedCopy(file.baseFile)) return null
            String(file.readFully(), Charsets.UTF_8)
        } catch (e: Exception) {
            Log.w(TAG, "Last session unreadable: ${e.javaClass.simpleName}")
            return null
        }
        return LastSession.decode(text, prefs.getString(KEY_POSITION, null), validYtId) ?: run {
            Log.w(TAG, "Last session invalid: dropped")
            clear()
            null
        }
    }

    /**
     * Read only: never clears or writes (the widget's last song, the service being gone). Any
     * thread, while the service may be writing: [readSettled], never AtomicFile's own read.
     */
    fun peek(): LastSession? = try {
        readSettled(file.baseFile)?.let { LastSession.decode(String(it, Charsets.UTF_8), prefs.getString(KEY_POSITION, null)) }
    } catch (e: Exception) {
        Log.w(TAG, "Last session unreadable: ${e.javaClass.simpleName}")
        null
    }

    fun save(session: LastSession?) = enqueue(Pending(session))

    /** [entry] plays since [at], with no page to add it to Recently played. */
    fun heard(entry: LastSession.Entry, at: Long) {
        io.execute {
            try {
                heard.add(entry, at)
            } catch (e: Exception) { // a full phone
                Log.w(TAG, "Heard song not kept: ${e.javaClass.simpleName}")
            }
        }
    }

    fun clear() {
        // Now, not when the file goes: a position saved for a new list meanwhile must stay.
        prefs.edit().remove(KEY_POSITION).apply()
        enqueue(Pending(null))
    }

    /** Where in the list playback is (index and id, so a stale value is ignored). */
    fun savePosition(index: Int, id: String, positionMs: Long, durationMs: Long) {
        val pref = LastSession.positionPref(index, id, positionMs, durationMs, System.currentTimeMillis())
        prefs.edit().putString(KEY_POSITION, pref).apply()
    }

    /** The service is going: what is still queued is written before it does (briefly). */
    fun close() {
        io.shutdown()
        try {
            io.awaitTermination(CLOSE_WAIT_MS, TimeUnit.MILLISECONDS)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
        }
    }

    private fun enqueue(p: Pending) {
        if (toWrite.getAndSet(p) != null) return // a write is queued already: it takes this one
        try {
            io.execute { write(toWrite.getAndSet(null) ?: return@execute) }
        } catch (_: Exception) { // RejectedExecutionException after close
            toWrite.set(null)
        }
    }

    private fun write(p: Pending) {
        try {
            val session = p.session
            if (session == null) {
                file.delete()
                return
            }
            val bytes = session.encode().toByteArray(Charsets.UTF_8)
            val out = file.startWrite()
            try {
                out.write(bytes)
                file.finishWrite(out)
            } catch (e: Exception) {
                file.failWrite(out)
                throw e
            }
        } catch (e: Exception) {
            Log.w(TAG, "Last session not saved: ${e.javaClass.simpleName}")
            // A full phone: the file is still the list from before. Signed out, its members-only songs mustn't stay in it.
            if (peek()?.let { p.session?.dropsMembersOnly(it) } == true) file.delete()
        }
    }

    private companion object {
        const val TAG = "CyberJukeSession"
        const val KEY_POSITION = "position"
        const val CLOSE_WAIT_MS = 500L
    }
}
