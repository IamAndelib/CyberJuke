package io.github.iamandelib.cyberjuke.playback

import androidx.media3.common.Player
import io.github.iamandelib.cyberjuke.playback.QueueRulesTest.Rig
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Native-only queue operations beyond the shared rule table: the player's side, long lists, edge cases. */
class QueueOpsTest {

    private fun rig(list: List<String>, start: Int = 0, seed: Long = 0L) = Rig(seed).apply { setList(list, start) }

    private val Rig.playing get() = player.ids[player.current]
    private val Rig.upNext get() = player.ids.drop(player.current + 1)

    @Test
    fun aRefreshedLinkKeepsThePlaceAndThePlaybackShuffledOrNot() {
        for (seed in 0L until 20L) for (shuffled in listOf(false, true)) {
            val r = rig((0 until 8).map { "t$it" }, start = 2, seed = seed)
            r.player.setShuffleMode(shuffled)
            r.player.next()
            val at = r.player.current
            val ids = r.player.ids.toList()
            // The playing song gets another source (a fresh link, or its manifest).
            r.queue.replace(at, ids[at])
            assertEquals("seed $seed, shuffled $shuffled: still playing", at, r.player.current)
            assertEquals("seed $seed, shuffled $shuffled", ids, r.player.ids)
            // A song further on, the same: its place stays.
            r.queue.replace(at + 1, ids[at + 1])
            assertEquals(at, r.player.current)
            assertEquals(ids, r.player.ids)
            r.assertInStep("seed $seed, shuffled $shuffled")
        }
    }

    @Test
    fun turningShuffleOnAgainShufflesAfresh() {
        for (seed in 0L until 20L) {
            val r = rig((0 until 12).map { "t$it" }, start = 3, seed = seed)
            r.player.setShuffleMode(true)
            val first = r.upNext
            r.player.setShuffleMode(false)
            r.player.setShuffleMode(true)
            val second = r.upNext
            assertEquals("seed $seed: same tracks ahead", first.sorted(), second.sorted())
            assertNotEquals("seed $seed: a new order", first, second)
            r.assertInStep("seed $seed")
        }
    }

    @Test
    fun aShuffleOf1500SongsReplacesTwoRangesAroundThePlayingSongEachWay() {
        val list = (0 until 1_500).map { "t$it" }
        val r = rig(list, start = 700, seed = 5L)
        val playing = r.player.uids[r.player.current]
        r.player.setShuffleMode(true)
        // No moves: at most the two ranges around the playing song, once each.
        assertEquals(0, r.player.moves)
        assertTrue("${r.player.replaces} replaces", r.player.replaces <= 2)
        // Every song once, the playing one first, and still the same item in the player.
        assertEquals(list.toSet(), r.player.ids.toSet())
        assertEquals(1_500, r.player.ids.size)
        assertEquals(0, r.player.current)
        assertEquals("t700", r.playing)
        assertEquals(playing, r.player.uids[r.player.current])
        r.assertInStep("shuffled")
        r.player.replaces = 0
        r.player.setShuffleMode(false)
        assertEquals(0, r.player.moves)
        assertTrue("${r.player.replaces} replaces", r.player.replaces <= 2)
        assertEquals(list, r.player.ids)
        assertEquals(700, r.player.current)
        assertEquals(playing, r.player.uids[r.player.current])
        r.assertInStep("unshuffled")
    }

    @Test
    fun aPreviousOverThreeQueuedSongsReplacesTheRangeAfterThePlayingSong() {
        // QB3 after the player's own Previous: more than two moves, so the range after the new song goes in one replace.
        val r = rig(listOf("a", "b", "c", "d"), start = 2)
        r.queue.addToQueue(listOf("x", "y", "z")) // a b c x y z d
        val b = r.player.uids[1]
        r.player.moves = 0
        r.player.replaces = 0
        r.player.prev(0L)
        assertEquals(listOf("a", "b", "x", "y", "z", "c", "d"), r.player.ids)
        assertEquals(b, r.player.uids[r.player.current])
        assertEquals(0, r.player.moves)
        assertEquals(1, r.player.replaces)
        r.assertInStep()
    }

