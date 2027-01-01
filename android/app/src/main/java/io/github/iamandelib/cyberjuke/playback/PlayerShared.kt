package io.github.iamandelib.cyberjuke.playback

import android.net.Uri
import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import io.github.iamandelib.cyberjuke.local.LocalLibrary
import io.github.iamandelib.cyberjuke.local.LocalRules
import io.github.iamandelib.cyberjuke.yt.MusicText
import io.github.iamandelib.cyberjuke.yt.YtMusic
import org.json.JSONArray
import org.json.JSONObject
import java.security.SecureRandom
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Custom URI scheme for queue items. The real stream URL is resolved lazily at load time:
 * `cyberjuke://yt/<ytId>` for a YouTube video, `cyberjuke://mp3/<file>` for a Jukebox MP3,
 * whose one possible URL ([mp3UrlOf]) is rebuilt from its latex.gg file name.
 */
internal object JukeUris {
    const val SCHEME = "cyberjuke"
    private const val HOST_YT = "yt"
    private const val HOST_MP3 = "mp3"
    private const val HOST_LOCAL = "local"
    private const val HOST_LOCAL_ART = "local-art"
    const val EXTRA_YT_ID = "ytId"

    fun forYt(ytId: String): Uri = Uri.parse("$SCHEME://$HOST_YT/${Uri.encode(ytId)}")

    /** A Jukebox MP3 by its file name ([SessionPolicy.Playable.Mp3], already checked). */
    fun forMp3File(file: String): Uri = Uri.parse("$SCHEME://$HOST_MP3/$file")

    /** A song from a folder on the phone, by its id ([SessionPolicy.Playable.Local], already checked). */
    fun forLocal(id: String): Uri = Uri.parse("$SCHEME://$HOST_LOCAL/${id.removePrefix(LOCAL_PREFIX)}")

    /** Its cover, kept on the phone ([io.github.iamandelib.cyberjuke.local.LocalLibrary.coverFile]): what the notification asks for. */
    fun forLocalArt(id: String): Uri = Uri.parse("$SCHEME://$HOST_LOCAL_ART/${id.removePrefix(LOCAL_PREFIX)}")

    private const val LOCAL_PREFIX = "loc:"

    /** The local song id of a `cyberjuke://local/<hex>` URI, or null for any other URI. */
    fun localIdOf(uri: Uri?): String? = hostId(uri, HOST_LOCAL)

    /** The local song id of a `cyberjuke://local-art/<hex>` URI, or null for any other URI. */
    fun localArtIdOf(uri: Uri?): String? = hostId(uri, HOST_LOCAL_ART)

    private fun hostId(uri: Uri?, host: String): String? {
        if (uri == null || uri.scheme != SCHEME || uri.host != host) return null
        return (LOCAL_PREFIX + (uri.lastPathSegment ?: return null)).takeIf { LocalRules.isId(it) }
    }

    /**
     * The item is a song from a folder on the phone: by its URI, or, for a controller's copy
     * (no URI), by its id, which is the song's own (`loc:` + 16 hex).
     */
    fun isLocal(item: MediaItem?): Boolean {
        if (item == null) return false
        val uri = item.localConfiguration?.uri
        return if (uri != null) localIdOf(uri) != null else LocalRules.isId(item.mediaId)
    }

    /** Not YouTube's (a Jukebox MP3 or a local song): a back-off, Auto quality and YouTube's error rules leave it alone. */
    fun isOwnFile(item: MediaItem?): Boolean = isMp3(item) || isLocal(item)

    /** Plays through a YouTube back-off ([BackOffHold.playsOn]). */
    fun playsOn(item: MediaItem?): Boolean = BackOffHold.playsOn(isOwnFile(item), audioIdOf(item), AudioCache.savedLiked)

    fun ytIdOf(uri: Uri?): String? {
        if (uri == null || uri.scheme != SCHEME || uri.host != HOST_YT) return null
        return uri.lastPathSegment?.takeIf { it.isNotEmpty() }
    }

    /** The latex.gg URL of a `cyberjuke://mp3/<file>` URI, or null for any other URI. */
    fun mp3UrlOf(uri: Uri?): String? {
        if (uri == null || uri.scheme != SCHEME || uri.host != HOST_MP3) return null
        return SessionPolicy.mp3UrlForFile(uri.lastPathSegment)
    }

