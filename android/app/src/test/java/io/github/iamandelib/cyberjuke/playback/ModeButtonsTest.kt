package io.github.iamandelib.cyberjuke.playback

import androidx.media3.common.Player
import androidx.media3.session.CommandButton
import org.junit.Assert.assertEquals
import org.junit.Test

class ModeButtonsTest {
    @Test
    fun repeatStepsThroughTheAppsCycleAndShowsTheModeItIsIn() {
        // R1, as Now Playing's button (web nextRepeat): a list goes off, all, one, off.
        assertEquals(Player.REPEAT_MODE_ALL, ModeButtons.nextRepeat(Player.REPEAT_MODE_OFF, endless = false))
        assertEquals(Player.REPEAT_MODE_ONE, ModeButtons.nextRepeat(Player.REPEAT_MODE_ALL, endless = false))
        assertEquals(Player.REPEAT_MODE_OFF, ModeButtons.nextRepeat(Player.REPEAT_MODE_ONE, endless = false))
        // An endless queue goes off, one, off.
        assertEquals(Player.REPEAT_MODE_ONE, ModeButtons.nextRepeat(Player.REPEAT_MODE_OFF, endless = true))
        assertEquals(Player.REPEAT_MODE_OFF, ModeButtons.nextRepeat(Player.REPEAT_MODE_ONE, endless = true))
        assertEquals(CommandButton.ICON_REPEAT_OFF, ModeButtons.repeatIcon(Player.REPEAT_MODE_OFF))
        assertEquals(CommandButton.ICON_REPEAT_ALL, ModeButtons.repeatIcon(Player.REPEAT_MODE_ALL))
        assertEquals(CommandButton.ICON_REPEAT_ONE, ModeButtons.repeatIcon(Player.REPEAT_MODE_ONE))
        assertEquals("Repeat one", ModeButtons.repeatLabel(Player.REPEAT_MODE_ONE))
    }

    @Test
    fun anEndlessQueueHasNoRepeatAll() {
        // R1: whoever sets it (the app, the notification, Bluetooth), and a radio started under it.
        assertEquals(Player.REPEAT_MODE_OFF, ModeButtons.allowedRepeat(Player.REPEAT_MODE_ALL, endless = true))
        assertEquals(Player.REPEAT_MODE_ONE, ModeButtons.allowedRepeat(Player.REPEAT_MODE_ONE, endless = true))
        assertEquals(Player.REPEAT_MODE_ALL, ModeButtons.allowedRepeat(Player.REPEAT_MODE_ALL, endless = false))
    }

    @Test
    fun shuffleShowsWhetherItIsOn() {
        assertEquals(CommandButton.ICON_SHUFFLE_ON, ModeButtons.shuffleIcon(true))
        assertEquals(CommandButton.ICON_SHUFFLE_OFF, ModeButtons.shuffleIcon(false))
        assertEquals("Shuffle off", ModeButtons.shuffleLabel(false))
    }
}
