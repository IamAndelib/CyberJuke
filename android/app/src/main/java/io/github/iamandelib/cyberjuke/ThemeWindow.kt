package io.github.iamandelib.cyberjuke

import android.content.Context

/**
 * The window before the page has drawn. The theme and its background are kept here
 * (SharedPreferences [PREFS]; the page sends them whenever the theme changes, JukePlayer.setTheme),
 * so the window and the WebView open in the background, not in black on a light theme, and the
 * splash and the widget know the theme ([AppThemes]). And the launch splash stays until the page's
 * first screen, for at most [SPLASH_MAX_MS].
 */
object ThemeWindow {
    private const val PREFS = "cyberjuke_ui"
    private const val KEY_BACKGROUND = "background"
    private const val KEY_THEME = "theme"

    /** The default theme's id. */
    const val DEFAULT_THEME = "dark"

    private val THEME_ID = Regex("[a-z0-9]{1,32}")

    /** Black: the default theme's background, and the splash's. */
    const val DEFAULT_BACKGROUND: Int = 0xFF000000.toInt()

    /** The longest the launch splash waits for the page's first screen. */
    const val SPLASH_MAX_MS = 1_500L

    /** An opaque colour from CSS `#rgb` or `#rrggbb` (a theme's `--color-bg`), else null. */
    @JvmStatic
    fun parse(css: String?): Int? {
        if (css == null || !css.startsWith('#')) return null
        val hex = css.substring(1)
        if (!hex.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }) return null
        val rgb = when (hex.length) {
            3 -> hex.map { "$it$it" }.joinToString("")
            6 -> hex
            else -> return null
        }
        return (0xFF000000L or rgb.toLong(16)).toInt()
    }

    /** A theme id as the page names it (`data-theme`: lowercase letters and digits), else null. */
    @JvmStatic
    fun themeId(s: String?): String? = s?.takeIf { THEME_ID.matches(it) }

    /** Whether [new] is another theme than the one kept, [old] (null: none yet). */
    @JvmStatic
    fun changed(old: String?, new: String): Boolean = old != new

    /**
     * Whether the window paints the navigation bar in the theme's background itself: on Android
     * 8 and 9 (API 26 to 28) edge to edge leaves it a light scrim (androidx EdgeToEdge: no system
     * dark mode to say otherwise), under the light buttons a dark theme asks for. Before 26 that
     * scrim is dark, and dark buttons can't be had; from 29 the bar is transparent over the page.
     */
    @JvmStatic
    fun paintsNavigationBar(sdk: Int): Boolean = sdk in 26..28

    /** Keep the splash up: the page hasn't shown its first screen, and it hasn't waited too long. */
    @JvmStatic
    fun keepSplash(waitedMs: Long, firstScreenShown: Boolean): Boolean = !firstScreenShown && waitedMs < SPLASH_MAX_MS

    /** The theme's background as the page last sent it; black before it ever has. */
    @JvmStatic
    fun saved(context: Context): Int = prefs(context).getInt(KEY_BACKGROUND, DEFAULT_BACKGROUND)

    /** The theme's id as the page last sent it; Dark before it ever has. */
    @JvmStatic
    fun savedTheme(context: Context): String = prefs(context).getString(KEY_THEME, null) ?: DEFAULT_THEME

    /** Keeps the theme [id] and its background [color]; true when the theme is another than before. */
    fun save(context: Context, id: String, color: Int): Boolean {
        val prefs = prefs(context)
        val changed = changed(prefs.getString(KEY_THEME, null), id)
        prefs.edit().putInt(KEY_BACKGROUND, color).putString(KEY_THEME, id).apply()
        return changed
    }

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