    @Test
    fun offlineASongsEndOntoAnUnsavedQueuedSongSeeksOnAndLeavesItQueued() {
        // The skip comes before the queue hears of x: x never played, so it stays queued (QB4), right after y.
        val r = rig(listOf("a", "b"))
        r.queue.addToQueue(listOf("x", "y")) // a x y b
        r.unsaved = setOf("x", "b")
        r.player.nextAuto()
        assertEquals("y", r.playing)
        assertEquals(listOf("a", "y", "x", "b"), r.player.ids)
        assertEquals(MusicQueue.Kind.QUEUED, r.player.kinds[2])
        r.assertInStep()
    }

    @Test
    fun offlineTheRepeatAllWrapOntoAnUnsavedFirstSongStillDropsAPlayedQueuedSong() {
        // x, played, went while c, the last song, played (QB4); the wrap lands on a, not saved, and seeks on to b.
        val r = rig(listOf("a", "b", "c"), start = 1)
        r.player.setRepeatMode(Player.REPEAT_MODE_ALL)
        r.queue.addToQueue(listOf("x")) // a b x c
        r.player.next()
        r.player.next()
        assertEquals("c", r.playing)
        r.unsaved = setOf("a")
        r.player.nextAuto()
        assertEquals("b", r.playing)
        assertEquals(listOf("a", "b", "c"), r.player.ids)
        r.assertInStep()
    }

    @Test
    fun offlineNextOnTheLastSongUnderRepeatAllGoesThroughTheWrapAndDropsAPlayedQueuedSong() {
        // x, played, went while c, the last song, played (QB4); Next from c goes through a, not saved, on to b (nextSaved).
        val r = rig(listOf("a", "b", "c"), start = 1)
        r.player.setRepeatMode(Player.REPEAT_MODE_ALL)
        r.queue.addToQueue(listOf("x")) // a b x c
        r.player.next()
        r.player.next()
        assertEquals("c", r.playing)
        r.unsaved = setOf("a")
        assertTrue(r.nextSaved())
        assertEquals("b", r.playing)
        assertEquals(listOf("a", "b", "c"), r.player.ids)
        r.assertInStep()
    }

    @Test
    fun offlineNextThroughTheRepeatAllWrapSkipsASavedPlayedQueuedSong() {
        // a x b c d, x queued and played, saved; d and a aren't: Next from c goes past the wrap, a and x to b, so x
        // doesn't play in the next run (QB4).
        val r = rig(listOf("a", "b", "c", "d"))
        r.player.setRepeatMode(Player.REPEAT_MODE_ALL)
        r.queue.addToQueue(listOf("x")) // a x b c d
        repeat(3) { r.player.next() }
        assertEquals("c", r.playing)
        r.unsaved = setOf("d", "a")
        assertTrue(r.nextSaved())
        assertEquals("b", r.playing)
        assertEquals(listOf("a", "x", "b", "c", "d"), r.player.ids)
        r.assertInStep()
    }

    @Test
    fun offlineNextLandsOnASavedPlayedQueuedSongAheadInTheList() {
        // a x b c, x queued and played, then a tap on a: x is ahead in this run, so Next plays it again (QB4); b isn't saved.
        val r = rig(listOf("a", "b", "c"))
        r.queue.addToQueue(listOf("x")) // a x b c
        repeat(2) { r.player.next() }
        r.queue.skipTo(0)
        assertEquals("a", r.playing)
        r.unsaved = setOf("b")
        assertTrue(r.nextSaved())
        assertEquals("x", r.playing)
        assertEquals(listOf("a", "x", "b", "c"), r.player.ids)
        r.assertInStep()
    }

    @Test
    fun removingThePlayingSongWhenItIsTheLastPlaysTheOneBefore() {
        // J2, nothing after it (Autoplay off): Media3 ends on the first item when the playing last one goes; the one before plays.
        val r = rig(listOf("a", "b"), start = 1)
        r.queue.remove(1)
        assertEquals(listOf("a"), r.player.ids)
        assertEquals("a", r.playing)
        assertFalse(r.player.ended)
        r.assertInStep()
    }

    @Test
    fun underRepeatOneRemovingThePlayingFirstSongPlaysTheNext() {
        // Media3 ends on the first item when the playing one goes under repeat one (its next is itself): b must play (J2).
        val r = rig(listOf("a", "b", "c"))
        r.player.setRepeatMode(Player.REPEAT_MODE_ONE)
        r.queue.remove(0)
        assertEquals(listOf("b", "c"), r.player.ids)
        assertEquals("b", r.playing)
        assertFalse(r.player.ended)
        r.assertInStep()
    }

