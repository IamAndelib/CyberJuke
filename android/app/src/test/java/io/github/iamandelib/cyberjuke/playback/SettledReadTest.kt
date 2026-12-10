package io.github.iamandelib.cyberjuke.playback

import java.io.File
import java.io.FileNotFoundException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/**
 * The widget's look at the last session, while the service may be writing it: AtomicFile's own
 * read would delete a write in progress (`.new`, API 30+) or put the backup back over it (`.bak`,
 * API 29 and older), so that save would be lost. [readSettled] only reads.
 */
class SettledReadTest {
    @get:Rule
    val dir = TemporaryFolder()

    private fun file(name: String, text: String? = null) =
        File(dir.root, name).also { f -> text?.let { f.writeText(it) } }

    private fun ByteArray?.text() = this?.toString(Charsets.UTF_8)

    @Test
    fun aWriteInProgressIsLeftAlone() {
        val base = file("last-session.json", "old")
        val next = file("last-session.json.new", "half")
        assertEquals("old", readSettled(base).text())
        assertEquals("half", next.readText())
    }

    @Test
    fun aLegacyWriteReadsTheBackup() {
        val base = file("last-session.json", "ha")
        val backup = file("last-session.json.bak", "old")
        assertEquals("old", readSettled(base).text())
        assertEquals("ha", base.readText())
        assertEquals("old", backup.readText())
    }

    @Test
    fun noFileIsNull() {
        assertNull(readSettled(file("last-session.json")))
    }

    @Test
    fun theBackupGoneMidReadFallsBackToTheBase() {
        val base = file("last-session.json", "new")
        file("last-session.json.bak", "old")
        val open = { f: File -> if (f == base) f.readBytes() else throw FileNotFoundException() }
        assertEquals("new", readSettled(base, open).text())
    }

    @Test
    fun aLegacyWriteStartedMidReadReadsTheBackup() {
        val base = file("last-session.json", "old")
        // Read the base just as a write starts on API 29 and older: the base is moved to .bak and
        // the new one is half written.
        val open = { f: File ->
            if (f == base) {
                base.renameTo(File(base.path + ".bak"))
                base.writeText("ha")
            }
            f.readBytes()
        }
        assertEquals("old", readSettled(base, open).text())
    }

    @Test
    fun theBaseGoneMidRenameReadsTheBackup() {
        val base = file("last-session.json", "old")
        // The base read lands between the legacy write's rename to .bak and its new base.
        val open = { f: File ->
            if (f == base) {
                base.renameTo(File(base.path + ".bak"))
                throw FileNotFoundException()
            }
            f.readBytes()
        }
        assertEquals("old", readSettled(base, open).text())
    }

    @Test
    fun atStartTheBackupOfAnUnfinishedLegacyWriteCounts() {
        // API 29 and older: a write moves the base to .bak first. The process killed right then
        // leaves only the .bak, which AtomicFile's own read puts back; that save isn't lost.
        val base = file("last-session.json")
        assertFalse(hasSavedCopy(base))
        file("last-session.json.bak", "kept")
        assertTrue(hasSavedCopy(base))
        File(base.path + ".bak").delete()
        file("last-session.json", "new")
        assertTrue(hasSavedCopy(base))
    }
}
