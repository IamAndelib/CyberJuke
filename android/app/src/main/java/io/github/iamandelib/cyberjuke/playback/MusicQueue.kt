/*
 * Adapted from Metrolist (https://github.com/MetrolistGroup/Metrolist), shared/src/commonMain/kotlin/com/metrolist/shared/playback/MusicQueue.kt at commit
 * 423bc68f69dbb505d2139c9b09a3ba76026d1457, GPL-3.0. Changed for CyberJuke (2026-11): generic items, each a list, queued or autoplay song, legacy shuffle only, Undo by token, no StateFlow or serialization, and a Queued
 * by you run as CyberJuke 1.4.0 had it (its keepQueuedNext, src/player/queue.ts at v1.4.0) in place of Metrolist's playNext and addToQueue.
 * Repeat all's autoplay rule follows androidApp/src/main/kotlin/com/metrolist/android/playback/AndroidPlaybackPolicies.kt, at the same commit.
 */
package io.github.iamandelib.cyberjuke.playback

import kotlin.random.Random

/**
 * The play queue, the same model as the web's src/player/queue.ts: [entries] in play order
 * (history, the current entry, Up next) and `original`, the list order that shuffle off goes back
 * to. Navigation isn't here: ExoPlayer moves through the timeline, and the adapter sets
 * [currentIndex] and then calls [keepQueuedNext]. The rules are in tests/spec/queue-rules.json (QueueRulesTest).
 */
internal class MusicQueue<T>(private val idOf: (T) -> String, private val random: Random = Random.Default) {

    /**
     * A list song, a song queued by you (QB1), one of those once it played (QB4: it plays once) or an autoplay song:
     * Metrolist's generated queue sources (AUTO_MIX, RECOMMENDED).
     */
    enum class Kind { LIST, QUEUED, ONCE, AUTO }

    internal data class Entry<T>(val key: Long, val item: T, val kind: Kind) {
        val auto: Boolean get() = kind == Kind.AUTO
        val queued: Boolean get() = kind == Kind.QUEUED
    }

    /** Metrolist's QueueRemoval, for the one entry ✕ removes. */
    private class Removal<T>(
        val item: T,
        val kind: Kind,
        var index: Int,
        var originalIndex: Int,
        var previousCurrentIndex: Int,
        var currentIndexAfterRemoval: Int,
        val wasShuffled: Boolean,
        /** The key of the queued entry that ✕ on the playing one made current: Undo queues it again. */
        val requeue: Long?,
        /** The Shuffle ([shuffles]) in which it was one of [beforeTop]: Undo then makes the new entry one; else -1. */
        var beforeTop: Int,
    )

    // Lists are replaced, never changed in place, as in Metrolist: `entries` and `original` may be one list.
    var entries: List<Entry<T>> = emptyList()
        private set
    private var original: List<Entry<T>> = emptyList()
    var currentIndex = -1
        set(value) {
            field = value.coerceIn(-1, entries.lastIndex)
        }
    var isShuffled = false
        private set

    /** D28: keys of the entries before the one Shuffle went on at, in list order (they played before it), and which Shuffle that was. */
    private var beforeTop: Set<Long> = emptySet()
    private var shuffles = 0
    var repeatAll = false
        private set
    private var nextKey = 0L

    /** Undo tokens of this queue (Metrolist's undoIdentity): setQueue clears them. */
    private val removals = LinkedHashMap<Long, Removal<T>>()
    private var nextToken = 1L

    /** The songs the last Clear took (QB9) and its Undo token. They go back after the current song, so no places are kept. */
    private class Cleared<T>(val token: Long, val items: List<T>)
    private var cleared: Cleared<T>? = null

    private val current get() = entries.getOrNull(currentIndex)

    private fun entry(item: T, kind: Kind) = Entry(nextKey++, item, kind)

    private fun List<Entry<T>>.at(e: Entry<T>?) = if (e == null) -1 else indexOf(e)

    /** `e` inserted at `index`, or at the end: Metrolist's mergeRestoredEntries for one entry. */
    private fun merged(retained: List<Entry<T>>, index: Int, e: Entry<T>): List<Entry<T>> =
        retained.toMutableList().apply { add(index.coerceIn(0, size), e) }

