package io.github.iamandelib.cyberjuke

import org.junit.Assert.assertEquals
import org.junit.Test

class AppThemesTest {
    private val ids = listOf("dark", "light", "c64", "vt320", "matrix", "crypt", "bubblegum", "brutalist")

    @Test
    fun aThemeIsFoundByItsId() {
        assertEquals(0, AppThemes.index("dark", ids))
        assertEquals(2, AppThemes.index("c64", ids))
        assertEquals(7, AppThemes.index("brutalist", ids))
    }

    @Test
    fun anUnknownOrMissingThemeIsDark() {
        for (id in listOf(null, "", "neon", "Dark")) assertEquals("$id", 0, AppThemes.index(id, ids))
    }
}
