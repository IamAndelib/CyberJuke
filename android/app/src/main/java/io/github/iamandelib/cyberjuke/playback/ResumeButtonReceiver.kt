package io.github.iamandelib.cyberjuke.playback

import android.content.Context
import android.content.Intent
import android.view.KeyEvent
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaButtonReceiver

/**
 * Play on headphones, Bluetooth or a car after the app was swiped away: Android sends the key
 * here, and Media3 starts [PlaybackService], which restores the last session and plays it
 * (Media3's playback resumption). Only a Play key, and only with a last session saved: started
 * for a key, the service must play, or Android ends the app ([ResumeKeys.servesKey] covers a
 * session that can't be restored).
 */
@OptIn(UnstableApi::class)
class ResumeButtonReceiver : MediaButtonReceiver() {
    override fun shouldStartForegroundService(context: Context, intent: Intent): Boolean {
        // The untyped getter, as in PlaybackService: the typed one is unreliable on Android 13.
        val key = try {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra<KeyEvent>(Intent.EXTRA_KEY_EVENT)?.keyCode
        } catch (e: Exception) {
            null
        }
        return ResumeKeys.startsPlayback(key) && hasSavedSession(context)
    }
}

internal object ResumeKeys {
    /** Only a key that means play resumes the last session (Media3's receiver lets only these through too). */
    fun startsPlayback(keyCode: Int?): Boolean =
        keyCode == KeyEvent.KEYCODE_MEDIA_PLAY || keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE ||
            keyCode == KeyEvent.KEYCODE_HEADSETHOOK

    /**
     * Whether a key (the receiver's or the widget's ▶) that started the service gets the session.
     * With nothing restored there's nothing to play, so no: Media3 then stops the service cleanly.
     */
    fun servesKey(startedByKey: Boolean, itemCount: Int): Boolean = !startedByKey || itemCount > 0
}
