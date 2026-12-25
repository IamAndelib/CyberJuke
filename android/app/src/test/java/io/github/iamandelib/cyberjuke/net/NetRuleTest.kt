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

}
