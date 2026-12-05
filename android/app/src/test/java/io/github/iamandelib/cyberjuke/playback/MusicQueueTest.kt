package io.github.iamandelib.cyberjuke.playback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** What tests/spec/queue-rules.json doesn't pin, as src/player/queue.test.ts for the web model. */
class MusicQueueTest {

    private fun queue() = MusicQueue<String>({ it })
    private fun range(n: Int, p: String) = List(n) { "$p$it" }
    private fun ids(q: MusicQueue<String>) = q.entries.map { it.item }
    private fun current(q: MusicQueue<String>) = q.entries.getOrNull(q.currentIndex)?.item
    private fun listOrder(q: MusicQueue<String>) = q.originalKeys().map { k -> q.entries.first { it.key == k }.item }

    @Test
    fun trimHistoryKeepsPlayedAutoplayThenAnyKind() {
        val q = queue()
        q.setQueue(range(60, "l"), 0)
        q.addBatch(range(70, "s"), auto = true)
        q.currentIndex = 129 // the last autoplay song: 60 list and 69 autoplay songs played
        assertEquals(19, q.trimHistory(50, all = false))
        assertEquals(50, q.entries.take(q.currentIndex).count { it.auto })
        assertEquals(110, q.currentIndex)
        assertEquals("s69", current(q))
        assertEquals(range(60, "l") + "s19", ids(q).take(61))
        assertEquals(60, q.trimHistory(50, all = true))
        assertEquals(50, q.currentIndex)
        assertEquals("s19", ids(q)[0])
        assertEquals(51, q.originalKeys().size)
    }

    @Test
    fun aReplacedSongKeepsItsPlaceInBothLists() {
        val q = queue()
        q.setQueue(listOf("a", "b", "c"), 0)
        q.toggleShuffle()
        val at = ids(q).indexOf("b")
        q.replace(at, "b2")
        assertEquals(at, ids(q).indexOf("b2"))
        // Shuffle off brings back the new one, in b's list place.
        q.toggleShuffle()
        assertEquals(listOf("a", "b2", "c"), ids(q))
    }

    @Test
    fun keepsTheLast20UndoTokens() {
        val q = queue()
        q.setQueue(range(30, "l"), 0)
        val tokens = List(21) { q.removeAt(1) }
        assertFalse(q.restore(tokens[0]))
        assertTrue(q.restore(tokens[1]))
        assertFalse(q.restore(tokens[1]))
        assertEquals(0L, q.removeAt(99))
    }

    @Test
    fun undoBringsNoSuggestionBackWhileAutoplayIsOffAListSongStill() {
        val q = queue()
        q.setQueue(range(3, "l"), 0)
        q.addBatch(range(3, "s"), auto = true)
        val suggestion = q.removeAt(4) // s1
        val listed = q.removeAt(1) // l1
        assertFalse(q.restore(suggestion, autoplay = false))
        assertTrue(q.restore(listed, autoplay = false))
        assertEquals(listOf("l0", "l1", "l2", "s0", "s2"), ids(q))
    }

    @Test
    fun aShuffledDropListThatMovesThePlayedSongsClearsPendingUndoTokens() {
        // D28: their places no longer hold once the played songs move to the front.
        val q = queue()
        q.setQueue(range(5, "l"), 2)
        q.toggleShuffle()
        q.addToQueue(listOf("x", "y"))
        val token = q.removeAt(2) // y
        q.currentIndex = 1 // x
        q.dropUpcomingList()
        assertFalse(q.restore(token))
        assertEquals(listOf("l0", "l1", "l2", "x"), ids(q))
    }

    @Test
    fun shuffleOnWithNothingPlayingThenUndoDoesNotCountTheSongAsPlayed() {
        // D28: a queue with no current song (not on the player, which always has one when it has songs).
        val q = queue()
        q.setQueue(listOf("a", "b"), -1)
        val token = q.removeAt(0)
        q.toggleShuffle()
        assertTrue(q.restore(token))
        q.skipTo(1) // b
        q.move(0, 1) // a after it
        q.dropUpcomingList()
        assertEquals(listOf("b"), ids(q))
    }

