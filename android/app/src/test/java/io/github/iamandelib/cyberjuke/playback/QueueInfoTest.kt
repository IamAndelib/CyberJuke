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
        assertEquals(true, Stations.wantsMore(ahead = 5, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, endless = true, autoplay = false))
        assertEquals(false, Stations.wantsMore(ahead = 6, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, endless = true, autoplay = true))
        // A1: a list with Autoplay on gets its suggestions from its start, and more below 10 ahead.
        assertEquals(true, Stations.wantsMore(ahead = 40, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, endless = false, autoplay = true))
        assertEquals(false, Stations.wantsMore(ahead = 40, autoAhead = 10, repeatMode = Player.REPEAT_MODE_OFF, endless = false, autoplay = true))
        // R3 (and R2): nothing loads under repeat; a list with Autoplay off ends (A3).
        assertEquals(false, Stations.wantsMore(ahead = 0, autoAhead = 0, repeatMode = Player.REPEAT_MODE_ONE, endless = true, autoplay = true))
        assertEquals(false, Stations.wantsMore(ahead = 0, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, endless = false, autoplay = false))
    }

    @Test
    fun aBatchForTheBackgroundsReserveGoesInBelow50AheadButNotUnderRepeat() {
        // The page tops an endless queue up to 50 ahead on going to the background: addAutoplay takes it.
        assertEquals(true, Stations.wantsMore(ahead = 6, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, endless = true, autoplay = false, reserve = true))
        assertEquals(false, Stations.wantsMore(ahead = 50, autoAhead = 0, repeatMode = Player.REPEAT_MODE_OFF, endless = true, autoplay = true, reserve = true))
        assertEquals(false, Stations.wantsMore(ahead = 6, autoAhead = 0, repeatMode = Player.REPEAT_MODE_ONE, endless = true, autoplay = true, reserve = true))
        // A list keeps A1's rule.
        assertEquals(false, Stations.wantsMore(ahead = 6, autoAhead = 10, repeatMode = Player.REPEAT_MODE_OFF, endless = false, autoplay = true, reserve = true))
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
}
