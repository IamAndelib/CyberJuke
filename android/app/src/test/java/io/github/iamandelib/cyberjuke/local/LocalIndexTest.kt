package io.github.iamandelib.cyberjuke.local

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class LocalIndexTest {
    private fun dir(): File = Files.createTempDirectory("local").toFile()

    private fun entry(n: Int, folder: String = "tree-a") =
        LocalIndex.Entry("loc:000000000000000$n", folder, "content://x/$n", "$n.mp3", "Song $n", "Artist", "Album", 1000L * n, 10L * n, 20L * n, n % 2 == 0)

    @Test
    fun theFoldersAndSongsSurviveASaveAndALoad() {
        val d = dir()
        val a = LocalIndex(d)
        a.folders += LocalIndex.Folder("tree-a", "Music")
        a.entries[entry(1).id] = entry(1)
        a.entries[entry(2).id] = entry(2)
        a.save()
        val b = LocalIndex(d).apply { load() }
        assertEquals(listOf(LocalIndex.Folder("tree-a", "Music")), b.folders)
        assertEquals(listOf(entry(1), entry(2)), b.entries.values.toList())
        assertFalse(File(d, "index.json.tmp").exists())
    }

    @Test
    fun aBrokenFileOrAnotherVersionReadsAsEmpty() {
        assertNull(LocalIndex.decode("{not json"))
        assertNull(LocalIndex.decode("""{"version":3,"folders":[],"songs":[]}"""))
        val d = dir()
        File(d, "index.json").writeText("garbage")
        val i = LocalIndex(d).apply { load() }
        assertTrue(i.folders.isEmpty() && i.entries.isEmpty())
    }

    @Test
    fun albumArtistTrackDiscAndYearAreKept() {
        val e = entry(1).copy(albumArtist = "Various", track = 4, disc = 2, year = 1990)
        val (_, songs) = LocalIndex.decode(LocalIndex.encode(listOf(LocalIndex.Folder("tree-a", "Music")), listOf(e)))!!
        assertEquals(listOf(e), songs)
    }

    @Test
    fun aVersion1IndexStillReadsAndItsSongsAreReadAgain() {
        val v1 = """{"version":1,"folders":[{"id":"tree-a","name":"Music"}],"songs":[{"id":"loc:0000000000000001","folder":"tree-a","uri":"content://x/1","name":"1.mp3","title":"Song 1","artist":"Artist","album":"Album","durationMs":1000,"size":10,"modified":20,"cover":false}]}"""
        val (_, songs) = LocalIndex.decode(v1)!!
        val e = songs.single()
        assertEquals(1, e.tags)
        assertEquals(0, e.track)
        assertTrue(LocalRules.needsRead(e, 10, 20))
        assertFalse(LocalRules.needsRead(e.copy(tags = LocalRules.TAGS), 10, 20))
    }

    @Test
    fun aFolderTakesOverTheSongsOfTheOnesItHolds() {
        val d = dir()
        val i = LocalIndex(d)
        val inner = LocalIndex.Folder("tree-a", "Albums")
        i.folders += inner
        i.folders += LocalIndex.Folder("tree-b", "Other")
        i.entries[entry(1).id] = entry(1)
        i.entries[entry(2).id] = entry(2, folder = "tree-b")
        i.folders += LocalIndex.Folder("tree-all", "Music")
        i.absorb("tree-all", listOf(inner))
        assertEquals(listOf("tree-b", "tree-all"), i.folders.map { it.id })
        // Still there, and played from where it was, also if the app is closed before the look is done.
        i.save()
        val after = LocalIndex(d).apply { load() }
        assertEquals(entry(1).copy(folder = "tree-all"), after.entries[entry(1).id])
        assertEquals("tree-b", after.entries[entry(2).id]?.folder)
        // Not by one removed meanwhile.
        i.absorb("tree-gone", i.folders.toList())
        assertEquals(2, i.folders.size)
    }

    @Test
    fun aLookThatMissedAFolderInsideRemovesNothing() {
        val i = LocalIndex(dir())
        i.folders += LocalIndex.Folder("tree-a", "Music")
        for (n in 1..3) i.entries[entry(n).id] = entry(n)
        val art = i.artFile(entry(2).id).apply { parentFile!!.mkdirs(); writeText("x") }
        val found = mapOf(entry(1).id to entry(1), entry(4).id to entry(4))
        i.take("tree-a", found, whole = false)
        assertEquals(listOf(1, 2, 3, 4).map { entry(it).id }, i.entries.keys.toList())
        assertTrue(art.exists())
        i.take("tree-a", found, whole = true)
        assertEquals(listOf(1, 4).map { entry(it).id }, i.entries.keys.toList())
        assertFalse(art.exists())
        // Removed while it was looked through.
        i.removeFolder("tree-a")
        i.take("tree-a", found, whole = true)
        assertTrue(i.entries.isEmpty())
    }

    @Test
    fun aSongWithABadIdOrOfAFolderNoLongerChosenIsDropped() {
        val text = LocalIndex.encode(listOf(LocalIndex.Folder("tree-a", "Music")), listOf(entry(1), entry(2, "tree-gone"), entry(3).copy(id = "loc:bad")))
        val (_, songs) = LocalIndex.decode(text)!!
        assertEquals(listOf(entry(1)), songs)
    }

    @Test
    fun removingAFolderDropsItsSongsAndCoversOnly() {
        val d = dir()
        val i = LocalIndex(d)
        i.folders += LocalIndex.Folder("tree-a", "Music")
        i.folders += LocalIndex.Folder("tree-b", "Albums")
        listOf(entry(1), entry(2, "tree-b")).forEach { i.entries[it.id] = it }
        i.artFile(entry(1).id).apply { parentFile!!.mkdirs(); writeText("jpg") }
        i.removeFolder("tree-a")
        assertEquals(listOf("tree-b"), i.folders.map { it.id })
        assertEquals(listOf(entry(2, "tree-b").id), i.entries.keys.toList())
        assertFalse(i.artFile(entry(1).id).exists())
    }

    @Test
    fun clearLeavesNothingBehind() {
        val d = dir()
        val i = LocalIndex(d)
        i.folders += LocalIndex.Folder("tree-a", "Music")
        i.entries[entry(1).id] = entry(1)
        i.save()
        i.clear()
        assertFalse(d.exists())
        assertTrue(i.folders.isEmpty() && i.entries.isEmpty())
    }

    @Test
    fun aSaveThatCantBeWrittenSaysSoInsteadOfThrowing() {
        val notADir = Files.createTempFile("local", ".json").toFile()
        val i = LocalIndex(notADir)
        i.folders += LocalIndex.Folder("tree-a", "Music")
        assertFalse(i.save())
        assertEquals(1, i.folders.size)
        assertTrue(LocalIndex(dir()).apply { folders += LocalIndex.Folder("tree-a", "Music") }.save())
    }

    @Test
    fun coversNoSongHasAreSweptAway() {
        val d = dir()
        val i = LocalIndex(d)
        i.folders += LocalIndex.Folder("tree-a", "Music")
        i.entries[entry(2).id] = entry(2) // has a cover
        i.entries[entry(4).id] = entry(4).copy(cover = false)
        listOf(2, 3, 4).forEach { n -> i.artFile(entry(n).id).apply { parentFile!!.mkdirs(); writeText("jpg") } }
        File(d, "art/0000000000000005.jpg.tmp").writeText("half")
        i.dropStrayArt()
        assertEquals(listOf("0000000000000002.jpg"), File(d, "art").list()!!.sorted())
    }

    @Test
    fun aFileThatCannotBeReadIsLeftForTheNextStart() {
        val d = dir()
        val newer = """{"version":99,"folders":[{"id":"tree-a","name":"Music"}],"songs":[]}"""
        val file = File(d, "index.json").apply { writeText(newer) }
        val cover = File(d, "art/1.jpg").apply { parentFile!!.mkdirs(); writeText("x") }
        val i = LocalIndex(d).apply { load() }
        assertTrue(i.unreadable)
        // What a start does with nothing in the list.
        i.dropStrayArt()
        assertTrue(i.store())
        assertEquals(newer, file.readText())
        assertTrue(cover.exists())
        // A folder chosen now is written down, in its place.
        i.folders += LocalIndex.Folder("tree-b", "New")
        assertTrue(i.store())
        assertFalse(i.unreadable)
        assertEquals(listOf(LocalIndex.Folder("tree-b", "New")), LocalIndex(d).apply { load() }.folders)
        // The last one removed: everything goes.
        i.removeFolder("tree-b")
        i.store()
        assertFalse(file.exists())
        // Turned off with an unreadable file: that goes too.
        File(d.apply { mkdirs() }, "index.json").writeText("garbage")
        LocalIndex(d).apply { load() }.clear()
        assertFalse(file.exists())
    }
}
