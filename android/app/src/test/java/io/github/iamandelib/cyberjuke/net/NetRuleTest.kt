package io.github.iamandelib.cyberjuke.net

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NetRuleTest {
    @Test
    fun connectedNoInternetStillCountsAsOnline() {
        // Wi-Fi that Android couldn't validate ("Connected, no internet": a VPN, Private DNS, a firewall)
        // still has INTERNET, and YouTube may well answer: the app tries it.
        assertTrue(NetRule.online(internet = true, captivePortal = false, blocked = false))
    }

    @Test
    fun aWifiLoginPageIsOffline() {
        assertFalse(NetRule.online(internet = true, captivePortal = true, blocked = false))
    }

    @Test
    fun blockedOrNoInternetIsOffline() {
        assertFalse(NetRule.online(internet = true, captivePortal = false, blocked = true))
        assertFalse(NetRule.online(internet = false, captivePortal = false, blocked = false))
    }

    @Test
    fun noNetworkIsOffline() {
        assertFalse(NetRule.online(caps = null, blocked = false))
    }

    @Test
    fun onAndroid7TheNewNetworksStateComesWithOnAvailable() {
        // API 24–25 may send no onCapabilitiesChanged after onAvailable (8.0 and later always do):
        // there the app reads the new network itself, or it stays "offline" after Wi-Fi comes back.
        assertFalse(NetRule.capsFollowAvailable(24))
        assertFalse(NetRule.capsFollowAvailable(25))
        assertTrue(NetRule.capsFollowAvailable(26))
        assertTrue(NetRule.capsFollowAvailable(35))
    }
}
