package io.github.iamandelib.cyberjuke.playback

import android.content.Context
import android.content.Intent
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaButtonReceiver

/**
 * Play on headphones, Bluetooth or a car after the app was swiped away: Android sends the key
 * here, and Media3 starts [PlaybackService], which restores the last session and plays it
 * (Media3's playback resumption). With no last session saved the service isn't started: started
 * for a key, it must play, or Android stops the app with an error.
 */
@OptIn(UnstableApi::class)
class ResumeButtonReceiver : MediaButtonReceiver() {
    override fun shouldStartForegroundService(context: Context, intent: Intent): Boolean =
        hasSavedSession(context)
}
