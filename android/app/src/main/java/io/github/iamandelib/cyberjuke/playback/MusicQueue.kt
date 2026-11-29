/*
 * Adapted from Metrolist (https://github.com/MetrolistGroup/Metrolist), shared/src/commonMain/kotlin/com/metrolist/shared/playback/MusicQueue.kt at commit
 * 423bc68f69dbb505d2139c9b09a3ba76026d1457, GPL-3.0. Changed for CyberJuke (2026-11): generic items with one autoplay flag, legacy shuffle only, Undo by token, no StateFlow or serialization, and Play next and Add
 * to queue while shuffled keeping their places for shuffle off.
 * The upcoming-autoplay moves follow androidApp/src/main/kotlin/com/metrolist/android/playback/PlayerConnection.kt and repeat all's
 * autoplay rule androidApp/src/main/kotlin/com/metrolist/android/playback/AndroidPlaybackPolicies.kt, at the same commit.
 */
package io.github.iamandelib.cyberjuke.playback

import kotlin.random.Random

/**
 * The play queue, the same model as the web's src/player/queue.ts: [entries] in play order
 * (history, the current entry, Up next) and `original`, the list order that shuffle off goes back
 * to. Navigation isn't here: ExoPlayer moves through the timeline and the adapter sets
 * [currentIndex]. The rules are in tests/spec/queue-rules.json (QueueRulesTest).
 */
internal class MusicQueue<T>(private val idOf: (T) -> String, private val random: Random = Random.Default) {

    /** [auto] marks an autoplay song: Metrolist's generated queue sources (AUTO_MIX, RECOMMENDED). */
    internal data class Entry<T>(val key: Long, val item: T, val auto: Boolean)

