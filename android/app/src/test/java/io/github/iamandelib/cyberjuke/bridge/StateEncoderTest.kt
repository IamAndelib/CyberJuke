package io.github.iamandelib.cyberjuke.bridge

import io.github.iamandelib.cyberjuke.playback.MusicQueue.Kind
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StateEncoderTest {
    @Test
    fun theStateSaysTheKindOfEveryQueueEntryPlayedPlayingAndUpcoming() {
        // Played: a list song and a suggestion; playing: a played queued one; upcoming: queued, list, autoplay.
        val kinds = listOf(Kind.LIST, Kind.AUTO, Kind.ONCE, Kind.QUEUED, Kind.LIST, Kind.AUTO)
        val state = JSONObject()
        StateEncoder.putQueue(state, kinds.size, filling = false) { kinds[it] }
        assertEquals("laoqla", state.getString("queueKinds"))
        assertFalse(state.getBoolean("filling"))
    }

    @Test
    fun theStateSaysWhenMoreIsLoading() {
        val state = JSONObject()
        StateEncoder.putQueue(state, 0, filling = true) { Kind.LIST }
        assertEquals("", state.getString("queueKinds"))
        assertTrue(state.getBoolean("filling"))
    }

    @Test
    fun theStateSaysWhatIsLeftOfTheSleepTimer() {
        val state = JSONObject()
        StateEncoder.putSleep(state, leftMs = 90_000L, endOfTrack = false)
        assertEquals(90_000L, state.getLong("sleepMs"))
        assertFalse(state.getBoolean("sleepEndOfTrack"))
        StateEncoder.putSleep(state, leftMs = null, endOfTrack = true)
        assertTrue(state.isNull("sleepMs"))
        assertTrue(state.getBoolean("sleepEndOfTrack"))
    }
}