    @Test
    fun aSongsRadiosSimilarSongRemovedDoesNotComeBackAfterAutoplayOff() {
        // D28: Autoplay off on a song's radio dropped its similar songs; an Undo would bring one back.
        val q = queue()
        q.setQueue(range(1, "a"), 0)
        q.addBatch(range(3, "s"), auto = false)
        val token = q.removeAt(2) // s1
        q.dropUpcomingList()
        assertFalse(q.restore(token, list = false))
        assertEquals(listOf("a0"), ids(q))
    }

    @Test
    fun undoAfterAutoplayOffTookSuggestionsBeforeItStillPutsTheSongBackBeforeTheOneThatFollowedIt() {
        val q = queue()
        q.setQueue(range(2, "l") + range(3, "q"), 0)
        q.addBatch(range(2, "s"), auto = true) // l0 l1 q0 q1 q2 s0 s1
        q.move(5, 1) // s0 up: l0 s0 l1 q0 q1 q2 s1
        val token = q.removeAt(4) // q1
        q.dropUpcomingAuto()
        assertTrue(q.restore(token))
        assertEquals(listOf("l0", "l1", "q0", "q1", "q2"), ids(q))
    }

    @Test
    fun repeatAllRemovesEveryAutoplaySongButThePlayingOne() {
        val q = queue()
        q.setQueue(range(3, "l"), 0)
        q.addBatch(range(4, "s"), auto = true)
        q.currentIndex = 5 // s2: s0 and s1 are played, s3 is ahead
        assertEquals(3, q.setRepeat(all = true))
        assertEquals(listOf("l0", "l1", "l2", "s2"), ids(q))
        assertEquals("s2", current(q))
        assertEquals(0, q.dropUpcomingAuto())
    }

    // Ruling: Metrolist strips autoplay songs again whenever the queue changes under repeat all.
    @Test
    fun takesNoAutoplayBatchUnderRepeatAllButStillAppendsListSongs() {
        val q = queue()
        q.setQueue(range(2, "l"), 0)
        q.setRepeat(all = true)
        q.addBatch(listOf("s1"), auto = true)
        assertEquals(listOf("l0", "l1"), ids(q))
        q.addBatch(listOf("x"), auto = false)
        assertEquals(listOf("l0", "l1", "x"), ids(q))
        assertTrue(q.entries.none { it.auto })
    }

    // Ruling: a history trim shifts pending Undo positions.
    @Test
    fun undoAfterTrimHistoryStillLandsBeforeTheSongThatFollowedIt() {
        val q = queue()
        q.setQueue(range(80, "l"), 0)
        q.currentIndex = 60
        val token = q.removeAt(70)
        assertEquals(10, q.trimHistory(50, all = true)) // drops l0–l9
        assertTrue(q.restore(token))
        assertEquals(ids(q).indexOf("l70") + 1, ids(q).indexOf("l71"))
        val original = listOrder(q)
        assertEquals(original.indexOf("l70") + 1, original.indexOf("l71"))
        assertEquals("l60", current(q))
    }

    @Test
    fun undoAfterTrimHistoryWhileShuffledStillLandsBetweenTheSameNeighboursInBothOrders() {
        for (seed in 1L..25L) {
            val q = MusicQueue<String>({ it }, kotlin.random.Random(seed))
            q.setQueue(range(80, "l"), 0, shuffled = true)
            q.currentIndex = 60
            val playing = current(q)
            val trimmed = ids(q).take(10).toSet()
            val (removed, after) = ids(q)[70] to ids(q)[71]
            val listed = listOrder(q)
            val listedAfter = listed.drop(listed.indexOf(removed) + 1).firstOrNull { it !in trimmed }
            val token = q.removeAt(70)
            assertEquals(10, q.trimHistory(50, all = true)) // drops the first 10 played
            assertTrue(q.restore(token))
            assertEquals("seed $seed", after, ids(q)[ids(q).indexOf(removed) + 1])
            val back = listOrder(q)
            assertEquals("seed $seed", listedAfter, back.getOrNull(back.indexOf(removed) + 1))
            assertEquals(playing, current(q))
        }
    }

