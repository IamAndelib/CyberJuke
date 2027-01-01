package io.github.iamandelib.cyberjuke.playback

import io.github.iamandelib.cyberjuke.unfinished
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class HeardLogTest {
    @get:Rule
    val dir = TemporaryFolder()
    private lateinit var file: File
    private lateinit var log: HeardLog

    @Before
    fun setUp() {
        file = File(dir.root, "heard.jsonl")
        log = HeardLog(file)
    }

    private fun song(id: String, membersOnly: Boolean = false) = LastSession.Entry(
        id = id, ytId = "dQw4w9WgXcQ", title = "Song $id", artist = null, artworkUrl = null, by = null, postUrl = null, membersOnly = membersOnly,
    )

    @Test
    fun whatPlayedWithNoPageWaitsForItOnce() {
        log.add(song("a"), 1_000L)
        log.add(song("b", membersOnly = true), 2_000L)
        // Read by another one, as after the app was closed.
        val heard = HeardLog(file).read()
        assertEquals(listOf(1_000L, 2_000L), heard.map { it.getLong("at") })
        assertEquals(listOf("a", "b"), heard.map { it.getJSONObject("track").getString("id") })
        assertEquals("Song a", heard[0].getJSONObject("track").getString("title"))
        // The page keeps those from another account.
        assertTrue(heard[1].getJSONObject("track").getBoolean("membersOnly"))

        // Closed before they were saved: they come again.
        assertEquals(2, HeardLog(file).read().size)
        log.add(song("c"), 3_000L)
        log.saved()
        assertEquals(listOf(3_000L), log.read().map { it.getLong("at") })
        log.saved()
        assertTrue(log.read().isEmpty())
        assertFalse(file.exists())
    }

    @Test
    fun aLineCutShortLosesOnlyItself() {
        log.add(song("a"), 1_000L)
        file.appendText("{\"at\":2000,\"tra\n")
        log.add(song("c"), 3_000L)
        assertEquals(listOf(1_000L, 3_000L), log.read().map { it.getLong("at") })
    }

    @Test
    fun signedOutOnlyTheMembersOnlyOnesGo() {
        log.add(song("a"), 1_000L)
        log.add(song("b", membersOnly = true), 2_000L)
        log.add(song("c"), 3_000L)
        log.dropMembersOnly()
        assertEquals(listOf(1_000L, 3_000L), log.read().map { it.getLong("at") })
    }

    @Test
    fun signedOutWhileThePageSavesThemNoneComesTwice() {
        log.add(song("a", membersOnly = true), 1_000L)
        log.add(song("b"), 2_000L)
        log.read()
        log.add(song("c"), 3_000L)
        log.dropMembersOnly()
        log.saved()
        // Only what the page wasn't given yet.
        assertEquals(listOf(3_000L), log.read().map { it.getLong("at") })
    }

    @Test
    fun signedOutOnAFullPhoneNoneOfThemStays() {
        log.add(song("a"), 1_000L)
        log.add(song("b", membersOnly = true), 2_000L)
        // Nothing can be written: a folder is where the new file would go.
        assertTrue(file.unfinished.mkdir())
        log.dropMembersOnly()
        assertTrue(log.read().isEmpty())
    }

    @Test
    fun keepsTheNewestOfVeryMany() {
        for (i in 1..HeardLog.MAX + 1) log.add(song("$i"), i.toLong())
        val at = log.read().map { it.getLong("at") }
        assertEquals(HeardLog.MAX / 2 + 1, at.size)
        assertEquals(HeardLog.MAX + 1L, at.last())
    }
}
