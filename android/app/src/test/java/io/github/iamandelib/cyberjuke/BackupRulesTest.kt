package io.github.iamandelib.cyberjuke

import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.w3c.dom.Element

/** The backup rules: Android 11 and older, cloud backup and device transfer exclude the same files. */
class BackupRulesTest {
    /** The `domain/path` of every exclude under each [blocks] element of res/xml/[name]. */
    private fun excludes(name: String, vararg blocks: String): List<Set<String>> {
        val doc = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(File("src/main/res/xml/$name.xml"))
        return blocks.map { tag ->
            val block = doc.getElementsByTagName(tag).item(0) as Element
            val ex = block.getElementsByTagName("exclude")
            (0 until ex.length).map { (ex.item(it) as Element).let { e -> e.getAttribute("domain") + "/" + e.getAttribute("path") } }.toSet()
        }
    }

    @Test
    fun everyRuleExcludesTheSameFilesTheWidgetsSongAmongThem() {
        val (old) = excludes("full_backup_content", "full-backup-content")
        val (cloud, transfer) = excludes("data_extraction_rules", "cloud-backup", "device-transfer")
        assertEquals(old, cloud)
        assertEquals(old, transfer)
        // The id of the song the widget shows, as last_session.xml's place in the queue.
        assertTrue(old.containsAll(listOf("sharedpref/last_session.xml", "sharedpref/widget.xml")))
    }
}