    /**
     * The audio id of a `cyberjuke://` URI ([SessionPolicy.isValidAudioId]): the video id of a
     * YouTube one, `mp3:<file>` of a Jukebox MP3, else null. What the listening cache, the
     * liked saver and the gate know a track by.
     */
    fun audioIdOf(uri: Uri?): String? {
        ytIdOf(uri)?.let { return it }
        if (uri == null || uri.scheme != SCHEME || uri.host != HOST_MP3) return null
        return SessionPolicy.mp3AudioId(uri.lastPathSegment)
    }

    /** The item's audio id ([audioIdOf]): its video id, else its MP3's (from the URI or the metadata). */
    fun audioIdOf(item: MediaItem?): String? =
        ytIdOf(item) ?: SessionPolicy.mp3AudioId(SessionPolicy.mp3FileOf(mp3UrlOf(item)))

    /** The item is a Jukebox MP3 ([mp3UrlOf]). */
    fun isMp3(item: MediaItem?): Boolean = mp3UrlOf(item) != null

    /**
     * The item's MP3 link: from its URI; an item without one (a controller's copy) that isn't
     * a video, from [TrackExtras] ([SessionPolicy.mp3LinkOf]). Never in its metadata: other
     * apps read that (the platform session copies its extras).
     */
    fun mp3UrlOf(item: MediaItem?): String? {
        if (item == null) return null
        val uri = item.localConfiguration?.uri
        return SessionPolicy.mp3LinkOf(
            hasUri = uri != null,
            uriLink = mp3UrlOf(uri),
            ytIdExtra = item.mediaMetadata.extras?.getString(EXTRA_YT_ID),
            keptLink = if (uri == null) TrackExtras.get(item.mediaId)?.mp3 else null,
        )
    }

    /** ytId from the URI, falling back to the metadata extras. */
    fun ytIdOf(item: MediaItem?): String? {
        if (item == null) return null
        return ytIdOf(item.localConfiguration?.uri)
            ?: item.mediaMetadata.extras?.getString(EXTRA_YT_ID)
    }
}

/**
 * Per-track data the web gave us that other apps must not see (S1): the poster (`by`), the
 * post URL and a Jukebox MP3's latex.gg link. MediaMetadata extras are readable by every
 * connected controller, so these live here, keyed by mediaId, instead. Read back for the last
 * session and the `tracks` event (membersOnly must survive both, or a sign-out could miss a
 * restored members-only track). A Global song's credited artists ride along too (not
 * private, but kept off the controllers' metadata).
 */
internal object TrackExtras {
    /**
     * [restored]: from the last session, not (yet) from the page, which may not know it.
     * [mp3]: the MP3's link, as rebuilt from its file name ([SessionPolicy.mp3UrlForFile]).
     */
    data class Extra(
        val by: String? = null,
        val postUrl: String? = null,
        val membersOnly: Boolean = false,
        val restored: Boolean = false,
        val mp3: String? = null,
        /** A Global song's credited artists and their channels (NativeTrack `artists`). */
        val artists: List<YtMusic.Credit> = emptyList(),
        val genre: String? = null,
        val nsfw: Boolean = false,
    )

    /** A bounded LRU, far above what one session holds (a 2000-track list, plus queued and autoplay tracks). */
    private const val MAX = 20_000
    private val map = object : LinkedHashMap<String, Extra>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Extra>?) = size > MAX
    }

    fun put(mediaId: String, extra: Extra) {
        synchronized(map) { if (extra == Extra()) map.remove(mediaId) else map[mediaId] = extra }
    }

    fun get(mediaId: String): Extra? = synchronized(map) { map[mediaId] }
}

/** A bridge call over a size cap (K6): rejected with code TOO_LARGE. */
internal class TooLargeException(message: String) : IllegalArgumentException(message)

/**
 * Size caps on what the bridge accepts (K6): at most [MAX_ITEMS] tracks or ids per call and
 * [MAX_STRING] characters per string. Pure (BridgeLimitsTest).
 */
internal object BridgeLimits {
    const val MAX_ITEMS = 2000
    const val MAX_STRING = 2000

    fun checkCount(n: Int, what: String) {
        if (n > MAX_ITEMS) throw TooLargeException("TOO_LARGE: $n $what (max $MAX_ITEMS)")
    }

