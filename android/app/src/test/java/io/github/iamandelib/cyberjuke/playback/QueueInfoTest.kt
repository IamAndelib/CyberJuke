package io.github.iamandelib.cyberjuke.playback

import androidx.media3.common.Player
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class QueueInfoTest {
    @After
    fun tearDown() = QueueInfo.clearLow()

    @Test
    fun anEndlessQueueLoadsNearItsEndAndAListKeepsItsSuggestionsAhead() {
        // A2: an endless queue (a radio, a station, Home's Shuffle) at 5 or fewer ahead, whatever the Autoplay setting.
        assertEquals(true, Stations.wantsMore(ahead = 5, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, mode = "radio", autoplay = false))
        assertEquals(false, Stations.wantsMore(ahead = 6, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, mode = "radio", autoplay = true))
        // A1: a list with Autoplay on gets its suggestions from its start, and more below 10 ahead.
        assertEquals(true, Stations.wantsMore(ahead = 40, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, mode = "list", autoplay = true))
        assertEquals(false, Stations.wantsMore(ahead = 40, autoAhead = 10, repeatMode = Player.REPEAT_MODE_OFF, mode = "list", autoplay = true))
        // R3 (and R2): nothing loads under repeat; a list with Autoplay off ends (A3).
        assertEquals(false, Stations.wantsMore(ahead = 0, autoAhead = 0, repeatMode = Player.REPEAT_MODE_ONE, mode = "radio", autoplay = true))
        assertEquals(false, Stations.wantsMore(ahead = 0, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, mode = "list", autoplay = false))
    }

    @Test
    fun aSongsRadioKeepsGoingOnlyWhileAutoplayIsOn() {
        // D28: a song tapped on Home or in Search plays alone with Autoplay off; a station or Home's Shuffle keeps going.
        assertEquals(true, Stations.wantsMore(ahead = 0, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, mode = "song", autoplay = true))
        assertEquals(false, Stations.wantsMore(ahead = 6, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, mode = "song", autoplay = true))
        assertEquals(false, Stations.wantsMore(ahead = 0, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, mode = "song", autoplay = false))
        assertEquals(false, Stations.wantsMore(ahead = 6, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, mode = "song", autoplay = false, reserve = true))
        assertEquals(true, Stations.wantsMore(ahead = 6, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, mode = "song", autoplay = true, reserve = true))
        assertEquals(true, Stations.wantsMore(ahead = 0, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, mode = "radio", autoplay = false))
        // Endless whatever the setting: Repeat goes off, one, off (R1). The page's mode comes through; anything else is a list.
        assertEquals(true, Stations.endless("song"))
        assertEquals("song", Stations.mode("song"))
        assertEquals("list", Stations.mode("x"))
    }

    @Test
    fun autoplayOffDropsWhatEachModeLinesUp() {
        // A3: a list's suggestions; D28: a song's radio's similar songs; a station or Home's Shuffle: nothing.
        assertEquals(Stations.AutoplayOffDrop.AUTO, Stations.dropOnAutoplayOff("list"))
        assertEquals(Stations.AutoplayOffDrop.AUTO, Stations.dropOnAutoplayOff(null))
        assertEquals(Stations.AutoplayOffDrop.LIST, Stations.dropOnAutoplayOff("song"))
        assertEquals(Stations.AutoplayOffDrop.NONE, Stations.dropOnAutoplayOff("radio"))
    }

    @Test
    fun aBatchForTheBackgroundsReserveGoesInBelow50AheadButNotUnderRepeat() {
        // The page tops an endless queue up to 50 ahead on going to the background: addAutoplay takes it.
        assertEquals(true, Stations.wantsMore(ahead = 6, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, mode = "radio", autoplay = false, reserve = true))
        assertEquals(false, Stations.wantsMore(ahead = 50, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, mode = "radio", autoplay = true, reserve = true))
        assertEquals(false, Stations.wantsMore(ahead = 6, autoAhead = 0, repeatMode = Player.REPEAT_MODE_ONE, mode = "radio", autoplay = true, reserve = true))
        // A list keeps A1's rule.
        assertEquals(false, Stations.wantsMore(ahead = 6, autoAhead = 10, repeatMode = Player.REPEAT_MODE_OFF, mode = "list", autoplay = true, reserve = true))
    }

    @Test
    fun aRunningLowIsKeptUntilAnswered() {
        // Said while the app was swiped away: the service won't say it again for this state,
        // so the plugin repeats lastLow to the page's next queueLow listener.
        val heard = ArrayList<String>()
        val l = QueueInfo.QueueLowListener { left, seed -> heard.add("$left $seed") }
        QueueInfo.emitQueueLow(2, "seed")
        assertEquals(2 to "seed", QueueInfo.lastLow)
        QueueInfo.addLow(l)
        assertEquals(emptyList<String>(), heard) // no replay here: nothing in the page listens yet
        QueueInfo.emitQueueLow(1, "seed")
        assertEquals(listOf("1 seed"), heard)
        // Answered (enough ahead again): nothing to repeat.
        QueueInfo.clearLow()
        assertNull(QueueInfo.lastLow)
        QueueInfo.removeLow(l)
    }

    @Test
    fun aChangeOfFillingIsToldOnceSoThePageNeverWaitsForNothing() {
        // A radio page that adds nothing changes no item: no player event would send the state.
        var told = 0
        val l = Runnable { told++ }
        QueueInfo.addFilling(l)
        try {
            QueueInfo.filling = true
            QueueInfo.filling = true
            QueueInfo.filling = false
            assertEquals(2, told)
            QueueInfo.removeFilling(l)
            QueueInfo.filling = true
            assertEquals(2, told)
        } finally {
            // A failure leaks neither the listener nor the flag into the other tests.
            QueueInfo.removeFilling(l)
            QueueInfo.filling = false
        }
    }
}
