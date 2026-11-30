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

    override fun itemAt(index: Int): MediaItem = p.getMediaItemAt(index)

    override fun moveItem(from: Int, to: Int) = p.moveMediaItem(from, to)

    override fun insert(at: Int, items: List<MediaItem>, tag: MusicQueue.Tag) = p.addMediaItems(at, items.map { tagged(it, tag) })

    override fun setItems(items: List<MediaItem>, start: Int, positionMs: Long, tags: List<MusicQueue.Tag>) {
        if (items.isEmpty()) {
            p.clearMediaItems()
            return
        }
        p.setMediaItems(items.mapIndexed { k, item -> tagged(item, tags[k]) }, start, positionMs.coerceAtLeast(0L))
    }

    override fun removeAt(index: Int) = p.removeMediaItem(index)

    override fun replaceRange(from: Int, to: Int, items: List<MediaItem>, tags: List<MusicQueue.Tag>) =
        p.replaceMediaItems(from, to, items.mapIndexed { k, item -> tagged(item, tags[k]) })

    override fun replaceAt(index: Int, item: MediaItem) = p.replaceMediaItem(index, item)

    override fun tagAt(index: Int): MusicQueue.Tag {
        val extras = p.getMediaItemAt(index).mediaMetadata.extras
        val kind = when {
            extras?.getBoolean(QueueCommands.EXTRA_AUTOPLAY, false) == true -> MusicQueue.Kind.AUTO
            extras?.getBoolean(QueueCommands.EXTRA_QUEUED, false) == true -> MusicQueue.Kind.QUEUED
            extras?.getBoolean(QueueCommands.EXTRA_ONCE, false) == true -> MusicQueue.Kind.ONCE
            else -> MusicQueue.Kind.LIST
        }
        return MusicQueue.Tag(kind, extras?.getBoolean(QueueCommands.EXTRA_HEARD, false) == true)
    }

    // Only the metadata changes: Media3 updates the item in place, the playing one too (same window, no transition).
    override fun setTagAt(index: Int, tag: MusicQueue.Tag) = p.replaceMediaItem(index, tagged(p.getMediaItemAt(index), tag))

    override fun seekTo(index: Int) = p.seekTo(index, 0L)

    /**
     * [item] with its [QueueCommands.EXTRA_AUTOPLAY], [QueueCommands.EXTRA_QUEUED] and [QueueCommands.EXTRA_ONCE] extras set
     * for [tag]'s kind, and [QueueCommands.EXTRA_HEARD] for whether it was heard (D25); and its MediaItem tag ([itemTagOf]).
     */
    private fun tagged(item: MediaItem, tag: MusicQueue.Tag): MediaItem {
        val itemTag = itemTagOf(tag)
        val extras = item.mediaMetadata.extras
        val kind = tag.kind
        val tags = mapOf(
            QueueCommands.EXTRA_AUTOPLAY to (kind == MusicQueue.Kind.AUTO),
            QueueCommands.EXTRA_QUEUED to (kind == MusicQueue.Kind.QUEUED),
            QueueCommands.EXTRA_ONCE to (kind == MusicQueue.Kind.ONCE),
            QueueCommands.EXTRA_HEARD to tag.heard,
        )
        if (item.localConfiguration?.tag == itemTag && tags.all { (key, on) -> (extras?.getBoolean(key, false) == true) == on }) return item
        val edited = Bundle(extras ?: Bundle.EMPTY).apply {
            for ((key, on) in tags) if (on) putBoolean(key, true) else remove(key)
        }
        return item.buildUpon().setTag(itemTag).setMediaMetadata(item.mediaMetadata.buildUpon().setExtras(edited).build()).build()
    }
}

/**
 * The MediaItem tag ([MediaItem.Builder.setTag]) of an item tagged [tag]. MediaMetadata.equals ignores the extras, so a change
 * of them alone leaves the timeline equal: the player raises no timeline change, and the session keeps sending its
 * controllers (the page's, StateEncoder) the old items. The tag is part of MediaItem.equals, so a retag changes the
 * timeline. Progressive and HLS sources, the only ones built, update in place whatever the tag (canUpdateMediaItem).
 */
internal fun itemTagOf(tag: MusicQueue.Tag): Any = tag