    fun checkString(s: String?, what: String): String? {
        if (s != null && s.length > MAX_STRING) {
            throw TooLargeException("TOO_LARGE: $what is ${s.length} characters (max $MAX_STRING)")
        }
        return s
    }

    /** The track count and every string value of a NativeTrack[] JSON array. */
    fun checkTracks(arr: JSONArray?) {
        if (arr == null) return
        checkCount(arr.length(), "tracks")
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            for (key in o.keys()) {
                val v = o.opt(key)
                if (v is String) checkString(v, "track.$key")
            }
        }
    }

    /** A string array (ids): count and lengths. Non-strings are an error. */
    fun idsOf(arr: JSONArray?): List<String> {
        if (arr == null) return emptyList()
        checkCount(arr.length(), "ids")
        return (0 until arr.length()).map { i ->
            val v = arr.opt(i) as? String ?: throw IllegalArgumentException("ids[$i] is not a string")
            checkString(v, "ids[$i]")!!
        }
    }
}

/** NativeTrack JSON (the TS contract) to MediaItems; used by the plugin and the service. */
internal object JukeTracks {
    /** Throws [TooLargeException] over the caps, IllegalArgumentException on a bad track. */
    fun parse(arr: JSONArray?): List<MediaItem> {
        if (arr == null) return emptyList()
        BridgeLimits.checkTracks(arr)
        val tracks = (0 until arr.length()).map { arr.getJSONObject(it) }
        val items = tracks.map { toMediaItem(it) }
        AudioCache.markMembers(membersOf(tracks))
        return items
    }

    /**
     * The audio ids of the members-only ones among these valid tracks (a local song has none):
     * tagged in the listening cache, so a sign-out removes them (an MP3's too). Marked once per
     * list, so a long one queues one Background task, not one per track.
     */
    fun membersOf(tracks: List<JSONObject>): List<String> = tracks.filter { it.optBoolean("membersOnly", false) }.mapNotNull {
        when (val p = checked(it).second) {
            is SessionPolicy.Playable.Yt -> p.id
            is SessionPolicy.Playable.Mp3 -> SessionPolicy.mp3AudioId(p.file)
            is SessionPolicy.Playable.Local -> null
        }
    }

    /**
     * The checks of [parse], with none of its side effects ([TrackExtras], the listening cache):
     * the track count. The plugin validates with it, so a list is parsed once, in the service.
     * Throws as [parse].
     */
    fun validate(arr: JSONArray?): Int {
        if (arr == null) return 0
        BridgeLimits.checkTracks(arr)
        for (i in 0 until arr.length()) checked(arr.getJSONObject(i))
        return arr.length()
    }

    /** A track's id and what it plays ([SessionPolicy.playableOf]); IllegalArgumentException naming a bad field. */
    private fun checked(o: JSONObject): Pair<String, SessionPolicy.Playable> {
        val id = o.str("id") ?: throw IllegalArgumentException("track.id missing")
        return id to SessionPolicy.playableOf(o.str("ytId"), o.str("mp3"), id.takeIf { o.optBoolean("local", false) })
    }

    /**
     * [restored]: a track of the last session (see [TrackExtras.Extra.restored]). A track plays
     * a YouTube video (`ytId`) or, with `ytId` "", a Jukebox MP3 (`mp3`, a latex.gg link):
     * [SessionPolicy.playableOf]. An MP3's link stays in [TrackExtras], out of its metadata.
     * A members-only track's audio is the caller's to mark ([membersOf]).
     */
    fun toMediaItem(o: JSONObject, restored: Boolean = false): MediaItem {
        val (id, playable) = checked(o)
        val ytId = (playable as? SessionPolicy.Playable.Yt)?.id
        val mp3File = (playable as? SessionPolicy.Playable.Mp3)?.file
        val local = playable is SessionPolicy.Playable.Local
        val uri = when (playable) {
            is SessionPolicy.Playable.Yt -> JukeUris.forYt(playable.id)
            is SessionPolicy.Playable.Mp3 -> JukeUris.forMp3File(playable.file)
            is SessionPolicy.Playable.Local -> JukeUris.forLocal(playable.id)
        }
        // A local song's cover is the phone's own, never a link from the page.
        val artwork = if (local) {
            JukeUris.forLocalArt(id).takeIf { LocalLibrary.songs[id]?.cover == true }
        } else {
            o.str("artworkUrl")?.takeIf { SessionPolicy.isAllowedArtwork(it) }?.let { Uri.parse(it) }
        }
        TrackExtras.put(
            id,
            TrackExtras.Extra(
                by = o.str("by"),
                postUrl = o.str("postUrl"),
                membersOnly = o.optBoolean("membersOnly", false),
                restored = restored,
                mp3 = SessionPolicy.mp3UrlForFile(mp3File),
                artists = MusicText.creditsOf(o.optJSONArray("artists")),
                genre = o.str("genre"),
                nsfw = o.optBoolean("nsfw", false),
            ),
        )
        val extras = Bundle().apply { ytId?.let { putString(JukeUris.EXTRA_YT_ID, it) } }
        val metadata = MediaMetadata.Builder()
            .setTitle(o.str("title"))
            .setArtist(o.str("artist"))
            // The album it was opened from, if any: Crossfade leaves two tracks of one album alone.
            // Read back for the last session and the `tracks` event, so the rule survives a restart.
            .setAlbumTitle(o.str("album"))
            .setArtworkUri(artwork)
            .setExtras(extras)
            .build()
        return MediaItem.Builder()
            .setMediaId(id)
            .setUri(uri)
            .setMediaMetadata(metadata)
            .build()
    }

