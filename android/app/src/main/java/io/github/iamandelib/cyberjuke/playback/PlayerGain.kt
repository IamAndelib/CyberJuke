package io.github.iamandelib.cyberjuke.playback

import java.util.IdentityHashMap

/**
 * The one owner of each player's volume: its track's loudness (Normalise volume) × its own fade
 * (crossfade, the hand-over) × the sleep timer's fade, each 0..1, multiplied per player as
 * Metrolist does. Nothing else sets a player's volume, so the three never undo each other. Main thread.
 */
internal class PlayerGain(private val apply: (player: Any, volume: Float) -> Unit) {
    private class Parts(var changeDb: Float? = null, var fade: Float = 1f)

    private val parts = IdentityHashMap<Any, Parts>()
    private var sleep = 1f

    /** The setting (off by default): on or off, every player follows at once. */
    var enabled = false
        set(v) {
            field = v
            parts.keys.forEach(::update)
        }

    fun setLoudness(player: Any, changeDb: Float?) {
        parts.getOrPut(player, ::Parts).changeDb = changeDb
        update(player)
    }

    fun setFade(player: Any, v: Float) {
        parts.getOrPut(player, ::Parts).fade = v.coerceIn(0f, 1f)
        update(player)
    }

    fun fade(player: Any): Float = parts[player]?.fade ?: 1f

    fun setSleep(v: Float) {
        sleep = v.coerceIn(0f, 1f)
        parts.keys.forEach(::update)
    }

    /** A released player. */
    fun forget(player: Any) {
        parts.remove(player)
    }

    private fun update(player: Any) {
        val p = parts[player] ?: return
        apply(player, (if (enabled) Loudness.factor(p.changeDb) else 1f) * p.fade * sleep)
    }
}
