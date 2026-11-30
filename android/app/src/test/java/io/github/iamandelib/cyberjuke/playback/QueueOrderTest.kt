package io.github.iamandelib.cyberjuke.playback

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

class QueueOrderTest {

    /** The selection-style moves as they were first written, one indexOf per position: the reference. */
    private fun selectionMoves(target: IntArray): List<Pair<Int, Int>> {
        val list = target.indices.toMutableList()
        val out = ArrayList<Pair<Int, Int>>()
        for (p in target.indices) {
            val at = list.indexOf(target[p])
            if (at != p) {
                list.add(p, list.removeAt(at))
                out.add(at to p)
            }
        }
        return out
    }

    private fun apply(n: Int, moves: List<Pair<Int, Int>>): IntArray {
        val list = (0 until n).toMutableList()
        for ((from, to) in moves) list.add(to, list.removeAt(from))
        return list.toIntArray()
    }

    @Test
    fun movesReachTarget() {
        // Two songs brought forward: two moves.
        val target = intArrayOf(0, 1, 2, 7, 5, 3, 4, 6, 8, 9)
        val moves = QueueOrder.moves(target)
        assertEquals(2, moves.size)
        assertArrayEquals(target, apply(10, moves))
        val target2 = intArrayOf(1, 2, 3, 0, 4)
        assertArrayEquals(target2, apply(5, QueueOrder.moves(target2)))
        assertTrue(QueueOrder.moves(IntArray(5) { it }).isEmpty())
        assertTrue(QueueOrder.moves(intArrayOf(0, 0, 1)).isEmpty())
    }

    @Test
    fun aWholeShuffleTakesFewerMovesThanSongs() {
        for (seed in 0L until 10L) {
            val target = (0 until 1_500).shuffled(kotlin.random.Random(seed)).toIntArray()
            val moves = QueueOrder.moves(target)
            assertTrue(moves.size < 1_500)
            assertArrayEquals(target, apply(1_500, moves))
        }
    }

    @Test
    fun movesAreTheSelectionMovesOnRandomPermutations() {
        for (seed in 1L..25L) {
            val rnd = Random(seed)
            val n = rnd.nextInt(1, 400)
            val shuffled = (0 until n).shuffled(rnd).toIntArray()
            // A list that mostly kept its order: a few songs moved, as ↑ ↓ and Add to queue do.
            val nearly = (0 until n).toMutableList().apply { repeat(3) { add(rnd.nextInt(size), removeAt(rnd.nextInt(size))) } }.toIntArray()
            for (target in listOf(shuffled, nearly)) {
                assertEquals("seed $seed", selectionMoves(target), QueueOrder.moves(target))
                assertArrayEquals("seed $seed", target, apply(n, QueueOrder.moves(target)))
            }
        }
    }

    @Test
    fun a2000SongListThatKeptItsOrderTakesNoMovesAndAShuffleReachesItsOrder() {
        assertTrue(QueueOrder.moves(IntArray(2_000) { it }).isEmpty())
        val shuffled = (0 until 2_000).shuffled(Random(7)).toIntArray()
        assertArrayEquals(shuffled, apply(2_000, QueueOrder.moves(shuffled)))
    }

    @Test
    fun previousGoesToTheNearestSongHeardElseRestartsAndWrapsOnlyFromTheFirstUnderRepeatAll() {
        // The service's Previous for every controller (Player.previousTarget, D25): 9 songs, started at the 5th (4).
        val max = QueueCommands.MAX_SEEK_TO_PREVIOUS_MS
        fun previous(current: Int, heard: Set<Int>, repeatAll: Boolean = false, positionMs: Long = 0L) =
            QueueOrder.previous(current, 9, repeatAll, positionMs, max) { it in heard }
        assertEquals(-1, previous(4, emptySet()))
        assertEquals(-1, previous(4, emptySet(), repeatAll = true))
        assertEquals(4, previous(5, setOf(4)))
        // A tap from the 6th to the 9th: the 7th and 8th weren't heard.
        assertEquals(5, previous(8, setOf(4, 5)))
        // P1: from past the first seconds, a restart.
        assertEquals(-1, previous(5, setOf(4), positionMs = max + 1))
        assertEquals(4, previous(5, setOf(4), positionMs = max))
        // Repeat all from the first song: the last, heard or not.
        assertEquals(8, previous(0, emptySet(), repeatAll = true))
        assertEquals(-1, previous(0, emptySet()))
        assertEquals(-1, QueueOrder.previous(0, 1, true, 0L, max) { true })
        assertEquals(-1, QueueOrder.previous(-1, 0, false, 0L, max) { true })
        // Offline: past a heard song that isn't saved to one that is; the last under repeat all only if saved.
        assertEquals(3, QueueOrder.previous(5, 9, false, 0L, max, playable = { it != 4 }) { it in setOf(3, 4) })
        assertEquals(-1, QueueOrder.previous(5, 9, false, 0L, max, playable = { it != 4 }) { it == 4 })
        assertEquals(-1, QueueOrder.previous(0, 9, true, 0L, max, playable = { it != 8 }) { false })
    }
}
