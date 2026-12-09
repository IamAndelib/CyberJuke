package io.github.iamandelib.cyberjuke

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class IconSwitchTest {
    private val ids = listOf("dark", "light", "c64", "vt320", "matrix", "crypt", "bubblegum", "brutalist")
    private val all = ids.map { IconSwitch.alias(it, ids) }

    @Test
    fun offIsDark() {
        assertEquals("MainActivity", IconSwitch.alias("dark", ids))
        assertEquals("MainActivity", IconSwitch.alias("neon", ids))
        assertEquals("MainActivity", IconSwitch.alias(null, ids))
        assertEquals("MainActivity_c64", IconSwitch.alias("c64", ids))
        assertEquals("MainActivity_brutalist", IconSwitch.alias("brutalist", ids))
    }

    @Test
    fun waitsWhileVisibleOrPlaying() {
        assertTrue(IconSwitch.mayApply(visible = false, playing = false))
        assertFalse(IconSwitch.mayApply(visible = true, playing = false))
        assertFalse(IconSwitch.mayApply(visible = false, playing = true))
        assertFalse(IconSwitch.mayApply(visible = true, playing = true))
    }

    @Test
    fun enablesTheNewOneFirst() {
        assertEquals(
            listOf("MainActivity_c64" to true, "MainActivity" to false),
            IconSwitch.steps(listOf("MainActivity"), "MainActivity_c64"),
        )
        // Two on (a switch cut short): the wanted one stays, both others go.
        assertEquals(
            listOf("MainActivity" to false, "MainActivity_light" to false),
            IconSwitch.steps(listOf("MainActivity", "MainActivity_c64", "MainActivity_light"), "MainActivity_c64"),
        )
        assertEquals(emptyList<Pair<String, Boolean>>(), IconSwitch.steps(listOf("MainActivity_c64"), "MainActivity_c64"))
        assertEquals(8, all.toSet().size)
    }

    @Test
    fun lockingTheScreenIsntLeaving() {
        assertFalse(IconSwitch.stillInApp(openedOther = false, screenOn = true))
        // The screen went off (Power, or a timeout) with the app in front: it's still in front.
        assertTrue(IconSwitch.stillInApp(openedOther = false, screenOn = false))
        assertTrue(IconSwitch.stillInApp(openedOther = true, screenOn = true))
    }

    @Test
    fun anAliasLeftAtTheManifestsDefaultIsOnOnlyIfDark() {
        val enabled = android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED
        val disabled = android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED
        val default = android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
        assertTrue(IconSwitch.isOn("MainActivity", default))
        assertFalse(IconSwitch.isOn("MainActivity_c64", default))
        assertTrue(IconSwitch.isOn("MainActivity_c64", enabled))
        assertFalse(IconSwitch.isOn("MainActivity", disabled))
    }

    @Test
    fun noneEnabledMeansDark() {
        assertEquals("MainActivity", IconSwitch.repairTarget(emptyList()))
        assertNull(IconSwitch.repairTarget(listOf("MainActivity_c64")))
    }
}
