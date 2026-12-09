package io.github.iamandelib.cyberjuke

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.util.Log

/**
 * Settings → Theme → Match app icon to theme. Each theme has a launcher alias with its icon
 * (AndroidManifest.xml: .MainActivity is Dark's, the default; .MainActivity_<id> the others'), one
 * enabled at a time. The page sends the theme whose icon is wanted (JukePlayer.setAppIcon; Dark
 * when the setting is off), kept in [PREFS]. The switch waits until the app is out of sight with
 * nothing playing ([maybeApply]: AppActivity.onStop, and PlaybackService.onDestroy for music that
 * was still playing then), because a launcher may close the app when its icon changes.
 */
object IconSwitch {
    private const val TAG = "CyberJukeIcon"
    private const val PREFS = "cyberjuke_ui"
    private const val KEY = "icon"

    /**
     * The app's screen is in front, or the person left it for something it opened (a folder
     * picker, a link, a share sheet: they come back to it). Main thread (AppActivity).
     */
    @Volatile
    @JvmField
    var visible = false

    /** Music plays or is about to (not paused, stopped or ended). Main thread (PlaybackService). */
    @Volatile
    @JvmField
    var playing = false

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

    /**
     * The app's screen stopped, but the person hasn't left it: they're in something it opened, or
     * the screen went off with it in front (Android stops the activity then too).
     */
    fun stillInApp(openedOther: Boolean, screenOn: Boolean): Boolean = openedOther || !screenOn

    /** Whether [alias] in component [state] is on: left at the manifest's default, only Dark's. */
    fun isOn(alias: String, state: Int): Boolean = when (state) {
        PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
        PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> alias == DARK
        else -> false
    }

    /** No alias on (a switch cut short): Dark's, so the app is on the home screen again. */
    fun repairTarget(enabled: List<String>): String? = if (enabled.isEmpty()) DARK else null

    /** Switches to the wanted icon if it isn't on and the app is out of the way ([mayApply]). */
    @JvmStatic
    fun maybeApply(context: Context) {
        if (!mayApply(visible, playing)) return
        runCatching {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val steps = steps(enabled(context), alias(prefs.getString(KEY, null), ids(context)))
            if (steps.isEmpty()) return
            for ((alias, on) in steps) set(context, alias, on)
            Log.i(TAG, "Icon switched")
        }.onFailure { Log.w(TAG, "Icon switch failed: ${it.javaClass.simpleName}: ${it.message}") }
    }

    /** At start: an alias on again if none is ([repairTarget]), so the app is on the home screen. */
    @JvmStatic
    fun repair(context: Context) {
        runCatching {
            val target = repairTarget(enabled(context)) ?: return
            set(context, target, true)
            Log.i(TAG, "Icon repaired")
        }.onFailure { Log.w(TAG, "Icon repair failed: ${it.javaClass.simpleName}: ${it.message}") }
    }

    private fun ids(context: Context) = context.resources.getStringArray(R.array.theme_ids).asList()

    /**
     * Where the manifest's `.MainActivity…` names resolve: build.gradle's namespace (themeArt.test.ts
     * checks they match). Spelt out: in a release or Preview build, R8 may move this object's code,
     * and its class then says another package ("kotlin").
     */
    private const val NAMESPACE = "io.github.iamandelib.cyberjuke"

    /** An alias's component: this app (its id, a Preview's too) and the alias's class name. */
    private fun component(context: Context, alias: String) = ComponentName(context, "$NAMESPACE.$alias")

    /** The aliases on now ([isOn]). */
    private fun enabled(context: Context): List<String> {
        val ids = ids(context)
        return ids.map { alias(it, ids) }.filter { isOn(it, context.packageManager.getComponentEnabledSetting(component(context, it))) }
    }

    private fun set(context: Context, alias: String, on: Boolean) {
        val state = if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
        context.packageManager.setComponentEnabledSetting(component(context, alias), state, PackageManager.DONT_KILL_APP)
    }

    /** Keeps theme [theme] as the one whose icon is wanted. */
    fun want(context: Context, theme: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, theme).apply()
    }
}
