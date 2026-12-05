package io.github.iamandelib.cyberjuke.bridge

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import io.github.iamandelib.cyberjuke.net.NetRule

/**
 * Online or not, as the web side reads it (src/core/network.ts), by [NetRule]: Capacitor's Network
 * plugin, which we used before, counts only a network Android validated. Its lifecycle is kept:
 * the default-network callback runs while the app is in the foreground, and on coming back a
 * change it missed is reported. Contract:
 *
 *   getStatus(): Promise<{ connected: boolean }>
 *   addListener('networkStatusChange', (s: { connected: boolean }) => void)
 */
@CapacitorPlugin(name = "JukeNetwork")
class NetworkPlugin : Plugin() {
    private val cm by lazy { context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager }

    // API 29+ reports it after onAvailable, and on every change; a new network starts unblocked.
    @Volatile private var blocked = false
    private var monitoring = false
    private var beforePause: Boolean? = null

    private val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) = report()

        // Android calls it after every onAvailable too: only a change is news (each report reruns onReconnect work).
        override fun onBlockedStatusChanged(network: Network, blocked: Boolean) {
            if (this@NetworkPlugin.blocked == blocked) return
            this@NetworkPlugin.blocked = blocked
            report()
        }

        override fun onLost(network: Network) {
            blocked = false
            notifyListeners(EVENT, status(false))
        }
    }

    private fun connected(): Boolean = runCatching {
        NetRule.online(cm.activeNetwork?.let { cm.getNetworkCapabilities(it) }, blocked)
    }.getOrDefault(true) // SecurityException without ACCESS_NETWORK_STATE: let requests decide

    private fun status(connected: Boolean) = JSObject().put("connected", connected)

    private fun report() = notifyListeners(EVENT, status(connected()))

    @PluginMethod
    fun getStatus(call: PluginCall) = call.resolve(status(connected()))

    override fun handleOnResume() {
        if (!monitoring) monitoring = runCatching { cm.registerDefaultNetworkCallback(callback) }.isSuccess
        // No callback comes for a network that went while paused (or with none at all).
        val now = connected()
        if (beforePause != null && beforePause != now) report()
        beforePause = null
    }

    override fun handleOnPause() {
        beforePause = connected()
        if (monitoring) runCatching { cm.unregisterNetworkCallback(callback) }
        monitoring = false
        blocked = false // registering again reports it afresh
    }

    private companion object {
        const val EVENT = "networkStatusChange"
    }
}
