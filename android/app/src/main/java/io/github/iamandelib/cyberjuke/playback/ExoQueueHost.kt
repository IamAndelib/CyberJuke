package io.github.iamandelib.cyberjuke.playback

import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.exoplayer.ExoPlayer

/**
 * [QueueHost] over the service's ExoPlayer: the queue ([NativeQueue]) acts through it. [player]
 * gives the one the service has now (a crossfade swaps it: PlaybackService.adopt).
 */
internal class ExoQueueHost(private val player: () -> ExoPlayer) : QueueHost<MediaItem> {
    private val p: ExoPlayer get() = player()

    override val count: Int get() = p.mediaItemCount
    override val currentIndex: Int get() = if (p.mediaItemCount == 0) -1 else p.currentMediaItemIndex

    override fun idAt(index: Int): String = p.getMediaItemAt(index).mediaId

    override fun itemAt(index: Int): MediaItem = p.getMediaItemAt(index)

    override fun moveItem(from: Int, to: Int) = p.moveMediaItem(from, to)

    override fun insert(at: Int, items: List<MediaItem>, auto: Boolean) = p.addMediaItems(at, items.map { tagged(it, auto) })

    override fun setItems(items: List<MediaItem>, start: Int, positionMs: Long, auto: List<Boolean>) {
        if (items.isEmpty()) {
            p.clearMediaItems()
            return
        }
        p.setMediaItems(items.mapIndexed { k, item -> tagged(item, auto[k]) }, start, positionMs.coerceAtLeast(0L))
    }

    override fun removeAt(index: Int) = p.removeMediaItem(index)

    override fun replaceRange(from: Int, to: Int, items: List<MediaItem>, auto: List<Boolean>) =
        p.replaceMediaItems(from, to, items.mapIndexed { k, item -> tagged(item, auto[k]) })

    override fun replaceAt(index: Int, item: MediaItem) = p.replaceMediaItem(index, item)

    // Only the metadata changes: Media3 updates the item in place.
    override fun setAutoAt(index: Int, auto: Boolean) = p.replaceMediaItem(index, tagged(p.getMediaItemAt(index), auto))

    override fun seekTo(index: Int) = p.seekTo(index, 0L)

    /** [item] with its [QueueCommands.EXTRA_AUTOPLAY] extra set to [auto]. */
    private fun tagged(item: MediaItem, auto: Boolean): MediaItem {
        val extras = item.mediaMetadata.extras
        if ((extras?.getBoolean(QueueCommands.EXTRA_AUTOPLAY, false) == true) == auto) return item
        val edited = Bundle(extras ?: Bundle.EMPTY).apply {
            if (auto) putBoolean(QueueCommands.EXTRA_AUTOPLAY, true) else remove(QueueCommands.EXTRA_AUTOPLAY)
        }
        return item.buildUpon().setMediaMetadata(item.mediaMetadata.buildUpon().setExtras(edited).build()).build()
    }
}
