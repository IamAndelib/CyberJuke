package io.github.iamandelib.cyberjuke.playback

import androidx.media3.common.Player
import kotlin.random.Random

/** Pure helpers for reordering the playlist. No Android types, so they are unit-tested on the plain JVM (QueueOrderTest). */
internal object QueueOrder {

    /** [order] holds every index in 0 until [n] exactly once. */
    fun isPermutation(order: IntArray, n: Int): Boolean {
        if (order.size != n) return false
        val seen = BooleanArray(n)
        for (i in order) {
            if (i !in 0 until n || seen[i]) return false
            seen[i] = true
        }
        return true
    }

    /**
     * Moves (`from` to `to`, Player.moveMediaItem semantics: the item ends up at `to`) that turn
     * the playlist 0..n-1 into [target], a permutation of 0..n-1. Selection-style: a position
     * that already holds the right item costs nothing, so it takes fewer than n moves. Returns an
     * empty list if [target] is not a permutation. A list that kept its order costs O(n): the
     * item already at p is not looked for.
     */
    fun moves(target: IntArray): List<Pair<Int, Int>> {
        val n = target.size
        if (!isPermutation(target, n)) return emptyList()
        val list = (0 until n).toMutableList()
        val out = ArrayList<Pair<Int, Int>>()
        for (p in 0 until n) {
            val at = if (list[p] == target[p]) p else list.indexOf(target[p])
            if (at != p) {
                list.add(p, list.removeAt(at))
                out.add(at to p)
            }
        }
        return out
    }

    /**
     * Where Previous goes from [current] (P1): the nearest [playable] item before it (online any, offline a saved one), else
     * under [repeatAll] from the first of [count] the last if it plays (Media3's previousMediaItemIndex); -1 restarts the
     * song, as from past [maxMs] in (Media3's maxSeekToPreviousPosition).
     */
    fun previous(current: Int, count: Int, repeatAll: Boolean, positionMs: Long, maxMs: Long, playable: (Int) -> Boolean): Int {
        if (current !in 0 until count || positionMs > maxMs) return -1
        return (current - 1 downTo 0).firstOrNull(playable) ?: (count - 1).takeIf { repeatAll && current == 0 && count > 1 && playable(it) } ?: -1
    }
}

/**
 * Where this player's Previous goes from [positionMs] in ([QueueOrder.previous]), to a [playable] item; -1 restarts the
 * song. Offline, the service's Previous for every controller; and the page's, which seeks there itself so a
 * MediaController doesn't first show the item before (its seekToPrevious predicts Media3's own).
 */
internal fun Player.previousTarget(positionMs: Long = currentPosition, playable: (Int) -> Boolean): Int =
    QueueOrder.previous(currentMediaItemIndex, mediaItemCount, repeatMode == Player.REPEAT_MODE_ALL, positionMs, maxSeekToPreviousPosition, playable)

/**
 * The playlist operations [NativeQueue] needs; [ExoQueueHost] implements them over ExoPlayer and
 * QueueRulesTest over a fake with ExoPlayer's semantics. The playlist order is the play order: the
 * player's shuffle order is always ShuffleOrder.UnshuffledShuffleOrder.
 */
internal interface QueueHost<T> {
    val count: Int

    /** -1 when the playlist is empty. */
    val currentIndex: Int

    fun itemAt(index: Int): T

    fun moveItem(from: Int, to: Int)

    /** Inserts [items] at [at] (at most [count]), tagged with [kind]. */
    fun insert(at: Int, items: List<T>, kind: MusicQueue.Kind)

    /** Replaces the playlist, item k tagged with [kinds][k]; [start] becomes current at [positionMs]. */
    fun setItems(items: List<T>, start: Int, positionMs: Long, kinds: List<MusicQueue.Kind>)

    fun removeAt(index: Int)

    /**
     * Replaces the items in [from] until [to] with [items], item k tagged with [kinds][k]
     * (Player.replaceMediaItems: one timeline change). Never a range with the playing item.
     */
    fun replaceRange(from: Int, to: Int, items: List<T>, kinds: List<MusicQueue.Kind>)

    /**
     * Swaps the item at [index] for [item] (Player.replaceMediaItem). With another source Media3
     * adds it after the old one and removes the old one: if it was playing, playback moves on to it,
     * at its start ([NativeQueue.replace] puts it back where it was).
     */
    fun replaceAt(index: Int, item: T)