    /** The CI test tone ([LaunchOptions.CI_TONE]): queued by the plugin, restored with what the last session saved of it. */
    fun ciTone(id: String = LaunchOptions.CI_TONE, title: String? = "CI test tone", artist: String? = "CyberJuke"): MediaItem =
        MediaItem.Builder()
            .setMediaId(id)
            .setUri(JukeUris.forYt(LaunchOptions.CI_TONE))
            .setMediaMetadata(MediaMetadata.Builder().setTitle(title).setArtist(artist).build())
            .build()

    private fun JSONObject.str(key: String): String? =
        if (isNull(key)) null else optString(key).takeIf { it.isNotEmpty() }
}

/**
 * Identifies the JukePlayer plugin's MediaController to PlaybackService (S1): a random token,
 * made once per process, sent in the controller's connection hints. Both live in the app
 * process, so nothing outside it ever sees the token; the service grants the private queue
 * commands only to a controller that presents it ([SessionPolicy.grant]).
 */
internal object ControllerKey {
    const val HINT = "io.github.iamandelib.cyberjuke.CONTROLLER_KEY"

    val token: String by lazy {
        val bytes = ByteArray(32)
        SecureRandom().nextBytes(bytes)
        bytes.joinToString("") { "%02x".format(it) }
    }

    /** Connection hints for the plugin's MediaController.Builder. */
    fun hints(): Bundle = Bundle().apply { putString(HINT, token) }

    fun of(hints: Bundle?): String? = hints?.getString(HINT)
}

/**
 * In-process bridge from PlaybackService to JukePlayerPlugin (both live in the app process).
 * Listeners are invoked on the main thread.
 */
internal object PlayerBus {
    /**
     * [network]: the connection failed, not the track (the web says so instead of naming the
     * track); [resumes]: playback picks up by itself once the network is back.
     */
    fun interface TrackErrorListener {
        fun onTrackError(trackId: String, message: String, skipped: Boolean, network: Boolean, resumes: Boolean)
    }

    /** NewPipe could not parse YouTube's answer (YouTube changed something). Any thread. */
    fun interface ExtractorBrokenListener {
        fun onExtractorBroken(message: String)
    }

    private val listeners = CopyOnWriteArraySet<TrackErrorListener>()
    private val brokenListeners = CopyOnWriteArraySet<ExtractorBrokenListener>()

    /** The app's page is there: it has asked for the player's state, and hears what plays from then on. */
    @Volatile
    var hasPage = false

    fun add(l: TrackErrorListener) {
        listeners.add(l)
    }

    fun remove(l: TrackErrorListener) {
        listeners.remove(l)
    }

    fun addBroken(l: ExtractorBrokenListener) {
        brokenListeners.add(l)
    }

    fun removeBroken(l: ExtractorBrokenListener) {
        brokenListeners.remove(l)
    }

    fun emitTrackError(trackId: String, message: String, skipped: Boolean, network: Boolean = false, resumes: Boolean = false) {
        listeners.forEach { it.onTrackError(trackId, message, skipped, network, resumes) }
    }

    fun emitExtractorBroken(message: String) {
        brokenListeners.forEach { it.onExtractorBroken(message) }
    }
}
