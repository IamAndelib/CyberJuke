package io.github.iamandelib.cyberjuke.playback

import org.junit.Assert.assertEquals
import org.junit.Test

class IndexCheckTest {
    private val ids = listOf("a", "b", "c")
    private val idAt: (Int) -> String = { ids[it] }

    @Test
    fun anIndexPastTheEndIsStaleWhenTheCallerSaidWhatItSaw() {
        // K2: the plugin's MediaController can still show items the player trimmed; the page resyncs quietly.
        assertEquals(IndexCheck.STALE, IndexCheck.of(3, ids.size, "c", idAt = idAt))
        assertEquals(IndexCheck.STALE, IndexCheck.of(-1, ids.size, "a", idAt = idAt))
        assertEquals(IndexCheck.STALE, IndexCheck.of(0, ids.size, "a", to = 3, idAt = idAt))
        assertEquals(IndexCheck.STALE, IndexCheck.of(0, 0, "a", idAt = idAt))
    }

    @Test
    fun anIndexPastTheEndWithoutAnExpectedIdIsBad() {
        assertEquals(IndexCheck.BAD, IndexCheck.of(3, ids.size, null, idAt = idAt))
        assertEquals(IndexCheck.BAD, IndexCheck.of(0, ids.size, null, to = -1, idAt = idAt))
    }

    @Test
    fun anIndexInRangeIsStaleOnlyWhenItHoldsAnotherId() {
        assertEquals(IndexCheck.STALE, IndexCheck.of(1, ids.size, "c", idAt = idAt))
        assertEquals(IndexCheck.OK, IndexCheck.of(1, ids.size, "b", idAt = idAt))
        assertEquals(IndexCheck.OK, IndexCheck.of(2, ids.size, "c", to = 0, idAt = idAt))
        assertEquals(IndexCheck.OK, IndexCheck.of(1, ids.size, null) { error("no id to compare") })
    }
}
