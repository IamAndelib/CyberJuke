package io.github.iamandelib.cyberjuke.playback

import org.junit.Assert.assertEquals
import org.junit.Test

class PlayerGainTest {
    private val applied = HashMap<Any, Float>()
    private val gain = PlayerGain { player, v -> applied[player] = v }
    private val a = Any()
    private val b = Any()

    @Test
    fun offByDefault() {
        gain.setLoudness(a, -6.02f)
        assertEquals(1f, applied[a]!!, 0f)
    }

    @Test
    fun productOfAllThree() {
        gain.enabled = true
        gain.setLoudness(a, -6.02f)
        gain.setFade(a, 0.5f)
        gain.setSleep(0.5f)
        assertEquals(0.125f, applied[a]!!, 0.01f)
    }

    @Test
    fun factorsArePerPlayer() {
        // A crossfade from a loud track (a) into one with no value (b).
        gain.enabled = true
        gain.setLoudness(a, -6.02f)
        gain.setLoudness(b, null)
        assertEquals(0.5f, applied[a]!!, 0.01f)
        assertEquals(1f, applied[b]!!, 0f)
        gain.setFade(a, 0.2f)
        assertEquals(0.1f, applied[a]!!, 0.01f)
        assertEquals(1f, applied[b]!!, 0f)
        assertEquals(0.2f, gain.fade(a), 0f)
        assertEquals(1f, gain.fade(b), 0f)
    }

    @Test
    fun sleepEndsBackAtTheLoudnessLevel() {
        gain.enabled = true
        gain.setLoudness(a, -6.02f)
        gain.setSleep(0f)
        assertEquals(0f, applied[a]!!, 0f)
        gain.setSleep(1f)
        assertEquals(0.5f, applied[a]!!, 0.01f)
    }

    @Test
    fun turningOffRestoresAtOnce() {
        gain.enabled = true
        gain.setLoudness(a, -6.02f)
        gain.enabled = false
        assertEquals(1f, applied[a]!!, 0f)
    }

    @Test
    fun aForgottenPlayerIsNoLongerTouched() {
        gain.setLoudness(a, null)
        gain.forget(a)
        applied.clear()
        gain.setSleep(0.5f)
        assertEquals(null, applied[a])
    }
}
