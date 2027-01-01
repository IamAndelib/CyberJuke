package io.github.iamandelib.cyberjuke.playback

import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer

/**
 * [QueueHost] over the service's ExoPlayer: the queue ([NativeQueue]) acts through it. [player]
 * gives the one the service has now (a crossfade swaps it: PlaybackService.adopt). [stopped]: an edit left nothing to play.
 */
internal class ExoQueueHost(private val stopped: () -> Unit, private val player: () -> ExoPlayer) : QueueHost<MediaItem> {
    private val p: ExoPlayer get() = player()

    override val count: Int get() = p.mediaItemCount
    override val currentIndex: Int get() = if (p.mediaItemCount == 0) -1 else p.currentMediaItemIndex

    override fun itemAt(index: Int): MediaItem = p.getMediaItemAt(index)

    override fun moveItem(from: Int, to: Int) = p.moveMediaItem(from, to)

    override fun insert(at: Int, items: List<MediaItem>, kind: MusicQueue.Kind) = p.addMediaItems(at, items.map { tagged(it, kind) })

    override fun setItems(items: List<MediaItem>, start: Int, positionMs: Long, kinds: List<MusicQueue.Kind>) {
        if (items.isEmpty()) {
            p.clearMediaItems()
            return
        }
        p.setMediaItems(items.mapIndexed { k, item -> tagged(item, kinds[k]) }, start, positionMs.coerceAtLeast(0L))
    }

    override fun removeAt(index: Int) = p.removeMediaItem(index)

    override fun replaceRange(from: Int, to: Int, items: List<MediaItem>, kinds: List<MusicQueue.Kind>) =
        p.replaceMediaItems(from, to, items.mapIndexed { k, item -> tagged(item, kinds[k]) })

    override fun replaceAt(index: Int, item: MediaItem) = p.replaceMediaItem(index, item)

    override fun kindAt(index: Int): MusicQueue.Kind = kindOf(p.getMediaItemAt(index))

    // Only the metadata changes: Media3 updates the item in place, the playing one too (same window, no transition).
    override fun setKindAt(index: Int, kind: MusicQueue.Kind) = p.replaceMediaItem(index, tagged(p.getMediaItemAt(index), kind))

    // The playing item's own source (localConfiguration: the same URI and cache key) with the new item's metadata: Media3
    // updates it in place (canUpdateMediaItem), as for a retag; no re-prepare, no transition.
    override fun adopt(index: Int, item: MediaItem, kind: MusicQueue.Kind) =
        p.replaceMediaItem(index, tagged(p.getMediaItemAt(index).buildUpon().setMediaMetadata(item.mediaMetadata).build(), kind))

    override val positionMs: Long get() = p.currentPosition

    override fun seekTo(index: Int, positionMs: Long) = p.seekTo(index, positionMs)

    override val ended: Boolean get() = p.playbackState == Player.STATE_ENDED

    override fun pause() {
        p.pause()
        stopped()
    }

    /**
     * [item] with its [QueueCommands.EXTRA_AUTOPLAY], [QueueCommands.EXTRA_QUEUED] and [QueueCommands.EXTRA_ONCE] extras set
     * for [kind], and its MediaItem tag ([itemTagOf]).
     */
    private fun tagged(item: MediaItem, kind: MusicQueue.Kind): MediaItem {
        val itemTag = itemTagOf(kind)
        val extras = item.mediaMetadata.extras
        val tags = mapOf(
            QueueCommands.EXTRA_AUTOPLAY to (kind == MusicQueue.Kind.AUTO),
            QueueCommands.EXTRA_QUEUED to (kind == MusicQueue.Kind.QUEUED),
            QueueCommands.EXTRA_ONCE to (kind == MusicQueue.Kind.ONCE),
        )
        if (item.localConfiguration?.tag == itemTag && tags.all { (key, on) -> (extras?.getBoolean(key, false) == true) == on }) return item
        val edited = Bundle(extras ?: Bundle.EMPTY).apply {
            for ((key, on) in tags) if (on) putBoolean(key, true) else remove(key)
        }
        return item.buildUpon().setTag(itemTag).setMediaMetadata(item.mediaMetadata.buildUpon().setExtras(edited).build()).build()
    }
}

/** An item's kind, by the extras [ExoQueueHost] sets ([QueueCommands.EXTRA_AUTOPLAY] and the others). */
internal fun kindOf(item: MediaItem): MusicQueue.Kind {
    val extras = item.mediaMetadata.extras
    return when {
        extras?.getBoolean(QueueCommands.EXTRA_AUTOPLAY, false) == true -> MusicQueue.Kind.AUTO
        extras?.getBoolean(QueueCommands.EXTRA_QUEUED, false) == true -> MusicQueue.Kind.QUEUED
        extras?.getBoolean(QueueCommands.EXTRA_ONCE, false) == true -> MusicQueue.Kind.ONCE
        else -> MusicQueue.Kind.LIST
    }
}

/**
 * The MediaItem tag ([MediaItem.Builder.setTag]) of an item of [kind]. MediaMetadata.equals ignores the extras, so a change
 * of them alone leaves the timeline equal: the player raises no timeline change, and the session keeps sending its
 * controllers (the page's, StateEncoder) the old items. The tag is part of MediaItem.equals, so a retag changes the
 * timeline. Progressive and HLS sources, the only ones built, update in place whatever the tag (canUpdateMediaItem).
 */
internal fun itemTagOf(kind: MusicQueue.Kind): Any = kind
