package io.github.iamandelib.cyberjuke.playback

/**
 * Whether a wanted resume whose time has come plays now (PlaybackService.resumeAfterBlock), as a pure
 * rule (ResumeCheckTest). As with audio focus: a call only holds the music back, another app's music ends it.
 */
internal object ResumeCheck {
    enum class Verdict { PLAY, WAIT, GIVE_UP }

    /** Other audio for this long is another app's; shorter, a notification's sound or our own last song closing its output. */
    const val OTHER_AUDIO_MS = 10_000L

    /**
     * [onCall]: the phone rings or is in a call (an internet one too). [otherAudioMs]: how long something else has been
     * heard, null when nothing is. [outputGone]: the headphones or Bluetooth it played on left. [mayStart]: Android lets
     * the app start playing from where it is.
     */
    fun verdict(onCall: Boolean, otherAudioMs: Long?, outputGone: Boolean, mayStart: Boolean): Verdict = when {
        outputGone || !mayStart -> Verdict.GIVE_UP
        onCall -> Verdict.WAIT
        otherAudioMs == null -> Verdict.PLAY
        otherAudioMs < OTHER_AUDIO_MS -> Verdict.WAIT
        else -> Verdict.GIVE_UP
    }
}