    /** The kind the item at [index] is tagged with. */
    fun kindAt(index: Int): MusicQueue.Kind

    /** Tags the item at [index] with [kind] (the playing one too: QB4); playback isn't touched. */
    fun setKindAt(index: Int, kind: MusicQueue.Kind)

    /**
     * The item at [index] (the same song) takes [item]'s details (a new list's: its album, for Crossfade and the saved
     * session) and [kind]'s tag, keeping its own source: Player.replaceMediaItem in place, so playback isn't touched.
     */
    fun adopt(index: Int, item: T, kind: MusicQueue.Kind)

    /** The playing item's position (Player.getCurrentPosition). */
    val positionMs: Long

    /** A jump to [index] at [positionMs] (Player.seekTo). */
    fun seekTo(index: Int, positionMs: Long = 0L)

    /** The player has ended (Player.STATE_ENDED); masked at once after an edit, as Media3 resolves it. */
    val ended: Boolean

    /** Pauses (Player.pause): a seek after it doesn't start playback. */
    fun pause()
}

/**
 * The play queue on the player: [MusicQueue] (the rules shared with the web,
 * tests/spec/queue-rules.json) mirrored onto [host]'s playlist. Each operation runs on the model,
 * then the same change goes to the host: removals and inserts at the model's indices, and for a
 * reorder the two ranges around the playing item replaced (or [QueueOrder.moves], for a move or
 * two, or with the playing item gone). Afterwards the host's ids are the model's. Navigation (Next,
 * Previous, a song's end, repeat's wrap) is the player's own over its playlist; [onTransition]
 * tells the model, then puts the queued songs back right after the new song on the host too
 * (QB3, QB4). Not thread-safe: call it on the player's thread.
 *
 * [settle] runs before Add to queue, Undo, a shuffle and ✕ on the playing song (a
 * crossfade's incoming song takes over first: Crossfader.settle); the other edits don't (✕ on
 * another song, a move, the removals, a batch at the end), so the crossfade drops or keeps the
 * incoming song by itself. [changed] runs once after
 * an operation changed the playlist, however many timeline events its steps raised (a reorder is
 * at most two moves or two replaced ranges).
 */
