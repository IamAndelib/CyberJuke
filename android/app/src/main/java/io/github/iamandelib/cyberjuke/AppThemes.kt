package io.github.iamandelib.cyberjuke

/**
 * CyberJuke's themes outside the page: the resources made for each theme (the splash, the widget)
 * by media/brand/make_icon.py from src/styles/themes.css are picked by the theme's id. Dark, the
 * first theme, is the default.
 */
object AppThemes {
    /** Where theme [id] is in [ids]; 0 (Dark) when it's missing or unknown. */
    @JvmStatic
    fun index(id: String?, ids: List<String>): Int = ids.indexOf(id).coerceAtLeast(0)
}
