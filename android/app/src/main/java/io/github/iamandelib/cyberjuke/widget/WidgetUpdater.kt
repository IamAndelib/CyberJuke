package io.github.iamandelib.cyberjuke.widget

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.os.Build
import android.os.Handler
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.util.BitmapLoader
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.util.Util
import com.google.common.util.concurrent.FutureCallback
import com.google.common.util.concurrent.Futures
import io.github.iamandelib.cyberjuke.playback.SleepInfo

/**
 * Keeps the home-screen widgets up to date from the playback service: what plays and its cover
 * as they change, and the bar about every 10 s only while playing with the screen on (Metrolist's
 * rule: never a tick while paused or with the screen off). The cover comes from the session's own
 * bitmap loader, so the notification's fetch (or a saved cover) is reused: no new request.
 * The sleep timer shows as it's set, runs out or is turned off (it counts down by itself, [WidgetSleep]).
 * Main thread only.
 */
@OptIn(UnstableApi::class)
internal class WidgetUpdater(
    private val context: Context,
    private val handler: Handler,
    private val player: () -> Player?,
    private val bitmapLoader: () -> BitmapLoader?,
    /** The screen came on: the sleep timer's step may have waited through deep sleep. */
    private val woke: () -> Unit = {},
) {
    private var screenOn = true
    private var registered = false

    /** The song (and cover address) whose cover was last asked for. */
    private var artAskedFor: String? = null

    private val tick = Runnable { push(); schedule() }

    /** The sleep timer changed (on the main thread, as the timer runs there). */
    private val sleepChanged = Runnable { push() }

    private val screen = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
            screenOn = intent.action == Intent.ACTION_SCREEN_ON
            // On again: where it is now, at once (a sleep timer that ran out meanwhile is over first).
            if (screenOn) {
                woke()
                push()
            }
            schedule()
        }
    }

    fun start() {
        screenOn = (context.getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive
        try {
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_SCREEN_OFF)
            }
            // System broadcasts: delivered to a non-exported receiver too.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                context.registerReceiver(screen, filter, Context.RECEIVER_NOT_EXPORTED)
            } else {
                context.registerReceiver(screen, filter)
            }
            registered = true
        } catch (e: Exception) {
            Log.w(TAG, "No screen receiver: ${e.javaClass.simpleName}")
        }
        SleepInfo.add(sleepChanged)
    }

    /** The service is going: the widget keeps the song, paused; its taps open the app from now on. */
    fun stop() {
        handler.removeCallbacks(tick)
        SleepInfo.remove(sleepChanged)
        if (registered) {
            runCatching { context.unregisterReceiver(screen) }
            registered = false
        }
        JukeWidget.shown?.let { JukeWidget.push(context, it.stopped()) }
    }

    /**
     * The player changed without telling its listeners: a crossfade's hand-over to the player
     * that's already on the next song. The widget catches up as for a track change.
     */
    fun caughtUp(p: Player) {
        loadArt(p)
        push()
        schedule()
    }

    fun onEvents(p: Player, events: Player.Events) {
        if (events.containsAny(Player.EVENT_MEDIA_METADATA_CHANGED, Player.EVENT_MEDIA_ITEM_TRANSITION)) loadArt(p)
        if (events.containsAny(
                Player.EVENT_MEDIA_METADATA_CHANGED,
                Player.EVENT_PLAY_WHEN_READY_CHANGED,
                Player.EVENT_IS_PLAYING_CHANGED,
                // The end of the list, or a stop after an error: play shows again.
                Player.EVENT_PLAYBACK_STATE_CHANGED,
                Player.EVENT_MEDIA_ITEM_TRANSITION,
                Player.EVENT_TIMELINE_CHANGED,
                Player.EVENT_POSITION_DISCONTINUITY,
            )
        ) {
            push()
            schedule()
        }
    }

    private fun push() {
        val p = player() ?: return
        val m = p.mediaMetadata
        val position = if (p.playbackState == Player.STATE_ENDED) 0L else p.currentPosition
        val duration = p.duration.takeIf { it != C.TIME_UNSET && it > 0L } ?: m.durationMs ?: 0L
        val now = SystemClock.elapsedRealtime()
        val sleep = WidgetSleep.of(SleepInfo.endsAt, SleepInfo.endOfTrack, now, if (duration > 0L) (duration - position).coerceAtLeast(0L) else null, p.isPlaying)
        val state = WidgetState.of(p.currentMediaItem?.mediaId, m.title, m.artist, !Util.shouldShowPlayButton(p), position, duration, sleep)
        // Nothing left (its cover deleted): the same song played again asks for its cover anew.
        if (state == WidgetState.NothingPlaying) artAskedFor = null
        JukeWidget.push(context, state)
    }

    private fun schedule() {
        handler.removeCallbacks(tick)
        if (screenOn && player()?.isPlaying == true) handler.postDelayed(tick, TICK_MS)
    }

    private fun loadArt(p: Player) {
        val id = p.currentMediaItem?.mediaId ?: return
        // A cover that arrives later (the metadata gains its artwork) is asked for again.
        val key = "$id ${p.mediaMetadata.artworkUri}"
        if (key == artAskedFor) return
        artAskedFor = key
        val future = bitmapLoader()?.loadBitmapFromMetadata(p.mediaMetadata)
        if (future == null) {
            JukeWidget.setArt(context, id, null)
            return
        }
        Futures.addCallback(
            future,
            object : FutureCallback<Bitmap> {
                // Still this song (a quick skip may have moved on): never another song's cover.
                override fun onSuccess(bitmap: Bitmap) {
                    if (player()?.currentMediaItem?.mediaId == id) JukeWidget.setArt(context, id, bitmap)
                }

                override fun onFailure(t: Throwable) {
                    if (player()?.currentMediaItem?.mediaId == id) JukeWidget.setArt(context, id, null)
                }
            },
            handler::post,
        )
    }

    private companion object {
        const val TAG = "CyberJukeWidget"

        /** The bar moves about this often, as Metrolist's does: never every second. */
        const val TICK_MS = 10_000L
    }
}
