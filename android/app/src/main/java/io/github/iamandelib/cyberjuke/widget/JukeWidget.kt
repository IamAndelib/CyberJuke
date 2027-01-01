package io.github.iamandelib.cyberjuke.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.SpannableString
import android.text.Spanned
import android.text.style.TypefaceSpan
import android.util.Log
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.FrameLayout
import android.widget.RemoteViews
import androidx.annotation.OptIn
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.PlaybackPendingIntentBuilder
import io.github.iamandelib.cyberjuke.AppActivity
import io.github.iamandelib.cyberjuke.AppThemes
import io.github.iamandelib.cyberjuke.R
import io.github.iamandelib.cyberjuke.ThemeWindow
import io.github.iamandelib.cyberjuke.playback.LastSessionStore
import io.github.iamandelib.cyberjuke.playback.LaunchOptions
import io.github.iamandelib.cyberjuke.playback.PlaybackService
import io.github.iamandelib.cyberjuke.playback.debugOnly
import io.github.iamandelib.cyberjuke.playback.isDebuggable
import java.io.File
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min

/**
 * The home-screen widget: plain RemoteViews, as Auxio and Metrolist draw theirs (no Glance). The
 * playback service pushes what it shows ([WidgetUpdater]); it never polls (updatePeriodMillis 0).
 * With the service gone it shows the saved session's song, paused, with its saved cover: ▶ plays it
 * (the service starts and restores it), every other tap opens the app. Its layout follows its size ([WidgetLayout]).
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

    /** The cover of song [id]: its [square], at most [ART_PX], as it is; [look] is what a widget shows. */
    private class Art(val id: String, val square: Bitmap) {
        private var drawn: Pair<Boolean, Bitmap>? = null

        /** In the app's pixel look, kept till [soft] changes; null when it can't be made. */
        @Synchronized
        fun look(soft: Boolean): Bitmap? = drawn?.takeIf { it.first == soft }?.second ?: orNone { styled(square, soft) }?.also { drawn = soft to it }
    }

    companion object {
        private const val TAG = "CyberJukeWidget"

        /**
         * The cover's side: sharp enough for the card's and the squares' big art once in the pixel
         * look, more than YouTube's square (270 px of its 480 × 360), and small to send: a widget's
         * update goes over a binder call (384² RGB_565 is under 0.3 MB).
         */
        private const val ART_PX = 384

        /**
         * The cover kept for after the service is gone (no_backup: never backed up), and whose it is:
         * its square, without the look, which follows the theme. 1.8 kept it in the plain look (before
         * that tinted, a PNG, and a JPEG): those go.
         */
        private const val ART_FILE = "widget-art-square.png"
        private val OLD_ART_FILES = listOf("widget-art-grey.png", "widget-art.png", "widget-art.jpg")
        private const val PREFS = "widget"
        private const val KEY_ART_ID = "art_id"

        /** What the widgets show; null until the service pushed or onUpdate read the saved session. */
        @Volatile
        internal var shown: WidgetState? = null

        /** The cover for [shown]'s song (by id: never another song's), once loaded. */
        @Volatile
        private var art: Art? = null

        /** Writes the kept cover, one at a time, newest last. */
        private val io by lazy { Executors.newSingleThreadExecutor { r -> Thread(r, "JukeWidget").apply { isDaemon = true } } }

        private val main = Handler(Looper.getMainLooper())

        /** Counts the covers asked for (main thread): only the newest one is shown. */
        private var artAsked = 0

        /** Whether the saved cover was looked at since the process started. */
        @Volatile
        private var savedArtRead = false

        /** The CI hook's extra (debuggable builds): `--es ci_widgets all`. */
        private const val CI_WIDGETS = "ci_widgets"

        /** Every widget layout, each in every theme (generated arrays, values/theme_styles.xml). */
        private val LAYOUTS = intArrayOf(
            R.array.widget_layouts_widget_juke,
            R.array.widget_layouts_widget_juke_row_empty,
            R.array.widget_layouts_widget_juke_strip,
            R.array.widget_layouts_widget_juke_song,
            R.array.widget_layouts_widget_juke_square,
        )

        /**
         * CI only (debuggable builds, [CI_WIDGETS]): inflates every widget layout in every theme as
         * a launcher does (RemoteViews.apply), so a colour its theme doesn't resolve fails on the
         * emulator rather than as "Can't load widget" on a phone. Logs each failure, then
         * `CI widgets ok=N failed=M` (scripts/ci-widgets.sh). Main thread.
         */
        @JvmStatic
        fun maybeCheckLayouts(context: Context, intent: Intent?) {
            debugOnly(context.isDebuggable()) { intent?.getStringExtra(CI_WIDGETS) } ?: return
            val res = context.resources
            var ok = 0
            var failed = 0
            for (array in LAYOUTS) {
                val layouts = res.obtainTypedArray(array)
                try {
                    for (i in 0 until layouts.length()) {
                        val id = layouts.getResourceId(i, 0)
                        try {
                            RemoteViews(context.packageName, id).apply(context.applicationContext, FrameLayout(context))
                            ok++
                        } catch (e: Exception) {
                            failed++
                            Log.w(TAG, "CI widget ${res.getResourceEntryName(array)}[$i] failed: ${e.javaClass.simpleName}: ${e.message}")
                        }
                    }
                } finally {
                    layouts.recycle()
                }
            }
            Log.i(TAG, "CI widgets ok=$ok failed=$failed")
        }

        /** Shows [state] on every widget, unless they show it already or there are none. */
        internal fun push(context: Context, state: WidgetState) {
            if (state == shown) return
            shown = state
            // Nothing left to show (the queue cleared, a members-only song gone on sign-out): its cover goes too.
            if (state == WidgetState.NothingPlaying) setArt(context, "", null)
            refresh(context)
        }

        /** What the service last pushed; with none (it never ran in this process), the saved session's song. */
        private fun current(context: Context): WidgetState =
            shown ?: WidgetState.saved(LastSessionStore(context).peek()).also { shown = it }

        /**
         * The theme changed: every widget is drawn again in it, the service running or not. With
         * none placed, the saved session isn't read.
         */
        fun themeChanged(context: Context) = drawAll(context) { current(context) }

        /** Draws [shown] on every widget again. */
        private fun refresh(context: Context) {
            val state = shown ?: return
            drawAll(context) { state }
        }

        private inline fun drawAll(context: Context, state: () -> WidgetState) {
            val manager = AppWidgetManager.getInstance(context)
            redraw(manager.getAppWidgetIds(ComponentName(context, JukeWidget::class.java)), state) { id, s ->
                manager.updateAppWidget(id, render(context, s, manager.getAppWidgetOptions(id)))
            }
        }

        /**
         * The cover of song [id] arrived ([bitmap] null: it has none). It's kept on disk and put in the
         * app's pixel look off the main thread, then shown, unless a newer cover came first.
         */
        internal fun setArt(context: Context, id: String, bitmap: Bitmap?) {
            val app = context.applicationContext
            val asked = ++artAsked
            io.execute {
                val new = bitmap?.let { orNone { Art(id, square(it)) } }?.takeIf { it.look(soft(app)) != null }
                try {
                    val file = File(app.noBackupFilesDir, ART_FILE)
                    for (old in OLD_ART_FILES) File(app.noBackupFilesDir, old).delete()
                    // The file and its song's id change together, even if the process dies halfway: the
                    // id is cleared first (on disk), the picture replaced whole (written aside, then
                    // renamed over), and the new id saved last.
                    val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    prefs.edit().remove(KEY_ART_ID).commit()
                    if (new == null) {
                        file.delete()
                    } else {
                        val part = File(app.noBackupFilesDir, "$ART_FILE.part")
                        part.outputStream().use { new.square.compress(Bitmap.CompressFormat.PNG, 100, it) }
                        if (!part.renameTo(file)) throw java.io.IOException("rename")
                        prefs.edit().putString(KEY_ART_ID, id).commit()
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Widget cover not kept: ${e.javaClass.simpleName}")
                }
                main.post {
                    if (asked != artAsked) return@post
                    art = new
                    refresh(app)
                }
            }
        }

        /** The cover the widget has for song [id]: in memory, or (once per process) the one kept on disk. */
        private fun artFor(context: Context, id: String): Bitmap? {
            val soft = soft(context)
            art?.takeIf { it.id == id }?.let { return it.look(soft) }
            if (savedArtRead) return null
            savedArtRead = true
            if (context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_ART_ID, null) != id) return null
            val kept = BitmapFactory.decodeFile(File(context.noBackupFilesDir, ART_FILE).path) ?: return null
            return Art(id, kept).also { art = it }.look(soft)
        }

        /** Whether the widgets are in a theme's soft colours. */
        private fun soft(context: Context): Boolean = AppThemes.isSoft(ThemeWindow.savedTheme(context))

        /** What [work] makes of a cover, or null: a broken or huge one, on a phone short of memory, is no cover, never a crash. */
        private fun <T> orNone(work: () -> T): T? = try {
            work()
        } catch (e: Exception) {
            Log.w(TAG, "Widget cover not styled: ${e.javaClass.simpleName}")
            null
        } catch (_: OutOfMemoryError) {
            Log.w(TAG, "Widget cover not styled: out of memory")
            null
        }

        /** The square the app shows of a cover ([ArtLook.square]), at most [ART_PX]. */
        private fun square(b: Bitmap): Bitmap {
            // A hardware bitmap's pixels can't be read: a software copy first.
            val readable = if (b.config == Bitmap.Config.HARDWARE) b.copy(Bitmap.Config.ARGB_8888, false) else b
            val sq = ArtLook.square(readable.width, readable.height)
            val side = min(ART_PX, sq.size)
            return Bitmap.createScaledBitmap(Bitmap.createBitmap(readable, sq.x, sq.y, sq.size, sq.size), side, side, true)
        }

        /**
         * [square] as the app shows it ([ArtLook]): in the pixel look, grey (white tint: the layout
         * tints it in the theme's colours, widgetArtTint), then RGB_565 (a cover has no transparency).
         */
        private fun styled(square: Bitmap, soft: Boolean): Bitmap {
            val side = square.width
            val pixels = IntArray(side * side)
            square.getPixels(pixels, 0, side, 0, 0, side, side)
            // The page's patterns are in CSS pixels; the art shows at about 160–250 dp.
            ArtLook.apply(pixels, side, 0xFFFFFF, max(1, side / 160), soft)
            return Bitmap.createBitmap(pixels, side, side, Bitmap.Config.ARGB_8888).copy(Bitmap.Config.RGB_565, false)
        }

        /**
         * Android 12+: one layout per size the launcher may show it at (portrait, landscape), and
         * Android picks ("exact layouts"). 11 and lower, or no sizes yet: the portrait size.
         */
        internal fun render(context: Context, state: WidgetState, options: Bundle?): RemoteViews {
            @Suppress("DEPRECATION") // the typed getter is API 33; androidx avoids it on 13 too
            val sizes = options?.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES)
            val theme = ThemeWindow.savedTheme(context)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !sizes.isNullOrEmpty()) {
                return RemoteViews(sizes.associateWith { views(context, state, it.width, it.height, theme) })
            }
            val width = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH) ?: 0
            val height = options?.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT) ?: 0
            // No size reported yet: the default 4×2 card's.
            return if (width > 0 && height > 0) views(context, state, width.toFloat(), height.toFloat(), theme) else views(context, state, 400f, 200f, theme)
        }

        private fun views(context: Context, state: WidgetState, widthDp: Float, heightDp: Float, theme: String): RemoteViews {
            val layout = WidgetLayout.of(widthDp, heightDp)
            return when (state) {
                WidgetState.NothingPlaying -> nothingPlaying(context, layout, theme)
                is WidgetState.Song -> song(context, state, layout, widthDp, heightDp, theme)
            }
        }

        /**
         * "NOTHING PLAYING" and [ ▶ OPEN CYBERJUKE ] (only the latter in one row): a tap anywhere
         * on it opens the app.
         */
        private fun nothingPlaying(context: Context, layout: WidgetLayout, theme: String): RemoteViews {
            val open = openApp(context)
            val oneRow = layout == WidgetLayout.STRIP
            val res = AppThemes.widgetLayout(context, if (oneRow) R.array.widget_layouts_widget_juke_row_empty else R.array.widget_layouts_widget_juke, theme)
            return RemoteViews(context.packageName, res).apply {
                setTextViewText(R.id.widget_status, mono(context.getString(R.string.widget_nothing_playing)))
                setTextViewText(R.id.widget_open, mono(context.getString(R.string.widget_open)))
                setOnClickPendingIntent(android.R.id.background, open)
                setOnClickPendingIntent(R.id.widget_open, open)
            }
        }

        /** Every layout shares the views' ids; one without a view (one row has no bar) ignores it. */
        private fun song(context: Context, s: WidgetState.Song, layout: WidgetLayout, widthDp: Float, heightDp: Float, theme: String): RemoteViews {
            // A tap that opens the app opens the song on Now Playing, as the notification's does.
            val open = openNowPlaying(context)
            val layouts = when (layout) {
                WidgetLayout.STRIP -> R.array.widget_layouts_widget_juke_strip
                WidgetLayout.CARD -> R.array.widget_layouts_widget_juke_song
                WidgetLayout.SQUARE -> R.array.widget_layouts_widget_juke_square
            }
            val res = AppThemes.widgetLayout(context, layouts, theme)
            return RemoteViews(context.packageName, res).apply {
                // The card's art about as tall as the text beside it (12+ can size views; before, it
                // stays 106 dp). One row shows it only when wide enough: narrower, the title has the room.
                if (layout == WidgetLayout.CARD && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val artDp = WidgetLayout.cardArtDp(widthDp, heightDp)
                    setViewLayoutWidth(R.id.widget_art, artDp, TypedValue.COMPLEX_UNIT_DIP)
                    setViewLayoutHeight(R.id.widget_art, artDp, TypedValue.COMPLEX_UNIT_DIP)
                }
                if (layout == WidgetLayout.STRIP && !WidgetLayout.stripShowsArt(widthDp)) setViewVisibility(R.id.widget_art, View.GONE)
                setTextViewText(R.id.widget_title, mono(s.title))
                setTextViewText(R.id.widget_artist, mono(s.artist))
                setProgressBar(R.id.widget_bar, WidgetBar.MAX, WidgetBar.permille(s.positionMs, s.durationMs), false)
                setTextViewText(R.id.widget_bar_open, mono(context.getString(R.string.widget_bar_open)))
                setTextViewText(R.id.widget_bar_close, mono(context.getString(R.string.widget_bar_close)))
                setTextViewText(R.id.widget_time, mono(WidgetBar.time(s.positionMs)))
                artFor(context, s.id)?.let { setImageViewBitmap(R.id.widget_art, it) }
                sleep(s.sleep, WidgetLayout.sleepShowsTime(layout, widthDp))
                setTextViewText(R.id.widget_prev, mono(context.getString(R.string.widget_glyph_previous)))
                setTextViewText(R.id.widget_next, mono(context.getString(R.string.widget_glyph_next)))
                setTextViewText(R.id.widget_play, mono(context.getString(if (s.playing) R.string.widget_glyph_pause else R.string.widget_glyph_play)))
                setContentDescription(R.id.widget_play, context.getString(if (s.playing) R.string.widget_pause else R.string.widget_play))
                setOnClickPendingIntent(android.R.id.background, open)
                setOnClickPendingIntent(R.id.widget_title, open)
                setOnClickPendingIntent(R.id.widget_art, open)
                // With the service gone, ▶ starts it (a widget tap may start a foreground service):
                // it restores the last session and plays it. ◀◀ and ▶▶ open the app instead.
                setOnClickPendingIntent(R.id.widget_prev, if (s.live) command(context, Player.COMMAND_SEEK_TO_PREVIOUS, false) else open)
                setOnClickPendingIntent(R.id.widget_play, command(context, Player.COMMAND_PLAY_PAUSE, !s.live || !s.playing))
                setOnClickPendingIntent(R.id.widget_next, if (s.live) command(context, Player.COMMAND_SEEK_TO_NEXT, false) else open)
            }
        }

        /**
         * The sleep timer's chip ([WidgetSleep]): hidden with none; else zZ, and the time unless
         * [withTime] is false (the smallest strip). A count that runs is the Chronometer's, ticked by
         * the launcher; one that stands still is text.
         */
        private fun RemoteViews.sleep(sleep: WidgetSleep?, withTime: Boolean) {
            setViewVisibility(R.id.widget_sleep, if (sleep == null) View.GONE else View.VISIBLE)
            val endsAt = sleep?.endsAt?.takeIf { withTime }
            val left = sleep?.leftMs?.takeIf { withTime && endsAt == null }
            setViewVisibility(R.id.widget_sleep_count, if (endsAt != null) View.VISIBLE else View.GONE)
            if (endsAt != null) {
                setChronometerCountDown(R.id.widget_sleep_count, true)
                setChronometer(R.id.widget_sleep_count, endsAt, null, true)
            }
            setViewVisibility(R.id.widget_sleep_left, if (left != null) View.VISIBLE else View.GONE)
            if (left != null) setTextViewText(R.id.widget_sleep_left, mono(WidgetSleep.text(left)))
        }

        /**
         * [text] in the phone's monospace, set on the text itself as well as by the layouts'
         * WidgetFont, for launchers that drop one or the other. Samsung's One UI draws every widget
         * text in Samsung's font anyway (it swaps the phone's fonts in the launcher).
         */
        private fun mono(text: CharSequence): CharSequence =
            SpannableString(text).apply { setSpan(TypefaceSpan("monospace"), 0, length, Spanned.SPAN_INCLUSIVE_INCLUSIVE) }

        /** A media-button tap for the running service (Media3's builder for widgets). */
        @OptIn(UnstableApi::class)
        private fun command(context: Context, command: Int, startsPlaying: Boolean): PendingIntent =
            PlaybackPendingIntentBuilder(context, command, PlaybackService::class.java)
                // Its doc: foreground only for a play/pause that starts playback.
                .setStartAsForegroundService(startsPlaying)
                .build()

        /** The notification's own tap (same intent, so the same PendingIntent). */
        private fun openNowPlaying(context: Context): PendingIntent = PendingIntent.getActivity(
            context,
            0,
            LaunchOptions.nowPlaying(context),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

        private fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
            context,
            0,
            Intent(context, AppActivity::class.java).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }
}
