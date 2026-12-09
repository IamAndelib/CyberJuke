package io.github.iamandelib.cyberjuke.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.util.SizeF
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
 * service gone it shows the saved session's song, paused, and every tap opens the app. Its layout
 * follows its size ([WidgetLayout]).
 */
class JukeWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val state = current(context)
        for (id in ids) manager.updateAppWidget(id, render(context, state, manager.getAppWidgetOptions(id)))
    }

    /** Resized (or rotated, on 11 and lower): the layout for the new size. */
    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
        manager.updateAppWidget(id, render(context, current(context), options))
    }

    /** What the service last pushed; with none (it never ran in this process), the saved session's song. */
    private fun current(context: Context): WidgetState =
        shown ?: WidgetState.saved(LastSessionStore(context).peek()).also { shown = it }

    companion object {
        /** What the widgets show; null until the service pushed or onUpdate read the saved session. */
        @Volatile
        internal var shown: WidgetState? = null

        /** Shows [state] on every widget, unless they show it already or there are none. */
        internal fun push(context: Context, state: WidgetState) {
            if (state == shown) return
            shown = state
            val manager = AppWidgetManager.getInstance(context)
            for (id in manager.getAppWidgetIds(ComponentName(context, JukeWidget::class.java))) {
                manager.updateAppWidget(id, render(context, state, manager.getAppWidgetOptions(id)))
            }
        }

        /**
         * Android 12+: one layout per size the launcher may show it at (portrait, landscape), and
         * Android picks ("exact layouts"). 11 and lower, or no sizes yet: the portrait size.
         */
        internal fun render(context: Context, state: WidgetState, options: Bundle?): RemoteViews {
            @Suppress("DEPRECATION") // the typed getter is API 33; androidx avoids it on 13 too
            val sizes = options?.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !sizes.isNullOrEmpty()) {
                return RemoteViews(sizes.associateWith { views(context, state, WidgetLayout.of(it.width, it.height)) })
            }
            val width = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH) ?: 0
            val height = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT) ?: 0
            // No size reported yet: the default 4×2 card.
            val layout = if (width > 0 && height > 0) WidgetLayout.of(width.toFloat(), height.toFloat()) else WidgetLayout.CARD
            return views(context, state, layout)
        }

        private fun views(context: Context, state: WidgetState, layout: WidgetLayout): RemoteViews = when (state) {
            WidgetState.NothingPlaying -> nothingPlaying(context, layout)
            is WidgetState.Song -> song(context, state, layout)
        }

        /**
         * "NOTHING PLAYING" and [ ▶ OPEN CYBERJUKE ] (only the latter in one row): a tap anywhere
         * on it opens the app.
         */
        private fun nothingPlaying(context: Context, layout: WidgetLayout): RemoteViews {
            val open = openApp(context)
            val oneRow = layout == WidgetLayout.SMALL || layout == WidgetLayout.STRIP
            return RemoteViews(context.packageName, if (oneRow) R.layout.widget_juke_row_empty else R.layout.widget_juke).apply {
                setOnClickPendingIntent(android.R.id.background, open)
                setOnClickPendingIntent(R.id.widget_open, open)
            }
        }

        /** Every layout shares the views' ids; one without a view (2×1 has no title) ignores it. */
        private fun song(context: Context, s: WidgetState.Song, layout: WidgetLayout): RemoteViews {
            val open = openApp(context)
            val res = when (layout) {
                WidgetLayout.SMALL -> R.layout.widget_juke_small
                WidgetLayout.STRIP -> R.layout.widget_juke_strip
                WidgetLayout.CARD -> R.layout.widget_juke_song
                WidgetLayout.SQUARE -> R.layout.widget_juke_square
            }
            return RemoteViews(context.packageName, res).apply {
                setTextViewText(R.id.widget_title, s.title)
                setTextViewText(R.id.widget_artist, s.artist)
                setTextViewText(R.id.widget_play, context.getString(if (s.playing) R.string.widget_glyph_pause else R.string.widget_glyph_play))
                setContentDescription(R.id.widget_play, context.getString(if (s.playing) R.string.widget_pause else R.string.widget_play))
                setOnClickPendingIntent(android.R.id.background, open)
                setOnClickPendingIntent(R.id.widget_title, open)
                setOnClickPendingIntent(R.id.widget_art, open)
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