    /** Metrolist's QueueRemoval, for the one entry ✕ removes. */
    private class Removal<T>(
        val item: T,
        val auto: Boolean,
        var index: Int,
        var originalIndex: Int,
        var previousCurrentIndex: Int,
        var currentIndexAfterRemoval: Int,
        val wasShuffled: Boolean,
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
    var repeatAll = false
        private set
    private var nextKey = 0L

    /** Undo tokens of this queue (Metrolist's undoIdentity): setQueue clears them. */
    private val removals = LinkedHashMap<Long, Removal<T>>()
    private var nextToken = 1L

    private val current get() = entries.getOrNull(currentIndex)

    private fun entry(item: T, auto: Boolean) = Entry(nextKey++, item, auto)

    private fun List<Entry<T>>.at(e: Entry<T>?) = if (e == null) -1 else indexOf(e)

    /** `e` inserted at `index`, or at the end: Metrolist's mergeRestoredEntries for one entry. */
    private fun merged(retained: List<Entry<T>>, index: Int, e: Entry<T>): List<Entry<T>> =
        retained.toMutableList().apply { add(index.coerceIn(0, size), e) }

    /** A new queue, unshuffled, at [start]; [shuffled] is a Shuffle button's start (Metrolist's shuffleQueue). */
    fun setQueue(items: List<T>, start: Int, shuffled: Boolean = false) {
        removals.clear()
        entries = items.map { entry(it, false) }
        original = entries
        isShuffled = false
        currentIndex = start
        if (shuffled) toggleShuffle()
    }

    /**
     * addToQueue(recs) and appendPage unshuffled: appended at the end of both lists. Under repeat all an
     * autoplay batch is dropped, as Metrolist strips autoplay songs again whenever the queue changes then.
     */
    fun addBatch(items: List<T>, auto: Boolean) {
        if (auto && repeatAll) return
        val added = items.map { entry(it, auto) }
        entries = entries + added
        original = original + added
    }

    /**
     * Q1. Several play last-first; with nothing playing they start a list (enqueueOrStartQueue).
     * Returns the index the first song landed at, or -1 for none.
     */
    fun playNext(items: List<T>): Int {
        if (current == null) return start(items)
        // PlayerConnection.addToQueue walks Play next in reverse, so each lands right after the current entry.
        for (item in items.asReversed()) insert(item, currentIndex + 1, next = true)
        return if (items.isEmpty()) -1 else currentIndex + 1
    }

    /**
     * Q2. Before the first upcoming autoplay song, else at the end; with nothing playing they start a
     * list. Returns the index the first song landed at, or -1 for none.
     */
    fun addToQueue(items: List<T>): Int {
        if (current == null) return start(items)
        var first = -1
        for (item in items) {
            val at = entries.queuedAt(current)
            insert(item, at, next = false)
            if (first < 0) first = at
        }
        return first
    }

    private fun start(items: List<T>): Int {
        setQueue(items, 0)
        return currentIndex
    }

    /** Q2's place in this list: before the first autoplay entry after [cur], else at the end. */
    private fun List<Entry<T>>.queuedAt(cur: Entry<T>?): Int {
        val from = at(cur)
        return (from + 1 until size).firstOrNull { this[it].auto } ?: size
    }

    /**
     * MusicQueue.playNext / addToQueue for one song at [to] (after the current entry). An upcoming
     * autoplay song is moved there as a list song (PlayerConnection.playNextQueueEntry /
     * addQueueEntry), any other song copied. While shuffled it goes in `original` right after the
     * current entry for Play next ([next]), else before the first autoplay entry after it: the
     * maintainer's decision, where Metrolist leaves a moved song's list place and appends Add to queue.
     */
    private fun insert(item: T, to: Int, next: Boolean) {
        val moved = (currentIndex + 1 until entries.size).firstOrNull { entries[it].auto && idOf(entries[it].item) == idOf(item) }
        val e = moved?.let { entries[it].copy(auto = false) } ?: entry(item, false)
        val cur = current
        fun others(xs: List<Entry<T>>) = xs.filterNot { it.key == e.key }
        entries = merged(others(entries), to, e)
        if (!isShuffled) {
            original = entries
            return
        }
        val listed = others(original)
        original = merged(listed, if (next) listed.at(cur) + 1 else listed.queuedAt(cur), e)
    }

    /**
     * J1. Plays [index]; a tapped upcoming autoplay song moves right after the current one first
     * (PlayerConnection.queueSelectionTargetIndex). Returns the index now playing, or -1 for none.
     */
    fun skipTo(index: Int): Int {
        val e = entries.getOrNull(index) ?: return -1
        val target = if (e.auto && index > currentIndex) currentIndex + 1 else index
        move(index, target)
        currentIndex = target
        return target
    }

    /** MusicQueue.toggleShuffle with legacyShuffle = true, where preserveHistory doesn't matter. */
    fun toggleShuffle() {
        if (entries.isEmpty()) return
        val cur = current
        if (isShuffled) {
            entries = original
            isShuffled = false
            currentIndex = entries.at(cur)
            return
        }
        val prefix = listOfNotNull(cur)
        val (autos, listed) = original.filter { it != cur }.partition { it.auto }
        isShuffled = true
        entries = prefix + listed.shuffled(random) + autos
        currentIndex = prefix.lastIndex
    }

    /**
     * R2. Repeat all removes every autoplay entry but the current one
     * (AndroidPlaybackPolicies.generatedQueueIndicesToRemoveForRepeat). Returns how many went.
     */
    fun setRepeat(all: Boolean): Int {
        repeatAll = all
        if (!all) return 0
        val cur = current
        return dropEntries(entries.filter { it.auto && it != cur })
    }

    /** Our addition: Autoplay turned off removes the upcoming autoplay entries. Returns how many went. */
    fun dropUpcomingAuto(): Int = dropEntries(entries.drop(currentIndex + 1).filter { it.auto })

    /** J3. MusicQueue.move: unshuffled, the move becomes the list order. */
    fun move(from: Int, to: Int) {
        if (from !in entries.indices || to !in entries.indices || from == to) return
        val cur = current
        val moved = entries.toMutableList().also { it.add(to, it.removeAt(from)) }
        entries = moved
        if (!isShuffled) original = moved
        currentIndex = moved.at(cur)
    }

    /** J2. MusicQueue.removeAt for one entry: the next one slides into its place. Returns an Undo token, or 0. */
    fun removeAt(index: Int): Long {
        val e = entries.getOrNull(index) ?: return 0L
        val r = Removal(e.item, e.auto, index, original.at(e), currentIndex, -1, isShuffled)
        dropEntries(listOf(e))
        r.currentIndexAfterRemoval = currentIndex
        val token = nextToken++
        removals[token] = r
        while (removals.size > UNDO_MAX) removals.remove(removals.keys.first())
        return token
    }

    /**
     * J2. MusicQueue.restore: back at its places, and the same song current if nothing moved on.
     * False for an unknown token, and for an autoplay song under repeat all or without [autoplay]
     * (the Autoplay setting off), which would remove it again.
     */
    fun restore(token: Long, autoplay: Boolean = true): Boolean {
        val r = removals.remove(token) ?: return false
        if (r.auto && (!autoplay || repeatAll)) return false
        val e = entry(r.item, r.auto)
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
        currentIndex = if (isShuffled == r.wasShuffled && before == r.currentIndexAfterRemoval) r.previousCurrentIndex else restored.at(cur)
        original = if (isShuffled) canonical else restored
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
        fun hit(item: T, auto: Boolean) = idOf(item) in ids && (!autoOnly || auto)
        removals.values.removeAll { hit(it.item, it.auto) }
        return dropEntries(entries.filter { hit(it.item, it.auto) })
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
     * back to the play order; repeated keys are renewed. Undo tokens are cleared.
     */
    fun restoreState(saved: List<Entry<T>>, current: Int, shuffled: Boolean, originalKeys: List<Long>?) {
        removals.clear()
        val byKey = saved.associateBy { it.key }
        val unique = byKey.size == saved.size
        entries = if (unique) saved.toList() else saved.map { it.copy(key = nextKey++) }
        original = originalKeys
            ?.takeIf { unique && shuffled && it.size == saved.size && it.toSet() == byKey.keys }
            ?.map(byKey::getValue)
            ?: entries
        isShuffled = shuffled && saved.isNotEmpty()
        nextKey = maxOf(nextKey, (entries.maxOfOrNull { it.key } ?: -1L) + 1L)
        currentIndex = current
    }

    /** Removes entries from both lists; the current index follows as in MusicQueue.removeAt. Returns how many went. */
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
        return keys.size
    }

    private companion object {
        const val UNDO_MAX = 20
    }
}