    /**
     * A new queue, unshuffled, at [start], the queued songs kept right after it (D20) but the start song's, which plays
     * once (D22), unless not [keepQueued] (a list set around the queue); [shuffled] is a Shuffle button's start
     * (Metrolist's shuffleQueue).
     */
    fun setQueue(items: List<T>, start: Int, shuffled: Boolean = false, keepQueued: Boolean = true) {
        val at = start.coerceIn(-1, items.lastIndex)
        val startId = items.getOrNull(at)?.let(idOf)
        val queued = if (keepQueued) entries.filter { it.queued && idOf(it.item) != startId } else emptyList()
        val list = items.map { entry(it, Kind.LIST) }
        removals.clear()
        cleared = null
        entries = if (at < 0) list else list.take(at + 1) + queued + list.drop(at + 1)
        original = entries
        isShuffled = false
        currentIndex = at
        if (shuffled) toggleShuffle()
    }

    /**
     * addToQueue(recs) and appendPage unshuffled: appended at the end of both lists. Under repeat all an
     * autoplay batch is dropped, as Metrolist strips autoplay songs again whenever the queue changes then.
     */
    fun addBatch(items: List<T>, auto: Boolean) {
        if (auto && repeatAll) return
        val added = items.map { entry(it, if (auto) Kind.AUTO else Kind.LIST) }
        entries = entries + added
        original = original + added
    }

    /**
     * QB1, QB2: at the bottom of the queued songs, in their order. The list stays whole: a song in it is added as a new
     * entry, and plays again when the list gets there. A copy already waiting, or a suggestion, moves there instead (the
     * first one). With nothing playing they start a list (Q3). A copy this call queued is never moved again (D21): the
     * same song twice in one call is queued twice. Returns the index the first song landed at, or -1 for none.
     */
    fun addToQueue(items: List<T>): Int {
        if (current == null) {
            setQueue(items, 0)
            return currentIndex
        }
        var first = -1L
        val ahead = entries.drop(currentIndex + 1).toMutableList()
        for (item in items) {
            val k = ahead.indexOfFirst { it.kind != Kind.LIST && idOf(it.item) == idOf(item) }
            val e = if (k >= 0) ahead.removeAt(k).copy(kind = Kind.QUEUED) else entry(item, Kind.QUEUED)
            // To the end of both lists: keepQueuedNext then puts it last of the queued ones.
            fun last(xs: List<Entry<T>>) = xs.filterNot { it.key == e.key } + e
            entries = last(entries)
            original = if (isShuffled) last(original) else entries
            if (first < 0) first = e.key
        }
        keepQueuedNext()
        return entries.indexOfFirst { it.key == first }
    }

    /**
     * QB3, QB4 (CyberJuke 1.4.0's keepQueuedNext): the current entry is no longer queued, a queued song that played leaves
     * the queue as soon as another entry is current, as in Spotify (D31), and the queued ones are right after the current
     * one, in their order, in both lists. R2: under repeat all, so does a suggestion that was playing as it went on.
     * The adapter calls it when the player moved on by itself.
     */
    fun keepQueuedNext() {
        var cur = current ?: return
        if (cur.queued) {
            cur = cur.copy(kind = Kind.ONCE)
            retag(cur)
        }
        if (dropEntries(entries.filter { (it.kind == Kind.ONCE || (repeatAll && it.auto)) && it.key != cur.key }) > 0) return
        val queued = entries.filter { it.queued }
        entries = entries.queuedAfter(cur, queued)
        original = if (isShuffled) original.queuedAfter(cur, queued) else entries
        currentIndex = entries.at(cur)
    }

    /** QB3: this list with [queued] right after [cur], or itself if they are there already. */
    private fun List<Entry<T>>.queuedAfter(cur: Entry<T>, queued: List<Entry<T>>): List<Entry<T>> {
        val next = at(cur) + 1
        if (queued.indices.all { getOrNull(next + it) == queued[it] }) return this
        val rest = filterNot { it.queued }
        return rest.toMutableList().apply { addAll(rest.at(cur) + 1, queued) }
    }

