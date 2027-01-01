package io.github.iamandelib.cyberjuke.bridge

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class EraseTest {
    private val done = mutableListOf<String>()

    private fun erase(fileWritten: Boolean, keyGoes: Boolean = true): Boolean {
        var key = true
        return Erase.value(
            erase = { done += "erase"; fileWritten },
            deleteKey = { done += "key"; if (keyGoes) key = false },
            hasKey = { key },
        )
    }

    @Test
    fun theValueGoesAndTheKeyStays() {
        assertTrue(erase(fileWritten = true))
        assertEquals(listOf("erase"), done)
    }

    @Test
    fun onAFullPhoneTheKeyGoesSoTheValueCanNeverBeRead() {
        assertTrue(erase(fileWritten = false))
        assertEquals(listOf("erase", "key"), done)
    }

    @Test
    fun neitherGoneIsAFailure() {
        assertFalse(erase(fileWritten = false, keyGoes = false))
    }
}
