package io.github.iamandelib.cyberjuke.bridge

import android.view.HapticFeedbackConstants
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HapticKindsTest {
    private val all = listOf(24, 26, 28, 29, 30, 31, 33, 34, 36)

    @Test
    fun aHoldIsALongPressOnEveryAndroid() {
        for (sdk in all) assertEquals("API $sdk", HapticFeedbackConstants.LONG_PRESS, HapticKinds.constantFor("hold", sdk))
    }

    @Test
    fun aTickIsAClockTickOnEveryAndroid() {
        for (sdk in all) assertEquals("API $sdk", HapticFeedbackConstants.CLOCK_TICK, HapticKinds.constantFor("tick", sdk))
    }

    @Test
    fun aPickUpStartsAGestureFromAndroid11AndIsALongPressBefore() {
        for (sdk in listOf(30, 31, 33, 34, 36)) assertEquals("API $sdk", HapticFeedbackConstants.GESTURE_START, HapticKinds.constantFor("pickUp", sdk))
        for (sdk in listOf(24, 26, 28, 29)) assertEquals("API $sdk", HapticFeedbackConstants.LONG_PRESS, HapticKinds.constantFor("pickUp", sdk))
    }

    @Test
    fun aDropEndsAGestureFromAndroid11AndIsNothingBefore() {
        for (sdk in listOf(30, 31, 33, 34, 36)) assertEquals("API $sdk", HapticFeedbackConstants.GESTURE_END, HapticKinds.constantFor("drop", sdk))
        for (sdk in listOf(24, 26, 28, 29)) assertNull("API $sdk", HapticKinds.constantFor("drop", sdk))
    }

    @Test
    fun anUnknownKindIsNothing() {
        for (kind in listOf(null, "", "buzz", "Hold")) assertNull("$kind", HapticKinds.constantFor(kind, 36))
    }
}
