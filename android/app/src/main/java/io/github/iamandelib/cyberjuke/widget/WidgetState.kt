package io.github.iamandelib.cyberjuke.widget

import io.github.iamandelib.cyberjuke.playback.LastSession

/** What the home-screen widget shows. Pure (WidgetStateTest). */
internal sealed interface WidgetState {
    /** No song at all (fresh install, or the last session was cleared). */
    object NothingPlaying : WidgetState

    /**
     * A song. [playing] shows ❚❚ (else ▶). [live]: the playback service runs, so the buttons
     * command it; otherwise every tap opens the app, ready to play it.
     */
    data class Song(val title: String, val artist: String, val playing: Boolean, val live: Boolean) : WidgetState

    companion object {
        /** From the running player; playing is playWhenReady, as the media notification shows it. */
        fun of(hasItem: Boolean, title: CharSequence?, artist: CharSequence?, playWhenReady: Boolean): WidgetState =
            if (!hasItem) NothingPlaying
            else Song(title?.toString().orEmpty(), artist?.toString().orEmpty(), playing = playWhenReady, live = true)

        /** From the saved session, the player being gone: its current song, paused. */
        fun saved(session: LastSession?): WidgetState {
            val e = session?.entries?.getOrNull(session.index) ?: return NothingPlaying
            return Song(e.title.orEmpty(), e.artist.orEmpty(), playing = false, live = false)
        }
    }
}

/** What the service leaves behind as it goes: the same song, paused, and no longer live. */
internal fun WidgetState.stopped(): WidgetState = when (this) {
    is WidgetState.Song -> copy(playing = false, live = false)
    WidgetState.NothingPlaying -> this
}