    @Test
    fun removingTheLastSongOfAListThatHadEndedLeavesTheOneBeforePausedAtItsStart() {
        // The list played out (repeat off): removing its last song doesn't start the one before by itself.
        val r = rig(listOf("a", "b"), start = 1)
        r.player.nextAuto()
        assertTrue(r.player.ended)
        r.queue.remove(1)
        assertEquals("a", r.playing)
        assertFalse(r.player.ended)
        assertTrue(r.player.paused)
        r.assertInStep()
    }

    @Test
    fun offlinePreviousFromAControllerGoesToTheNearestSavedSongBeforeElseRestarts() {
        // A list started at c; b isn't saved: Previous goes to a, as Next goes to the next saved song.
        val r = rig(listOf("a", "b", "c", "d"), start = 2)
        r.unsaved = setOf("b")
        r.prev(0L)
        assertEquals("a", r.playing)
        // Neither saved: a restart, c plays on.
        r.player.next()
        r.player.next()
        r.unsaved = setOf("a", "b")
        r.prev(0L)
        assertEquals("c", r.playing)
        // Online, Media3's own: the song before, saved or not.
        r.unsaved = null
        r.prev(0L)
        assertEquals("b", r.playing)
        r.assertInStep()
    }

    @Test
    fun aMoveOfOneSongIsOneMove() {
        // ↑ ↓ keep what the player has loaded: one moveItem, nothing replaced.
        val r = rig((0 until 10).map { "t$it" }, start = 2)
        r.queue.move(7, 3)
        assertEquals(1, r.player.moves)
        assertEquals(0, r.player.replaces)
        r.assertInStep()
    }

    @Test
    fun aShuffleOf1500SongsIsOneChangeForTheService() {
        val r = rig((0 until 1_500).map { "t$it" }, start = 700, seed = 5L)
        r.changes = 0
        r.player.setShuffleMode(true)
        // The service's per-change work runs once, however many host steps the reorder took.
        assertEquals(1, r.changes)
        r.player.setShuffleMode(false)
        assertEquals(2, r.changes)
        // A step that changes nothing is no change.
        r.queue.move(3, 3)
        assertEquals(2, r.changes)
    }

    @Test
    fun undoOfASuggestionWithAutoplayOffPutsNothingOnThePlayer() {
        // PlaybackService's RESTORE on a list with the Autoplay setting off.
        val r = rig(listOf("a", "b"))
        r.queue.addBatch(listOf("s1", "s2"), auto = true)
        val token = r.queue.remove(2)
        assertFalse(r.queue.restore(token, autoplay = false))
        assertEquals(listOf("a", "b", "s2"), r.player.ids)
        r.assertInStep()
    }

    @Test
    fun aMoveTheQueuedSongsPutBackIsNoChange() {
        // QB5: ↑ on the first list song after the queued ones, ↓ on the last of them; the run puts each back.
        val r = rig(listOf("a", "b", "c"))
        r.queue.addToQueue(listOf("x", "y")) // a x y b c
        r.changes = 0
        r.hostCalls = 0
        r.queue.move(3, 2)
        r.queue.move(2, 3)
        assertEquals(0, r.changes)
        assertEquals(0, r.hostCalls)
        assertEquals(listOf("a", "x", "y", "b", "c"), r.player.ids)
    }

    @Test
    fun anEditThatChangesNothingMakesNoHostCall() {
        val r = rig((0 until 10).map { "t$it" }, start = 2)
        r.hostCalls = 0
        r.queue.move(3, 3)
        r.queue.removeIds(setOf("gone"))
        r.queue.dropUpcomingAuto()
        r.queue.trimHistory(QueueCommands.KEEP_PLAYED_AUTO, all = true)
        assertEquals(0, r.hostCalls)
    }

    @Test
    fun aListSetAroundTheQueueBecomesTheQueue() {
        // The debug builds' CI tone: the plugin's controller sets the player's list directly.
        val r = rig(listOf("a", "b"))
        r.changes = 0
        r.player.setItems(listOf("tone"), 0, 0L, listOf(MusicQueue.Kind.LIST))
        assertEquals(listOf("tone"), r.queue.entries.map { it.item })
        assertEquals(1, r.changes)
        r.queue.addToQueue(listOf("x"))
        assertEquals(listOf("tone", "x"), r.player.ids)
        r.assertInStep()
    }