internal class NativeQueue<T>(
    private val host: QueueHost<T>,
    private val idOf: (T) -> String,
    random: Random = Random.Default,
    private val settle: () -> Unit = {},
    private val changed: () -> Unit = {},
) {
    private val model = MusicQueue(idOf, random)

    /** In an operation: the host's own callbacks on the way (a transition as the playing item goes) are ours. */
    private var busy = false

    /** Tests only: the model's entries, in play order (the host's items). */
    val entries: List<MusicQueue.Entry<T>> get() = model.entries

    /**
     * A new list (S1), replacing the whole queue; with [shuffled] (a Shuffle button) shuffled from [start] (SH1).
     * With [keep] (the song playing, tapped in another list) and the list starting on that song, its item stays in the
     * player where it is ([reanchor]): no re-prepare, no gap, [positionMs] not needed. Returns whether it was kept.
     * Otherwise the playlist is replaced, at [positionMs], or at 0 after the list played to its end (the page's
     * position is then about the song's length: it would be skipped at once).
     */
    fun setList(items: List<T>, start: Int, positionMs: Long = 0L, shuffled: Boolean = false, keep: Boolean = false): Boolean {
        val kept = quiet {
            val cur = host.currentIndex
            val ended = host.ended
            val playing = if (keep && cur >= 0 && !ended) host.itemAt(cur) else null
            model.setQueue(items, start, shuffled)
            val anchor = playing != null && items.getOrNull(start)?.let(idOf) == idOf(playing)
            if (anchor) reanchor(cur) else setHost(if (ended) 0L else positionMs)
            anchor
        }
        changed()
        return kept
    }

    /**
     * The host's playlist made the model's around the playing item at [cur], which the model has at its current
     * index: the ranges after and before it replaced (Player.replaceMediaItems, never the playing item), then the
     * playing item takes the new list's details and tag in place ([QueueHost.adopt]).
     */
    private fun reanchor(cur: Int) {
        val e = model.entries
        val at = model.currentIndex
        val after = e.drop(at + 1)
        if (host.count > cur + 1 || after.isNotEmpty()) host.replaceRange(cur + 1, host.count, after.map { it.item }, after.map { it.kind })
        val before = e.take(at)
        if (cur > 0 || before.isNotEmpty()) host.replaceRange(0, cur, before.map { it.item }, before.map { it.kind })
        host.adopt(at, e[at].item, e[at].kind)
    }

    /**
     * A saved session put back: [items] in play order, [kinds] one per item, [start] current at
     * [positionMs]; while [shuffled], [original] (indices into [items]) is the list order for shuffle off.
     */
    fun restoreSession(items: List<T>, kinds: List<MusicQueue.Kind>, start: Int, positionMs: Long, shuffled: Boolean, original: IntArray?) {
        require(kinds.size == items.size) { "one kind per item" }
        quiet {
            model.restoreState(items.mapIndexed { i, it -> MusicQueue.Entry(i.toLong(), it, kinds[i]) }, start, shuffled, original?.map { it.toLong() })
            // R2 on what came back: the player's repeat is set first (PlaybackService.restoreLastSession).
            model.setRepeat(model.repeatAll)
            setHost(positionMs)
        }
        changed()
    }

    private fun setHost(positionMs: Long) =
        host.setItems(model.entries.map { it.item }, model.currentIndex.coerceAtLeast(0), positionMs, model.entries.map { it.kind })

    /** Autoplay songs ([auto]) or a radio's next songs, at the end (SH3). */
    fun addBatch(items: List<T>, auto: Boolean): Unit = edit(Unit) { model.addBatch(items, auto) }

    /** QB1, QB2; returns the index the first song landed at, or -1. */
    fun addToQueue(items: List<T>): Int = edit(-1, settles = true) { model.addToQueue(items) }

    /** The player's shuffle flag changed, whoever changed it (the app, the notification, a car): SH1, SH2. */
    fun onShuffleModeChanged(enabled: Boolean): Unit = edit(Unit, settles = enabled != model.isShuffled) { if (enabled != model.isShuffled) model.toggleShuffle() }

    /** The player's repeat mode changed: repeat all drops the autoplay songs but the playing one (R2). */
    fun onRepeatModeChanged(mode: Int): Unit = edit(Unit) { model.setRepeat(mode == Player.REPEAT_MODE_ALL) }

    /** The player moved to another item (a song's end, Next, Previous, a controller's jump): the queued songs stay next (QB3, QB4). */
    fun onTransition() {
        if (busy) return
        model.currentIndex = host.currentIndex
        // A track that faded in keeps the tag it had as the fade began: [clearQueued] may have left its copy in the list instead.
        model.entries.getOrNull(model.currentIndex)?.let { e ->
            if (host.kindAt(host.currentIndex) != e.kind) quiet { host.setKindAt(host.currentIndex, e.kind) }
        }
        edit(Unit) { model.keepQueuedNext() }
    }

    /**
     * A timeline event. Ours are mirrored and reported ([changed]) already; a list set around the
     * queue (a controller's setMediaItems: the debug builds' CI tone; an item a controller with full access adds or
     * removes) becomes the queue, unshuffled, all list songs, tags too, so the model never runs on a playlist it doesn't hold. By the count and the playing item's id
     * only: it runs on every event.
     */
    fun onPlaylistChanged() {
        if (busy || host.count == model.entries.size && holdsCurrent()) return
        quiet {
            model.setQueue(List(host.count) { host.itemAt(it) }, host.currentIndex, keepQueued = false)
            // The items keep their old tags (an item added or removed by another controller): they are list songs now.
            model.entries.forEachIndexed { i, e -> if (host.kindAt(i) != e.kind) host.setKindAt(i, e.kind) }
        }
        changed()
    }

    /** The host's playing item is the model's entry at its index (the model may not have heard of a transition yet). */
    private fun holdsCurrent(): Boolean {
        val i = host.currentIndex
        return i < 0 || idOf(host.itemAt(i)) == idOf(model.entries[i].item)
    }

    /** J1: plays [index] where it is (the playing row starts again). Returns whether the song now playing is autoplay. */
    fun skipTo(index: Int): Boolean {
        val playing = host.currentIndex
        val now = edit(-1) { model.skipTo(index) }
        if (now >= 0 && now == playing) host.seekTo(now)
        return model.entries.getOrNull(model.currentIndex)?.auto == true
    }

    /** J3, QB5. */
    fun move(from: Int, to: Int): Unit = edit(Unit) { model.move(from, to) }

    /**
     * J2: ✕. Returns the Undo token, 0 for none. Of the playing song mid-fade, the one fading in
     * takes over first and plays on where it is (D15): the song removed is then a played one.
     */
    fun remove(index: Int): Long = edit(0L, settles = index == model.currentIndex) {
        // The playing last song: paused on the list's first, as a list that played out (J2).
        if (model.stopsAt(index)) host.pause()
        model.removeAt(index)
    }

    /** QB9: Clear, the queued songs still to come. Returns the Undo token, 0 for none. */
    fun clearQueued(): Long = edit(0L) { model.clearQueued() }

    /**
     * J2, QB9: Undo by [remove]'s or [clearQueued]'s token; false when it is unknown (a new list started since) or an
     * autoplay song that can't come back (repeat all, or [autoplay] false: the setting is off), or a list song
     * with [list] false (a song's radio's similar song with Autoplay off, D28).
     */
    fun restore(token: Long, autoplay: Boolean = true, list: Boolean = true): Boolean =
        edit(false, settles = true) { model.restore(token, autoplay, list) }

    /** What [removeIds] did: [stopped] when the playing song went and nothing after it stayed. */
    data class Removal(val removed: Int, val stopped: Boolean)

    /**
     * K5: every entry with one of [ids] (with [autoOnly], every autoplay one); the playing one too (the next plays,
     * else the new last). Of the playing song mid-fade, the one fading in takes over where it is, as for ✕ (D15).
     */
    fun removeIds(ids: Set<String>, autoOnly: Boolean = false): Removal {
        val i = model.currentIndex
        val hit = { e: MusicQueue.Entry<T> -> idOf(e.item) in ids && (!autoOnly || e.auto) }
        val playing = model.entries.getOrNull(i)?.let(hit) == true
        val stopped = playing && model.entries.drop(i + 1).all(hit)
        return Removal(edit(0, settles = playing) { model.removeIds(ids, autoOnly) }, stopped)
    }

    /** A3: removes the autoplay songs still to come; returns how many went. */
    fun dropUpcomingAuto(): Int = edit(0) { model.dropUpcomingAuto() }

    /** D28: removes a song's radio's similar songs still to come; returns how many went. */
    fun dropUpcomingList(): Int = edit(0) { model.dropUpcomingList() }

    /** Songs after the playing one. */
    fun ahead(): Int = (model.entries.size - model.currentIndex - 1).coerceAtLeast(0)

    /** Autoplay songs after the playing one. */
    fun autoAhead(): Int = model.entries.drop(model.currentIndex + 1).count { it.auto }

    /** Keeps at most [keep] played autoplay songs, or played songs of any kind when [all]; returns how many went. */
    fun trimHistory(keep: Int, all: Boolean): Int = edit(0) { model.trimHistory(keep, all) }

    /**
     * The same song from another source (a fresh stream link, or its manifest): it keeps its place
     * and, if it was playing, stays the one playing where it was ([QueueHost.replaceAt]).
     */
    fun replace(index: Int, item: T) {
        if (busy || index !in 0 until host.count) return
        val playing = index == host.currentIndex
        val at = if (playing) host.positionMs else 0L
        quiet {
            host.replaceAt(index, item)
            model.replace(index, item)
            if (playing && (host.currentIndex != index || host.positionMs != at)) host.seekTo(index, at)
        }
        changed()
    }

    /** While shuffled, the list order as indices into [entries]; null when not shuffled. */
    fun originalIndices(): IntArray? {
        if (!model.isShuffled) return null
        val at = HashMap<Long, Int>()
        model.entries.forEachIndexed { i, e -> at[e.key] = i }
        return model.originalKeys().map(at::getValue).toIntArray()
    }

    private inline fun <R> quiet(op: () -> R): R {
        busy = true
        try {
            return op()
        } finally {
            busy = false
        }
    }

    /**
     * [op] on the model, mirrored onto the host, then [changed] if anything did (the model replaces
     * its lists on a change); [none] when called back from inside another operation.
     */
    private inline fun <R> edit(none: R, settles: Boolean = false, op: () -> R): R {
        if (busy) return none
        // Before the snapshot: a hand-over moves the current song (onTransition).
        if (settles) settle()
        val before = model.entries
        val at = model.currentIndex
        val same = { model.entries === before && model.currentIndex == at }
        // An edit that changed nothing (a move onto itself, nothing to remove) costs the host nothing.
        val ended = host.ended
        val r = quiet { op().also { if (!same()) mirror(before, before.getOrNull(at)?.key, ended) } }
        if (!same()) changed()
        return r
    }

    /**
     * Turns the host's playlist, [before], into the model's entries ([mirrorItems], unless they are
     * the same: then only the current index moved). Then the model's current item plays, if it
     * changed. If it didn't, the host still plays it at the model's index: moves keep the playing
     * item, and an edit removes or replaces it only when the model does. A song's end reaches the
     * model before any edit (Media3 tells the listeners as the player moves on: [onTransition]).
     * Media3 ends, on the first item, when the playing one goes with none to play after it (the last,
     * or under repeat one: removeMediaItemsInternal), so the model's is sought then too. A list that
     * had [ended] before the edit (it played out) doesn't start again by itself: paused at its start.
     */
    private fun mirror(before: List<MusicQueue.Entry<T>>, playing: Long?, ended: Boolean) {
        val after = model.entries
        if (after !== before) mirrorItems(before, after, playing)
        val now = after.getOrNull(model.currentIndex) ?: return
        if (now.key == playing || (host.currentIndex == model.currentIndex && !host.ended)) return
        if (ended) host.pause()
        host.seekTo(model.currentIndex)
    }

    /** Removals from the end, the reorder of what stayed ([reorder]), then inserts in runs and the kinds' tags. */
    private fun mirrorItems(before: List<MusicQueue.Entry<T>>, after: List<MusicQueue.Entry<T>>, playing: Long?) {
        val keys = after.mapTo(HashSet()) { it.key }
        for (i in before.indices.reversed()) if (before[i].key !in keys) host.removeAt(i)
        val stayed = before.filter { it.key in keys }
        val kept = HashMap<Long, Int>()
        stayed.forEachIndexed { i, e -> kept[e.key] = i }
        reorder(stayed, after.mapNotNull { kept[it.key] }.toIntArray(), kept[playing])
        var i = 0
        while (i < after.size) {
            if (after[i].key in kept) {
                i++
                continue
            }
            var j = i + 1
            while (j < after.size && after[j].key !in kept && after[j].kind == after[i].kind) j++
            host.insert(i, after.subList(i, j).map { it.item }, after[i].kind)
            i = j
        }
        val was = before.associate { it.key to it.kind }
        after.forEachIndexed { k, e -> if (was[e.key].let { it != null && it != e.kind }) host.setKindAt(k, e.kind) }
    }

    /**
     * The host's playlist ([stayed], the playing item at [cur]) put in the [order] given (indices
     * into [stayed]). A move or two are moveItem calls, which keep the items' loaded data; more (a
     * shuffle: up to n moves, each a timeline change for every player listener and the session)
     * are the two ranges around the playing item replaced, as PlaybackService.bringInStep does:
     * the playing item is never touched. Without one (it was removed), moves.
     */
    private fun reorder(stayed: List<MusicQueue.Entry<T>>, order: IntArray, cur: Int?) {
        val moves = QueueOrder.moves(order)
        if (moves.size <= 2 || cur == null || host.currentIndex != cur) {
            for ((from, to) in moves) host.moveItem(from, to)
            return
        }
        val items = List(stayed.size) { host.itemAt(it) }
        val at = order.indexOf(cur)
        /** The host's range from [from] holding [held] (indices into [stayed]) becomes [part]. */
        fun put(from: Int, held: List<Int>, part: List<Int>) {
            if (part != held) host.replaceRange(from, from + held.size, part.map(items::get), part.map { stayed[it].kind })
        }
        // Before the playing item first, so the playing item is already at its new index ([at]) with at least itself
        // after it: every timeline between the two holds that index. A change made inside a player callback (Shuffle
        // is one) reaches the MediaSession only after both, paired with the final index, and an index past a
        // timeline's end crashes it (PlayerInfo.Builder.build).
        put(0, (0 until cur).toList(), order.take(at))
        put(at + 1, (cur + 1 until stayed.size).toList(), order.drop(at + 1))
    }
}
