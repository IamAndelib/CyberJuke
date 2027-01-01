package io.github.iamandelib.cyberjuke

import android.content.Context

/**
 * CyberJuke's themes outside the page, their soft colours among them ("<id>soft"): the resources made for each theme (the splash, the widget)
 * by media/brand/make_icon.py from src/styles/themes.css are picked by the theme's id
 * (values/theme_styles.xml: theme_ids, and arrays in that order). Dark, the first, is the default.
 */
object AppThemes {
    /** Where theme [id] is in [ids]; 0 (Dark) when it's missing or unknown. */
    @JvmStatic
    fun index(id: String?, ids: List<String>): Int = ids.indexOf(id).coerceAtLeast(0)

    /** Whether [id] is a theme's soft colours (Settings → Soft colours). */
    fun isSoft(id: String): Boolean = id.endsWith("soft")

    /** The launch splash style of theme [id] (AppTheme.Splash.<id>). */
    @JvmStatic
    fun splashStyle(context: Context, id: String): Int = pick(context, R.array.theme_splash_styles, id)

    /** The widget's [layouts] (an R.array.widget_layouts_*) in theme [id]: <layout>_<id>. */
    @JvmStatic
    fun widgetLayout(context: Context, layouts: Int, id: String): Int = pick(context, layouts, id)

    /** The resource at theme [id]'s place in [array], one of the generated arrays. */
    private fun pick(context: Context, array: Int, id: String): Int {
        val res = context.resources
        val i = index(id, res.getStringArray(R.array.theme_ids).asList())
        val a = res.obtainTypedArray(array)
        try {
            return a.getResourceId(i, 0)
        } finally {
            a.recycle()
        }
    }
}