    @Test
    fun aListSetAroundTheQueueKeepsNoQueuedSongs() {
        // The player holds only that list: queued songs the model kept would put the two out of step.
        val r = rig(listOf("a", "b"))
        r.queue.addToQueue(listOf("x"))
        r.player.setItems(listOf("tone", "y"), 0, 0L, List(2) { MusicQueue.Kind.LIST })
        assertEquals(listOf("tone", "y"), r.queue.entries.map { it.item })
        r.assertInStep()
    }

    @Test
    fun anItemAddedAroundTheQueueLeavesNoStaleKindTags() {
        // A controller with full access (Android Auto) adds an item: the queue becomes the player's list, all list
        // songs, so x's queued tag goes too.
        val r = rig(listOf("a", "b"))
        r.queue.addToQueue(listOf("x")) // a x b
        r.player.insert(3, listOf("y"), MusicQueue.Kind.LIST)
        assertEquals(listOf("a", "x", "b", "y"), r.queue.entries.map { it.item })
        r.assertInStep()
    }

    @Test
    fun aListOfTheSameLengthSetAroundTheQueueBecomesTheQueue() {
        // As the CI tone, over a queue of as many songs: the count alone doesn't tell.
        val r = rig(listOf("a", "b"))
        r.player.setItems(listOf("tone", "x"), 0, 0L, listOf(MusicQueue.Kind.LIST, MusicQueue.Kind.LIST))
        assertEquals(listOf("tone", "x"), r.queue.entries.map { it.item })
        r.queue.addToQueue(listOf("y"))
        assertEquals(listOf("tone", "y", "x"), r.player.ids)
        r.assertInStep()
    }

    @Test
    fun shuffleTurnedOnByTheSessionReordersLikeTheApps() {
        for (seed in 1L..25L) {
            val list = (0 until 12).map { "t$it" }
            // In the app, Shuffle is the model's (the shared rules' setShuffle), with this seed.
            val app = MusicQueue<String>({ it }, kotlin.random.Random(seed)).apply {
                setQueue(list, 4)
                toggleShuffle()
            }
            // A notification or Bluetooth press: the session sets the player's flag, the listener hears it.
            val r = rig(list, start = 4, seed = seed)
            r.player.setShuffleMode(true)
            assertEquals("seed $seed", app.entries.map { it.item }, r.player.ids)
            assertEquals(app.currentIndex, r.player.current)
            r.assertInStep("seed $seed")
            // And off again: the list order, from either.
            app.toggleShuffle()
            r.player.setShuffleMode(false)
            assertEquals(app.entries.map { it.item }, r.player.ids)
        }
    }

    @Test
    fun aRestoredShuffledSessionGoesBackToItsListOrderOnShuffleOff() {
        val r = Rig(1L)
        // PlaybackService.restoreLastSession: the flag first, not as a press.
        r.restoring = true
        r.player.setShuffleMode(true)
        r.restoring = false
        // Play order c, a, b with c playing; the list order a, b, c.
        r.queue.restoreSession(listOf("c", "a", "b"), List(3) { MusicQueue.Kind.LIST }, start = 0, positionMs = 61_000L, shuffled = true, original = intArrayOf(1, 2, 0))
        assertEquals(listOf("c", "a", "b"), r.player.ids)
        assertArrayEquals(intArrayOf(1, 2, 0), r.queue.originalIndices())
        r.assertInStep("restored")
        r.player.setShuffleMode(false)
        assertEquals(listOf("a", "b", "c"), r.player.ids)
        assertEquals("c", r.playing)
        assertEquals(null, r.queue.originalIndices())
        r.assertInStep("shuffle off")
    }

    @Test
    fun trimmingHistoryOfAnyKindKeepsTheLast50Played() {
        val r = rig((0 until 80).map { "t$it" })
        repeat(70) { r.player.nextAuto() }
        assertEquals("t70", r.playing)
        assertEquals(20, r.queue.trimHistory(50, all = true))
        assertEquals((20 until 80).map { "t$it" }, r.player.ids)
        assertEquals(50, r.player.current)
        assertEquals("t70", r.playing)
        r.assertInStep()
    }

