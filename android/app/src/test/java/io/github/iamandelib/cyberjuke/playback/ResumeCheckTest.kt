package io.github.iamandelib.cyberjuke.playback

import io.github.iamandelib.cyberjuke.playback.ResumeCheck.Verdict
import org.junit.Assert.assertEquals
import org.junit.Test

class ResumeCheckTest {
    private fun verdict(onCall: Boolean = false, otherAudioMs: Long? = null, outputGone: Boolean = false, mayStart: Boolean = true) =
        ResumeCheck.verdict(onCall, otherAudioMs, outputGone, mayStart)

    @Test
    fun playsWhenNothingElseIsHeard() = assertEquals(Verdict.PLAY, verdict())

    @Test
    fun aCallHoldsTheMusicBackUntilItEnds() {
        assertEquals(Verdict.WAIT, verdict(onCall = true))
        // The call is heard too, however long it takes.
        assertEquals(Verdict.WAIT, verdict(onCall = true, otherAudioMs = 5 * 60_000L))
    }

    @Test
    fun aMomentOfOtherAudioIsWaitedOut() {
        // Our own last song closing its output, or a notification's sound.
        assertEquals(Verdict.WAIT, verdict(otherAudioMs = 0L))
        assertEquals(Verdict.WAIT, verdict(otherAudioMs = ResumeCheck.OTHER_AUDIO_MS - 1))
    }

    @Test
    fun anotherAppsMusicEndsTheWait() = assertEquals(Verdict.GIVE_UP, verdict(otherAudioMs = ResumeCheck.OTHER_AUDIO_MS))

    @Test
    fun neverOnTheSpeakerAfterTheHeadphonesLeftNorWhereAndroidWouldStopIt() {
        assertEquals(Verdict.GIVE_UP, verdict(outputGone = true))
        assertEquals(Verdict.GIVE_UP, verdict(onCall = true, outputGone = true))
        assertEquals(Verdict.GIVE_UP, verdict(mayStart = false))
    }
}
