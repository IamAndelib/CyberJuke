package io.github.iamandelib.cyberjuke.playback

import com.google.common.util.concurrent.Futures
import io.github.iamandelib.cyberjuke.findCause
import io.github.iamandelib.cyberjuke.local.LocalLibrary
import android.graphics.Bitmap
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.BitmapLoader
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.HttpDataSource
import com.google.common.util.concurrent.ListenableFuture

/**
 * The notification's and lock screen's art: a saved song's cover from the phone ([ArtStore]),
 * else [inner]'s (Media3's, from the network), asked again a few times when the network failed it and its
 * song still plays: Media3 caches whatever this gives, a failure too (MediaSession.Builder.setBitmapLoader),
 * so the notification and the widget had no cover until the next song. Main thread, as the session asks.
 */
@OptIn(UnstableApi::class)
internal class SavedArtBitmapLoader(private val inner: BitmapLoader) : BitmapLoader {
    private fun saved(uri: Uri): Uri? =
        // A local song's cover, kept with the song list; else a saved liked song's.
        JukeUris.localArtIdOf(uri)?.let { id -> LocalLibrary.coverFile(id)?.let { Uri.fromFile(it) } }
            ?: ArtStore.files?.fileFor("GET", uri.toString())?.let { Uri.fromFile(it) }

    override fun supportsMimeType(mimeType: String) = inner.supportsMimeType(mimeType)

    override fun decodeBitmap(data: ByteArray): ListenableFuture<Bitmap> = inner.decodeBitmap(data)

    private val handler = Handler(Looper.getMainLooper())

    /** Counts the covers asked for: only the last is tried again. */
    @Volatile
    private var asked = 0

    /** The player is going: nothing is tried again. */
    fun stop() {
        asked++
    }

    override fun loadBitmap(uri: Uri): ListenableFuture<Bitmap> {
        val mine = ++asked
        saved(uri)?.let { return inner.loadBitmap(it) }
        // A local cover that isn't kept (any more): nothing to fetch for our own scheme.
        if (JukeUris.localArtIdOf(uri) != null) return Futures.immediateFailedFuture(java.io.FileNotFoundException("No cover"))
        return retrying(
            RETRY_MS,
            later = { ms, task -> handler.postDelayed(task, ms) },
            // No such picture (404): asking again won't help.
            worthIt = { t -> asked == mine && (t.findCause<HttpDataSource.InvalidResponseCodeException>()?.responseCode ?: 500) >= 500 },
        ) { inner.loadBitmap(uri) }
    }

    // Not left to the interface's default on [inner], which would ask the network, not [loadBitmap]. Without an address,
    // the picture inside the file (a local song's).
    override fun loadBitmapFromMetadata(metadata: MediaMetadata): ListenableFuture<Bitmap>? =
        metadata.artworkUri?.let { loadBitmap(it) } ?: inner.loadBitmapFromMetadata(metadata)

    private companion object {
        val RETRY_MS = listOf(10_000L, 60_000L, 5 * 60_000L)
    }
}