    /** [e] in place of the entry with its key, in both lists. */
    private fun retag(e: Entry<T>) {
        entries = entries.map { if (it.key == e.key) e else it }
        original = if (isShuffled) original.map { if (it.key == e.key) e else it } else entries
    }

    /**
     * J1 (D31). Plays [index] where it is, an autoplay song too, and the queued songs stay next (QB3). Returns the index
     * now playing, or -1 for none.
     */
    fun skipTo(index: Int): Int {
        if (index !in entries.indices) return -1
        currentIndex = index
        keepQueuedNext()
        return currentIndex
    }

    /** MusicQueue.toggleShuffle with legacyShuffle = true, where preserveHistory doesn't matter. */
    fun toggleShuffle() {
        if (entries.isEmpty()) return
        val cur = current
        if (isShuffled) {
            entries = original
            isShuffled = false
            currentIndex = entries.at(cur)
            keepQueuedNext()
            return
        }
        val prefix = listOfNotNull(cur)
        fun upcoming(kind: Kind) = original.filter { it != cur && it.kind == kind }
        val top = original.at(cur) // -1 with nothing playing: no song before it
        beforeTop = original.take(top.coerceAtLeast(0)).mapTo(HashSet()) { it.key }
        shuffles++
        // A song ✕ took away before Shuffle and Undo brings back before the top was one of them.
        for (r in removals.values) r.beforeTop = if (r.originalIndex <= top) shuffles else -1
        isShuffled = true
        // SH1, QB3: the queued songs stay next, unshuffled (QB4: a played queued song is only ever the current one).
        entries = prefix + upcoming(Kind.QUEUED) + upcoming(Kind.LIST).shuffled(random) + upcoming(Kind.AUTO)
        currentIndex = prefix.lastIndex
        keepQueuedNext()
    }

    /**
     * R2. Repeat all removes every autoplay entry but the current one
     * (AndroidPlaybackPolicies.generatedQueueIndicesToRemoveForRepeat). Returns how many autoplay entries went.
     */
    fun setRepeat(all: Boolean): Int {
        repeatAll = all
        val cur = current
        val dropped = if (all) dropEntries(entries.filter { it.auto && it != cur }) else 0
        keepQueuedNext()
        return dropped
    }

    /** Our addition: Autoplay turned off removes the upcoming autoplay entries. Returns how many went. */
    fun dropUpcomingAuto(): Int = dropEntries(entries.drop(currentIndex + 1).filter { it.auto })

    /**
     * Our addition (D28): Autoplay turned off on a song's radio removes its upcoming list entries, its similar songs.
     * Shuffled, those before the song Shuffle went on at (SH1, [beforeTop]: it may be gone since) in `original` played
     * before it: they move to the front, in list order, as history, and stay; the songs heard since keep their order
     * after them. Pending Undo tokens go then, as their places no longer hold. Returns how many went.
     */
    fun dropUpcomingList(): Int {
        val cur = current ?: return 0
        val before = if (isShuffled) beforeTop else emptySet()
        val ahead = entries.drop(currentIndex + 1)
        val played = ahead.filter { it.kind == Kind.LIST && it.key in before }.mapTo(HashSet()) { it.key }
        if (played.isNotEmpty()) {
            entries = original.filter { it.key in played } + entries.take(currentIndex) + cur + ahead.filterNot { it.key in played }
            currentIndex = entries.at(cur)
            removals.clear()
        }
        return dropEntries(entries.drop(currentIndex + 1).filter { it.kind == Kind.LIST })
    }

    /**
     * J3, QB5. A queued song stays among the queued ones, and another song stays out of them: they are put back right after
     * the current one. A move they put back keeps the lists as they were, so the adapter sees no change.
     */
    fun move(from: Int, to: Int) {
        val (before, listed) = entries to original
        reorder(from, to)
        keepQueuedNext()
        if (entries == before) {
            entries = before
            original = listed
        }
    }

    /** MusicQueue.move: unshuffled, the move becomes the list order. */
    private fun reorder(from: Int, to: Int) {
        if (from !in entries.indices || to !in entries.indices || from == to) return
        val cur = current
        val moved = entries.toMutableList().also { it.add(to, it.removeAt(from)) }
        entries = moved
        if (!isShuffled) original = moved
        currentIndex = moved.at(cur)
    }