    @Test
    fun removeIdsOfThePlayingSongPlaysTheNextElseTheNewLast() {
        val q = queue()
        q.setQueue(range(3, "l"), 1)
        assertEquals(1, q.removeIds(setOf("l0", "zz")))
        assertEquals("l1", current(q))
        assertEquals(1, q.removeIds(setOf("l1")))
        assertEquals("l2", current(q))
        q.setQueue(range(2, "l"), 1)
        q.removeIds(setOf("l1"))
        assertEquals("l0", current(q))
        q.removeIds(setOf("l0"))
        assertEquals(null, current(q))
        assertEquals(-1, q.currentIndex)
    }

    @Test
    fun removeIdsDropsAPendingUndoOfASongItRemoves() {
        val q = queue()
        q.setQueue(range(4, "l"), 0)
        val gone = q.removeAt(1)
        val kept = q.removeAt(1) // l2
        q.removeIds(setOf("l1"))
        assertFalse(q.restore(gone))
        assertTrue(q.restore(kept))
        assertEquals(listOf("l0", "l2", "l3"), ids(q))
    }

    @Test
    fun shuffles1500SongsOnAndOffIntoAPermutationWithTheCurrentSongInPlace() {
        val q = queue()
        val list = range(1500, "l")
        q.setQueue(list, 700)
        q.toggleShuffle()
        assertEquals("l700", current(q))
        assertEquals(0, q.currentIndex)
        assertEquals(list.sorted(), ids(q).sorted())
        q.toggleShuffle()
        assertEquals(list, ids(q))
        assertEquals(700, q.currentIndex)
    }

    @Test
    fun restoreStateGivesTheListOrderBackOnShuffleOff() {
        val q = queue()
        val entries = listOf("c", "a", "b").mapIndexed { k, id -> MusicQueue.Entry(k.toLong(), id, MusicQueue.Kind.LIST) }
        q.restoreState(entries, current = 0, shuffled = true, originalKeys = listOf(1L, 2L, 0L))
        assertTrue(q.isShuffled)
        assertEquals(listOf("c", "a", "b"), ids(q))
        q.addToQueue(listOf("x")) // a new entry gets a key of its own
        assertEquals(q.entries.size, q.entries.map { it.key }.toSet().size)
        q.toggleShuffle()
        assertEquals(listOf("a", "b", "c", "x"), ids(q))
        assertEquals("c", current(q))
    }

    @Test
    fun restoreStatePutsTheQueuedSongsRightAfterTheCurrentOneAndAQueuedCurrentOnePlaysOnce() {
        val q = queue()
        fun e(k: Long, id: String, kind: MusicQueue.Kind) = MusicQueue.Entry(k, id, kind)
        q.restoreState(listOf(e(0, "a", MusicQueue.Kind.LIST), e(1, "x", MusicQueue.Kind.QUEUED), e(2, "b", MusicQueue.Kind.QUEUED), e(3, "c", MusicQueue.Kind.LIST)), current = 2, shuffled = false, originalKeys = null)
        assertEquals(listOf("a", "b", "x", "c"), ids(q))
        assertEquals("b", current(q))
        assertEquals(listOf(MusicQueue.Kind.LIST, MusicQueue.Kind.ONCE, MusicQueue.Kind.QUEUED, MusicQueue.Kind.LIST), q.entries.map { it.kind })
    }

    @Test
    fun addToQueueSaysWhereTheFirstSongLandedAndAnEmptyListDropsTheQueuedSongs() {
        val q = queue()
        q.setQueue(range(2, "l"), 0)
        assertEquals(1, q.addToQueue(listOf("x")))
        assertEquals(2, q.addToQueue(listOf("y", "z")))
        assertEquals(-1, q.addToQueue(emptyList()))
        // An empty list clears everything (PlaybackService's L4), the queued songs too.
        q.setQueue(emptyList(), 0)
        q.setQueue(listOf("a"), 0)
        assertEquals(listOf("a"), ids(q))
    }
}
