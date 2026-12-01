package io.github.iamandelib.cyberjuke.bridge

import android.os.Build
import android.view.HapticFeedbackConstants
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * A light touch cue for the page's gestures, as Android's own views give one: the WebView's
 * performHapticFeedback with the default flags, so it follows the phone's Touch feedback setting
 * and needs no permission. Contract (TS side, src/ui/haptics.ts):
 *
 *   perform({ kind: 'hold' | 'pickUp' | 'drop' | 'tick' }): Promise<void>
 *
 * It resolves at once; an unknown kind, or one with no cue on this Android ([HapticKinds]), does nothing.
 */
@CapacitorPlugin(name = "JukeHaptics")
class HapticsPlugin : Plugin() {
    @PluginMethod
    fun perform(call: PluginCall) {
        val constant = HapticKinds.constantFor(call.getString("kind"), Build.VERSION.SDK_INT)
        call.resolve()
        if (constant != null) bridge.executeOnMainThread { bridge.webView?.performHapticFeedback(constant) }
    }
}

/** A gesture's kind to Android's feedback constant (HapticKindsTest); null: none. */
internal object HapticKinds {
    fun constantFor(kind: String?, sdkInt: Int): Int? = when (kind) {
        // A row held until its menu opens.
        "hold" -> HapticFeedbackConstants.LONG_PRESS
        // Up next's row picked up, and dropped: GESTURE_START/END are API 30.
        "pickUp" -> if (sdkInt >= Build.VERSION_CODES.R) HapticFeedbackConstants.GESTURE_START else HapticFeedbackConstants.LONG_PRESS
        "drop" -> if (sdkInt >= Build.VERSION_CODES.R) HapticFeedbackConstants.GESTURE_END else null
        // The A–Z scroller's letter changing.
        "tick" -> HapticFeedbackConstants.CLOCK_TICK
        else -> null
    }
}
