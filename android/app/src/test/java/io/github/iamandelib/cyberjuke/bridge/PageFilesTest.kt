package io.github.iamandelib.cyberjuke.bridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/** The page's saved lists: a save is whole or didn't happen, and a removed list leaves nothing. */
class PageFilesTest {
    @get:Rule
    val dir = TemporaryFolder()

    private lateinit var files: PageFiles
    private val liked get() = File(dir.root, "data/cyberjuke/liked.json")
    private val unfinished get() = File(liked.path + ".tmp")

    @Before
    fun setUp() {
        files = PageFiles(File(dir.root, "data"), File(dir.root, "cache"))
    }

    @Test
    fun aListIsSavedAndReadBack() {
        assertNull(files.read("cyberjuke/liked.json"))
        files.write("cyberjuke/liked.json", "[\"Björk ♥\"]")
        files.write("cyberjuke-cache/lyrics.json", "{}")
        assertEquals("[\"Björk ♥\"]", files.read("cyberjuke/liked.json"))
        assertEquals("[\"Björk ♥\"]", liked.readText())
        assertEquals("{}", File(dir.root, "cache/cyberjuke-cache/lyrics.json").readText())
        assertFalse(unfinished.exists())
    }

    @Test
    fun theOldListIsThereUntilTheNewOneIs() {
        files.write("cyberjuke/liked.json", "[0]")
        val done = AtomicBoolean(false)
        val gone = AtomicBoolean(false)
        val watcher = thread { while (!done.get()) if (!liked.exists()) gone.set(true) }
        repeat(300) { files.write("cyberjuke/liked.json", "[$it]") }
        done.set(true)
        watcher.join()
        assertFalse("a moment without the list: a kill there loses it", gone.get())
    }

    @Test
    fun aSaveThatFailsSaysSoAndKeepsTheOldList() {
        files.write("cyberjuke/liked.json", "[1]")
        File(unfinished, "in-the-way").mkdirs() // nothing can be written there, as on a full disk
        assertThrows(IOException::class.java) { files.write("cyberjuke/liked.json", "[1,2]") }
        assertEquals("[1]", files.read("cyberjuke/liked.json"))
    }

    @Test
    fun aRemovedListLeavesNothingNotEvenAnUnfinishedSave() {
        files.write("cyberjuke/liked.json", "[1]")
        unfinished.writeText("[1,2]")
        files.remove("cyberjuke/liked.json")
        assertFalse(liked.exists())
        assertFalse(unfinished.exists())
        files.remove("cyberjuke/liked.json") // nothing there: fine too
    }

    @Test
    fun anUnfinishedSaveOfAnEarlierRunGoes() {
        files.write("cyberjuke/liked.json", "[1]")
        unfinished.writeText("[1,")
        files.write("cyberjuke-cache/lyrics.json", "{}")
        val inCache = File(dir.root, "cache/cyberjuke-cache/lyrics.json.tmp").apply { writeText("{") }
        files.dropUnfinished()
        assertFalse(unfinished.exists())
        assertFalse(inCache.exists())
        assertEquals("[1]", files.read("cyberjuke/liked.json"))
    }

    @Test
    fun aListThatCantBeReadIsNotAnEmptyOne() {
        assertTrue(liked.mkdirs())
        assertThrows(IOException::class.java) { files.read("cyberjuke/liked.json") }
    }

    @Test
    fun onlyThePagesOwnFiles() {
        for (path in listOf("", "liked.json", "cyberjuke/../x.json", "cyberjuke/a/b.json", "/cyberjuke/a.json", "other/a.json", "cyberjuke/a.txt")) {
            assertThrows(path, IOException::class.java) { files.write(path, "x") }
        }
    }
}
