package io.github.iamandelib.cyberjuke.net

import android.net.ConnectivityManager
import android.net.NetworkCapabilities

/**
 * When the app counts as online, for the web side (NetworkPlugin) and the player alike: the
 * default network can reach the internet (INTERNET), it isn't a Wi-Fi login page (CAPTIVE_PORTAL)
 * and the app isn't blocked from it (Doze, Battery Saver, data saver; only NetworkPlugin tracks
 * that: the player's foreground service isn't blocked, and its LikedSaver hears it apart).
 * Android's VALIDATED doesn't count: its check fails on VPNs, Private DNS, firewalls and in some
 * countries while YouTube works. As Metrolist (GlobalPlaybackNetworkMonitor: network, INTERNET and
 * not blocked) and Chromium's navigator.onLine (INTERNET only) do; a request that fails says the rest.
 */
internal object NetRule {
    fun online(internet: Boolean, captivePortal: Boolean, blocked: Boolean): Boolean = internet && !captivePortal && !blocked

    fun online(caps: NetworkCapabilities?, blocked: Boolean): Boolean = caps != null && online(
        internet = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET),
        captivePortal = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_CAPTIVE_PORTAL),
        blocked = blocked,
    )

    /**
     * Android sends onCapabilitiesChanged right after onAvailable from 8.0 (API 26); Android 7 may
     * not, so there onAvailable reads the new network's state itself.
     */
    fun capsFollowAvailable(sdk: Int): Boolean = sdk >= 26

    /** The default network now; true when it can't be read (SecurityException): requests decide. */
    fun online(cm: ConnectivityManager, blocked: Boolean = false): Boolean =
        runCatching { online(cm.activeNetwork?.let { cm.getNetworkCapabilities(it) }, blocked) }.getOrDefault(true)
}
