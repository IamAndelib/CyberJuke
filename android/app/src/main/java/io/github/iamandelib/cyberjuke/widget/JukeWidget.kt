package io.github.iamandelib.cyberjuke.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import io.github.iamandelib.cyberjuke.MainActivity
import io.github.iamandelib.cyberjuke.R

/**
 * The home-screen widget: plain RemoteViews, as Auxio and Metrolist draw theirs (no Glance). For
 * now it shows only "nothing playing" and opens the app; it never polls (updatePeriodMillis 0).
 */
class JukeWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val views = nothingPlaying(context)
        for (id in ids) manager.updateAppWidget(id, views)
    }

    companion object {
        /** "NOTHING PLAYING" and [ ▶ OPEN CYBERJUKE ]: a tap anywhere on it opens the app. */
        fun nothingPlaying(context: Context): RemoteViews {
            val open = PendingIntent.getActivity(
                context,
                0,
                Intent(context, MainActivity::class.java).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            return RemoteViews(context.packageName, R.layout.widget_juke).apply {
                setOnClickPendingIntent(android.R.id.background, open)
                setOnClickPendingIntent(R.id.widget_open, open)
            }
        }
    }
}
