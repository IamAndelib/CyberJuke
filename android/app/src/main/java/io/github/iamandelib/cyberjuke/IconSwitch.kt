package io.github.iamandelib.cyberjuke

import android.content.Context

/**
 * Settings → Theme → Match app icon to theme. Each theme has a launcher alias with its icon
 * (AndroidManifest.xml: .MainActivity is Dark's, the default; .MainActivity_<id> the others'), one
 * enabled at a time. The page sends the theme whose icon is wanted (JukePlayer.setAppIcon; Dark
 * when the setting is off), kept in [PREFS].
 */
object IconSwitch {
    private const val PREFS = "cyberjuke_ui"
    private const val KEY = "icon"

    /** Dark's alias: the default, and the one an unknown theme gets. */
    const val DARK = "MainActivity"

    /** The launcher alias (its class name's last part) for theme [id] of [ids]. */
    fun alias(id: String?, ids: List<String>): String =
        if (id == null || id == ThemeWindow.DEFAULT_THEME || id !in ids) DARK else "${DARK}_$id"

    /** The icon may switch only out of sight with nothing playing: the switch closes the app. */
    fun mayApply(visible: Boolean, playing: Boolean): Boolean = !visible && !playing

    /**
     * What to enable (true) and disable (false), in order, so that [want] is the one alias on
     * when [enabled] are on now: the new one first (a launcher never sees none; Telegram's order).
     */
    fun steps(enabled: List<String>, want: String): List<Pair<String, Boolean>> {
        val off = enabled.filter { it != want }.map { it to false }
        return if (want in enabled) off else listOf(want to true) + off
    }

    /** No alias on (a switch cut short): Dark's, so the app is on the home screen again. */
    fun repairTarget(enabled: List<String>): String? = if (enabled.isEmpty()) DARK else null

    /** Keeps theme [theme] as the one whose icon is wanted. */
    fun want(context: Context, theme: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, theme).apply()
    }
}