    @Test
    fun playedAutoplaySongsAreTrimmedToTheLast50AsTheyPlay() {
        val r = rig(listOf("a", "b"))
        r.queue.addBatch((1..80).map { "s$it" }, auto = true)
        repeat(1 + 61) { r.player.nextAuto() } // b, then s1..s61: 60 autoplay songs played
        assertEquals("s61", r.playing)
        // The list songs and the 50 most recent played autoplay songs stay, in order.
        assertEquals(listOf("a", "b") + (11..80).map { "s$it" }, r.player.ids)
        assertEquals(0, r.queue.trimHistory(50, all = false))
        assertEquals((62..80).map { "s$it" }, r.upNext)
        r.assertInStep()
    }

    @Test
    fun anUndoTokenFromBeforeANewListDoesNothing() {
        val r = rig(listOf("a", "b", "c"))
        val token = r.queue.remove(1)
        assertTrue(token > 0L)
        r.setList(listOf("x", "y"), 0)
        assertFalse(r.queue.restore(token))
        assertEquals(listOf("x", "y"), r.player.ids)
        r.assertInStep()
    }

    @Test
    fun aBatchAfterTheEndPlaysOnFromItsFirstSong() {
        // PlaybackService goes on to songs added after the end while they are being added (SH3: at the end, unshuffled).
        for (seed in 0L until 20L) {
            val r = rig(listOf("a", "b", "c"), seed = seed)
            r.player.setShuffleMode(true)
            repeat(3) { r.player.nextAuto() }
            assertTrue(r.player.ended)
            r.afterChange = { if (r.player.ended) r.player.next() }
            r.queue.addBatch(listOf("s1", "s2", "s3", "s4"), auto = true)
            assertEquals("seed $seed", "s1", r.playing)
            assertEquals(listOf("s2", "s3", "s4"), r.upNext)
            r.assertInStep("seed $seed")
        }
    }

    @Test
    fun removeIdsOfThePlayingSongGoesOnToTheNextThatStays() {
        for (seed in 0L until 20L) {
            val r = rig(listOf("a", "m1", "b", "m2", "c"), start = 1, seed = seed)
            r.player.setShuffleMode(true)
            val expected = r.upNext.first { it != "m2" }
            val gone = r.queue.removeIds(setOf("m1", "m2"))
            assertEquals(NativeQueue.Removal(2, stopped = false), gone)
            assertEquals("seed $seed", expected, r.playing)
            assertFalse(r.player.ids.contains("m1") || r.player.ids.contains("m2"))
            r.assertInStep("seed $seed")
        }
    }

    @Test
    fun removeIdsStopsWhenNothingAfterThePlayingSongStays() {
        val r = rig(listOf("a", "b", "m1", "m2"), start = 2)
        assertEquals(NativeQueue.Removal(2, stopped = true), r.queue.removeIds(setOf("m1", "m2")))
        assertEquals(listOf("a", "b"), r.player.ids)
        assertEquals("b", r.playing)
        r.assertInStep()
        // Unknown ids: nothing happens.
        assertEquals(NativeQueue.Removal(0, stopped = false), r.queue.removeIds(setOf("x")))
    }

    @Test
    fun removeIdsAutoOnlyOfThePlayingSuggestionGoesOnToTheListSongAfterIt() {
        // NSFW off with an NSFW suggestion playing and a list song of an id sent too after it: that one stays and plays.
        val r = rig(listOf("a", "b"), start = 1)
        r.queue.addBatch(listOf("s"), auto = true)
        r.queue.skipTo(2)
        r.queue.addToQueue(listOf("l"))
        assertEquals(listOf("a", "b", "s", "l"), r.player.ids)
        assertEquals(NativeQueue.Removal(1, stopped = false), r.queue.removeIds(setOf("s", "l"), autoOnly = true))
        assertEquals(listOf("a", "b", "l"), r.player.ids)
        assertEquals("l", r.playing)
        r.assertInStep()
    }

    /** Counts the player's transitions from now on (a re-prepare of the playing song is one). */
    private fun Rig.countTransitions(): () -> Int {
        val inner = player.listener!!
        var n = 0
        player.listener = object : QueueRulesTest.FakePlayer.Listener by inner {
            override fun onTransition(auto: Boolean) {
                n++
                inner.onTransition(auto)
            }
        }
        return { n }
    }

    /** The playing song tapped in another list (Player: the list starts from it, keeping its place): the caller asks to keep it. */
    private fun Rig.keepList(list: List<String>, start: Int, positionMs: Long = 42_000L, shuffled: Boolean = false): Boolean =
        queue.setList(list, start, positionMs, shuffled, keep = true).also { player.setShuffleMode(shuffled) }

