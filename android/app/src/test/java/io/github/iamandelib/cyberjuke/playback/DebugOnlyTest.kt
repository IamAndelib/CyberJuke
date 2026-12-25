package io.github.iamandelib.cyberjuke.playback

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The CI hooks' launch extras. The launcher activity is exported: on Android 10 to 12 reading any
 * extra unparcels them all, and one of a class the app doesn't have throws. So a release build
 * never reads them.
 */
class DebugOnlyTest {
    @Test
    fun aReleaseBuildNeverReadsTheExtras() {
        assertNull(debugOnly<String>(false) { throw AssertionError("extras read") })
    }

    @Test
    fun aDebugBuildReadsThem() {
        assertEquals("all", debugOnly(true) { "all" })
    }
}
