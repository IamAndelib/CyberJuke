package io.github.iamandelib.cyberjuke.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import androidx.annotation.OptIn
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.PlaybackPendingIntentBuilder
import io.github.iamandelib.cyberjuke.MainActivity
import io.github.iamandelib.cyberjuke.R
import io.github.iamandelib.cyberjuke.playback.LastSessionStore
import io.github.iamandelib.cyberjuke.playback.PlaybackService

/**
 * The home-screen widget: plain RemoteViews, as Auxio and Metrolist draw theirs (no Glance). The
 * playback service pushes what it shows ([push]); it never polls (updatePeriodMillis 0). With the
 * service gone it shows the saved session's song, paused, and every tap opens the app.
 */
class JukeWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val state = shown ?: WidgetState.saved(LastSessionStore(context).peek()).also { shown = it }
        val views = render(context, state)
        for (id in ids) manager.updateAppWidget(id, views)
    }

    companion object {
        /** What the widgets show; null until the service pushed or onUpdate read the saved session. */
        @Volatile
        internal var shown: WidgetState? = null

        /** Shows [state] on every widget, unless they show it already or there are none. */
        internal fun push(context: Context, state: WidgetState) {
            if (state == shown) return
            shown = state
            val manager = AppWidgetManager.getInstance(context)
            val widgets = ComponentName(context, JukeWidget::class.java)
            if (manager.getAppWidgetIds(widgets).isEmpty()) return
            manager.updateAppWidget(widgets, render(context, state))
        }

        internal fun render(context: Context, state: WidgetState): RemoteViews = when (state) {
            WidgetState.NothingPlaying -> nothingPlaying(context)
            is WidgetState.Song -> song(context, state)
        }

        /** "NOTHING PLAYING" and [ ▶ OPEN CYBERJUKE ]: a tap anywhere on it opens the app. */
        fun nothingPlaying(context: Context): RemoteViews {
            val open = openApp(context)
            return RemoteViews(context.packageName, R.layout.widget_juke).apply {
                setOnClickPendingIntent(android.R.id.background, open)
                setOnClickPendingIntent(R.id.widget_open, open)
            }
        }

        private fun song(context: Context, s: WidgetState.Song): RemoteViews {
            val open = openApp(context)
            return RemoteViews(context.packageName, R.layout.widget_juke_song).apply {
                setTextViewText(R.id.widget_title, s.title)
                setTextViewText(R.id.widget_artist, s.artist)
                setTextViewText(R.id.widget_play, context.getString(if (s.playing) R.string.widget_glyph_pause else R.string.widget_glyph_play))
                setContentDescription(R.id.widget_play, context.getString(if (s.playing) R.string.widget_pause else R.string.widget_play))
                setOnClickPendingIntent(android.R.id.background, open)
                setOnClickPendingIntent(R.id.widget_title, open)
                // With the service gone a command would have to start it from the background:
                // the app opens instead, ready to play the song.
                setOnClickPendingIntent(R.id.widget_prev, if (s.live) command(context, Player.COMMAND_SEEK_TO_PREVIOUS, false) else open)
                setOnClickPendingIntent(R.id.widget_play, if (s.live) command(context, Player.COMMAND_PLAY_PAUSE, !s.playing) else open)
                setOnClickPendingIntent(R.id.widget_next, if (s.live) command(context, Player.COMMAND_SEEK_TO_NEXT, false) else open)
            }
        }

        /** A media-button tap for the running service (Media3's builder for widgets). */
        @OptIn(UnstableApi::class)
        private fun command(context: Context, command: Int, startsPlaying: Boolean): PendingIntent =
            PlaybackPendingIntentBuilder(context, command, PlaybackService::class.java)
                // Its doc: foreground only for a play/pause that starts playback.
                .setStartAsForegroundService(startsPlaying)
                .build()

        private fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }
}
