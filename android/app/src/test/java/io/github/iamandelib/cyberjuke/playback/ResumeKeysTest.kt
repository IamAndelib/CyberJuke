package io.github.iamandelib.cyberjuke.playback

import android.view.KeyEvent
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ResumeKeysTest {
    @Test
    fun onlyAPlayKeyStartsThePlayerOnEveryAndroid() {
        // Media3's receiver filters the others from Android 8 only; on 7 Next or Pause would start it.
        assertTrue(ResumeKeys.startsPlayback(KeyEvent.KEYCODE_MEDIA_PLAY))
        assertTrue(ResumeKeys.startsPlayback(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE))
        assertTrue(ResumeKeys.startsPlayback(KeyEvent.KEYCODE_HEADSETHOOK))
        assertFalse(ResumeKeys.startsPlayback(KeyEvent.KEYCODE_MEDIA_PAUSE))
        assertFalse(ResumeKeys.startsPlayback(KeyEvent.KEYCODE_MEDIA_NEXT))
        assertFalse(ResumeKeys.startsPlayback(KeyEvent.KEYCODE_MEDIA_STOP))
        assertFalse(ResumeKeys.startsPlayback(null))
    }

    @Test
    fun aKeyThatStartedTheServiceGetsNoSessionWhenNothingWasRestored() {
        // Started in the foreground for the key, the service would have to play: with nothing to play
        // Media3 then stops it cleanly instead of Android ending the app.
        assertFalse(ResumeKeys.servesKey(startedByKey = true, itemCount = 0))
        assertTrue(ResumeKeys.servesKey(startedByKey = true, itemCount = 3))
        assertTrue(ResumeKeys.servesKey(startedByKey = false, itemCount = 0))
    }
}
