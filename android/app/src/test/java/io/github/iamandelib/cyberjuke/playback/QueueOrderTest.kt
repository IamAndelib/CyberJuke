package io.github.iamandelib.cyberjuke.playback

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class QueueOrderTest {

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
}