    @Test
    fun aNewListStartedOnThePlayingSongKeepsThatItemPlayingWhereItIs() {
        // The same item plays on: no setItems (no re-prepare, no new position), the items around it replaced, and it takes
        // the new list's item (its details) in place.
        val r = rig(listOf("a", "b", "c", "d"), start = 2)
        r.queue.addToQueue(listOf("x")) // a b c x d
        val uid = r.player.uids[r.player.current]
        val transitions = r.countTransitions()
        assertTrue(r.keepList(listOf("p", "q", "c", "s"), 2))
        assertEquals("c", r.playing)
        assertEquals(uid, r.player.uids[r.player.current])
        assertEquals(0, transitions())
        assertEquals(listOf(2 to "c"), r.player.adopted)
        // The songs you queued stay next (D20).
        assertEquals(listOf("p", "q", "c", "x", "s"), r.player.ids)
        r.assertInStep("in place")
        // Shuffled from it: the same.
        assertTrue(r.keepList(listOf("m", "c", "n", "o"), 1, shuffled = true))
        assertEquals("c", r.playing)
        assertEquals(0, r.player.current)
        assertEquals(uid, r.player.uids[r.player.current])
        assertEquals(0, transitions())
        r.assertInStep("shuffled")
    }

    @Test
    fun aKeptSongPlayedFromAutoplayOrTheQueueBecomesAListSong() {
        for (how in listOf("auto", "queued")) {
            val r = rig(listOf("a", "b"), start = 1)
            if (how == "auto") r.queue.addBatch(listOf("s"), auto = true) else r.queue.addToQueue(listOf("s"))
            r.player.next()
            assertEquals(how, "s", r.playing)
            assertNotEquals(how, MusicQueue.Kind.LIST, r.player.kinds[r.player.current])
            val uid = r.player.uids[r.player.current]
            assertTrue(how, r.keepList(listOf("p", "s", "q"), 1))
            assertEquals(how, uid, r.player.uids[r.player.current])
            assertEquals(how, MusicQueue.Kind.LIST, r.player.kinds[r.player.current])
            r.assertInStep(how)
        }
    }

    @Test
    fun aQueuedCopyOfTheKeptSongGoes() {
        // D22: the start song isn't also left waiting under Queued by you.
        val r = rig(listOf("a", "b", "c"), start = 2)
        r.queue.addToQueue(listOf("x", "c")) // a b c x c
        assertTrue(r.keepList(listOf("p", "c", "q"), 1))
        assertEquals(listOf("p", "c", "x", "q"), r.player.ids)
        r.assertInStep()
    }

    @Test
    fun onlyAKeepRequestKeepsThePlayingSong() {
        // Play, Shuffle or a station's round starting on the song playing start it over, as before.
        val r = rig(listOf("a", "b", "c"), start = 1)
        val uid = r.player.uids[r.player.current]
        val transitions = r.countTransitions()
        assertFalse(r.queue.setList(listOf("b", "d"), 0, 0L, false))
        assertEquals("b", r.playing)
        assertNotEquals(uid, r.player.uids[r.player.current])
        assertEquals(1, transitions())
        assertEquals(0L, r.player.lastPositionMs)
        r.assertInStep()
    }

    @Test
    fun aKeepRequestAfterTheListPlayedToItsEndStartsTheSongFromItsStart() {
        // Ended, the page's position is about the song's length: kept or played from there, it would be skipped at once.
        val r = rig(listOf("a", "b", "c"), start = 2)
        r.player.ended = true
        assertFalse(r.keepList(listOf("p", "c"), 1, positionMs = 180_000L))
        assertEquals("c", r.playing)
        assertEquals(0L, r.player.lastPositionMs)
        r.assertInStep()
    }

    @Test
    fun aNewListStartedOnAnotherSongReplacesThePlaylistAsBefore() {
        val r = rig(listOf("a", "b", "c"), start = 1)
        val uid = r.player.uids[r.player.current]
        val transitions = r.countTransitions()
        assertFalse(r.keepList(listOf("p", "q"), 0))
        assertEquals("p", r.playing)
        assertNotEquals(uid, r.player.uids[r.player.current])
        assertEquals(1, transitions())
        r.assertInStep()
    }
}