    /** Whether removing [index] stops the player: the playing last entry, unless repeat all wraps (J2). */
    fun stopsAt(index: Int): Boolean = index == currentIndex && index == entries.lastIndex && !repeatAll

    /**
     * J2. MusicQueue.removeAt for one entry: the next one slides into its place. The playing last one goes to the first, as
     * Media3 does (removeMediaItemsInternal): under repeat all the wrap plays it, else the player stops there
     * ([stopsAt]). Returns an Undo token, or 0.
     */
    fun removeAt(index: Int): Long {
        val e = entries.getOrNull(index) ?: return 0L
        val requeue = if (index == currentIndex) entries.getOrNull(index + 1)?.takeIf { it.queued }?.key else null
        val r = Removal(e.item, e.kind, index, original.at(e), currentIndex, -1, isShuffled, requeue, if (isShuffled && e.key in beforeTop) shuffles else -1)
        val last = index == currentIndex && index == entries.lastIndex
        dropEntries(listOf(e))
        if (last && entries.isNotEmpty()) currentIndex = 0
        r.currentIndexAfterRemoval = currentIndex
        val token = nextToken++
        removals[token] = r
        while (removals.size > UNDO_MAX) removals.remove(removals.keys.first())
        return token
    }

    /**
     * J2, QB5. MusicQueue.restore: back at its places, a queued song among the queued ones, and the same song current
     * if nothing moved on, with the queued song it made current queued again.
     * False for an unknown token, for an autoplay song under repeat all or without [autoplay]
     * (the Autoplay setting off), which would remove it again, and for a list song without [list] (a
     * song's radio's similar song with Autoplay off, D28).
     */
    fun restore(token: Long, autoplay: Boolean = true, list: Boolean = true): Boolean {
        cleared?.let { if (it.token == token) return restoreCleared(it.items) }
        val r = removals.remove(token) ?: return false
        if ((r.kind == Kind.AUTO && (!autoplay || repeatAll)) || (r.kind == Kind.LIST && !list)) return false
        val e = entry(r.item, r.kind)
        if (r.beforeTop == shuffles) beforeTop = beforeTop + e.key
        val before = currentIndex
        val cur = current
        val canonical = merged(original, r.originalIndex, e)
        val restored = if (!isShuffled && r.wasShuffled) {
            val kept = entries.take(before + 1)
            val prefix = if (r.index <= r.previousCurrentIndex) merged(kept, r.index, e) else kept
            val inPrefix = prefix.mapTo(HashSet()) { it.key }
            prefix + canonical.filterNot { it.key in inPrefix }
        } else {
            merged(entries, if (isShuffled) r.index else r.originalIndex, e)
        }
        entries = restored
        val same = isShuffled == r.wasShuffled && before == r.currentIndexAfterRemoval
        currentIndex = if (same) r.previousCurrentIndex else restored.at(cur)
        original = if (isShuffled) canonical else restored
        // Decided by Metrolist's index-only "nothing moved on" check (same), as is which song plays.
        if (same && cur != null && cur.key == r.requeue) retag(cur.copy(kind = Kind.QUEUED))
        keepQueuedNext()
        return true
    }

    /** QB9: every queued song still to come goes, the playing one stays. Returns an Undo token for all of them, or 0. */
    fun clearQueued(): Long {
        val queued = entries.filter { it.queued }
        if (dropEntries(queued) == 0) return 0L
        return nextToken++.also { token -> cleared = Cleared(token, queued.map { it.item }) }
    }

    /** QB9: Undo of Clear. First of the queued songs; [keepQueuedNext] does the list order. */
    private fun restoreCleared(items: List<T>): Boolean {
        cleared = null
        if (current == null) return false
        val next = currentIndex + 1
        entries = entries.take(next) + items.map { entry(it, Kind.QUEUED) } + entries.drop(next)
        keepQueuedNext()
        return true
    }

