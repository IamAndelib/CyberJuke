package io.github.iamandelib.cyberjuke.bridge

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KeyUpgradeTest {
    private val p = 28

    @Test
    fun aKeyFromBeforeTheRuleIsReplaced() {
        assertTrue(KeyUpgrade.needed(p, flags = null, deviceSecure = false))
        assertTrue(KeyUpgrade.needed(p, flags = null, deviceSecure = true))
    }

    @Test
    fun aPlainKeyIsReplacedOnceTheDeviceHasAScreenLock() {
        // Made with no screen lock (the unlocked-device rule needs one): once a lock is set, the
        // token gets the protection it would have had from the start.
        assertTrue(KeyUpgrade.needed(p, flags = KeyUpgrade.PLAIN, deviceSecure = true))
        assertFalse(KeyUpgrade.needed(p, flags = KeyUpgrade.PLAIN, deviceSecure = false))
    }

    @Test
    fun anUnlockedDeviceKeyOrOneTheDeviceRefusedStays() {
        assertFalse(KeyUpgrade.needed(p, flags = KeyUpgrade.UNLOCKED, deviceSecure = true))
        // A screen lock, yet the device refused the rule: trying again on every save would only
        // re-encrypt everything each time.
        assertFalse(KeyUpgrade.needed(p, flags = KeyUpgrade.REFUSED, deviceSecure = true))
    }

    @Test
    fun neverWhileTheDeviceIsLocked() {
        // The new key can't encrypt until the device is unlocked: moving the values then would
        // lose them (a sign-out). The next save, unlocked, does it.
        assertFalse(KeyUpgrade.needed(p, flags = null, deviceSecure = true, locked = true))
        assertFalse(KeyUpgrade.needed(p, flags = KeyUpgrade.PLAIN, deviceSecure = true, locked = true))
        assertTrue(KeyUpgrade.needed(p, flags = KeyUpgrade.PLAIN, deviceSecure = true, locked = false))
    }

    @Test
    fun beforeAndroid9ThereIsNoRule() {
        assertFalse(KeyUpgrade.needed(27, flags = null, deviceSecure = true))
        assertFalse(KeyUpgrade.needed(27, flags = KeyUpgrade.PLAIN, deviceSecure = true))
    }

    @Test
    fun aNewKeyIsMarkedForWhatItCouldBe() {
        assertTrue(KeyUpgrade.flagsForFallback(deviceSecure = false) == KeyUpgrade.PLAIN)
        assertTrue(KeyUpgrade.flagsForFallback(deviceSecure = true) == KeyUpgrade.REFUSED)
    }
}
