package io.github.iamandelib.cyberjuke.widget

import io.github.iamandelib.cyberjuke.playback.LastSession

/** What the home-screen widget shows. Pure (WidgetStateTest). */
internal sealed interface WidgetState {
    /** No song at all (fresh install, or the last session was cleared). */
    object NothingPlaying : WidgetState

    /**
     * A song ([id]: whose cover the art is). [playing] shows ❚❚ (else ▶). [live]: the playback
     * service runs, so the buttons command it; otherwise ▶ starts it and plays the song, and every
     * other tap opens the app.
     * [positionMs] and [durationMs] draw the bar (0: unknown). [sleep]: the sleep timer, while one is set.
     */
    data class Song(
        val id: String,
        val title: String,
        val artist: String,
        val playing: Boolean,
        val live: Boolean,
        val positionMs: Long = 0,
        val durationMs: Long = 0,
        val sleep: WidgetSleep? = null,
    ) : WidgetState

    companion object {
        /**
         * From the running player ([id] null: no current item). [playing]: whether the notification
         * shows pause (Media3's `!shouldShowPlayButton`: not at the end of the list, not stopped).
         */
        fun of(
            id: String?,
            title: CharSequence?,
            artist: CharSequence?,
            playing: Boolean,
            positionMs: Long = 0,
            durationMs: Long = 0,
            sleep: WidgetSleep? = null,
        ): WidgetState =
            if (id == null) NothingPlaying
            else Song(
                id, title?.toString().orEmpty(), artist?.toString().orEmpty(), playing = playing, live = true,
                positionMs = positionMs.coerceAtLeast(0), durationMs = durationMs.coerceAtLeast(0), sleep = sleep,
            )

        /** From the saved session, the player being gone: its current song, paused, where it stopped. */
        fun saved(session: LastSession?): WidgetState {
            val e = session?.entries?.getOrNull(session.index) ?: return NothingPlaying
            return Song(
                e.id, e.title.orEmpty(), e.artist.orEmpty(), playing = false, live = false,
                positionMs = session.positionMs, durationMs = session.durationMs,
            )
        }
    }
}

/** What the service leaves behind as it goes: the same song, paused, and no longer live (its sleep timer goes with it). */
internal fun WidgetState.stopped(): WidgetState = when (this) {
    is WidgetState.Song -> copy(playing = false, live = false, sleep = null)
    WidgetState.NothingPlaying -> this
}

/**
 * Draws [state] on each widget in [ids]: read once, and not at all with none placed (a theme
 * change then reads no saved session).
 */
internal inline fun redraw(ids: IntArray, state: () -> WidgetState, draw: (Int, WidgetState) -> Unit) {
    if (ids.isEmpty()) return
    val s = state()
    for (id in ids) draw(id, s)
}