    /**
     * Our addition: the same song from another source (a fresh link, its manifest) keeps its places
     * in both lists, so an Undo or shuffle off brings back the new source, not the stale one.
     */
    fun replace(index: Int, item: T) {
        val e = entries.getOrNull(index)?.copy(item = item) ?: return
        entries = entries.toMutableList().also { it[index] = e }
        original = original.map { if (it.key == e.key) e else it }
    }

    /**
     * Every entry with one of these ids goes (with [autoOnly], every autoplay one), the current one too (then the next
     * slides in), and so does a pending Undo of one. The page sends the ids still queued: a ✕'d song with no copy left
     * keeps its Undo, and signing out dismisses those toasts (stores/account.ts). Returns how many entries went.
     */
    fun removeIds(ids: Set<String>, autoOnly: Boolean = false): Int {
        fun hit(item: T, kind: Kind) = idOf(item) in ids && (!autoOnly || kind == Kind.AUTO)
        removals.values.removeAll { hit(it.item, it.kind) }
        cleared = cleared?.let { c -> Cleared(c.token, c.items.filterNot { hit(it, Kind.QUEUED) }) }
        return dropEntries(entries.filter { hit(it.item, it.kind) })
    }

    /**
     * Our addition, for endless queues: keeps at most [keep] played autoplay entries, or played
     * entries of any kind when [all]. Returns how many went.
     */
    fun trimHistory(keep: Int, all: Boolean): Int {
        val played = entries.take(currentIndex.coerceAtLeast(0)).filter { all || it.auto }
        return dropEntries(played.take((played.size - keep).coerceAtLeast(0)))
    }

    /** The list order, as entry keys: what a saved session keeps for shuffle off. */
    fun originalKeys(): List<Long> = original.map { it.key }

    /**
     * A saved queue back (after Metrolist's MusicQueue.restore(snapshot)): [saved] in play order and,
     * while [shuffled], [originalKeys] for the list order. Keys that don't match the entries fall
     * back to the play order; repeated keys are renewed. Undo tokens are cleared, and the queued songs are put right after
     * the current one (QB3, QB4).
     */
    fun restoreState(saved: List<Entry<T>>, current: Int, shuffled: Boolean, originalKeys: List<Long>?) {
        removals.clear()
        cleared = null
        val byKey = saved.associateBy { it.key }
        val unique = byKey.size == saved.size
        entries = if (unique) saved.toList() else saved.map { it.copy(key = nextKey++) }
        original = originalKeys
            ?.takeIf { unique && shuffled && it.size == saved.size && it.toSet() == byKey.keys }
            ?.map(byKey::getValue)
            ?: entries
        isShuffled = shuffled && saved.isNotEmpty()
        // A saved session doesn't keep it: the top of the shuffled order is the best guess.
        beforeTop = original.take(original.at(entries.firstOrNull()).coerceAtLeast(0)).mapTo(HashSet()) { it.key }
        nextKey = maxOf(nextKey, (entries.maxOfOrNull { it.key } ?: -1L) + 1L)
        currentIndex = current
        keepQueuedNext()
    }

    /**
     * Removes entries from both lists; the current index follows as in MusicQueue.removeAt, and the queued songs stay
     * next (QB3, QB4). Returns how many went.
     */
    private fun dropEntries(gone: List<Entry<T>>): Int {
        if (gone.isEmpty()) return 0
        val keys = gone.mapTo(HashSet()) { it.key }
        // Pending Undo tokens move down with the entries, so each still lands between the same neighbours.
        val shown = entries.indices.filter { entries[it].key in keys }
        val listed = original.indices.filter { original[it].key in keys }
        fun shift(dropped: List<Int>, k: Int) = k - dropped.count { it < k }
        for (r in removals.values) {
            r.index = shift(shown, r.index)
            r.originalIndex = shift(listed, r.originalIndex)
            r.previousCurrentIndex = shift(shown, r.previousCurrentIndex)
            r.currentIndexAfterRemoval = shift(shown, r.currentIndexAfterRemoval)
        }
        val current = shift(shown, currentIndex)
        entries = entries.filterNot { it.key in keys }
        original = original.filterNot { it.key in keys }
        currentIndex = current
        keepQueuedNext()
        return keys.size
    }

    private companion object {
        const val UNDO_MAX = 20
    }
}
