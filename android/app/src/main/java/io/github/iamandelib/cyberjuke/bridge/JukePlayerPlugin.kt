package io.github.iamandelib.cyberjuke.bridge

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.graphics.Rect
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.activity.OnBackPressedCallback
import androidx.core.content.ContextCompat
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionResult
import androidx.media3.session.SessionToken
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.common.util.concurrent.ListenableFuture
import io.github.iamandelib.cyberjuke.AppActivity
import io.github.iamandelib.cyberjuke.IconSwitch
import io.github.iamandelib.cyberjuke.ThemeWindow
import io.github.iamandelib.cyberjuke.local.LocalLibrary
import io.github.iamandelib.cyberjuke.net.BlockReason
import io.github.iamandelib.cyberjuke.net.Families
import io.github.iamandelib.cyberjuke.net.Family
import io.github.iamandelib.cyberjuke.net.Ipv4Mode
import io.github.iamandelib.cyberjuke.net.LatestRelease
import io.github.iamandelib.cyberjuke.net.NetBlock
import io.github.iamandelib.cyberjuke.net.NetPrefs
import io.github.iamandelib.cyberjuke.playback.ArtStore
import io.github.iamandelib.cyberjuke.playback.AudioCache
import io.github.iamandelib.cyberjuke.playback.AudioQuality
import io.github.iamandelib.cyberjuke.playback.BackOffHold
import io.github.iamandelib.cyberjuke.playback.Background
import io.github.iamandelib.cyberjuke.playback.BridgeLimits
import io.github.iamandelib.cyberjuke.playback.ControllerKey
import io.github.iamandelib.cyberjuke.playback.CrossfadePlan
import io.github.iamandelib.cyberjuke.playback.JukeTracks
import io.github.iamandelib.cyberjuke.playback.JukeUris
import io.github.iamandelib.cyberjuke.playback.LaunchOptions
import io.github.iamandelib.cyberjuke.playback.NetPrefsStore
import io.github.iamandelib.cyberjuke.playback.PlaybackService
import io.github.iamandelib.cyberjuke.playback.PlayerBus
import io.github.iamandelib.cyberjuke.playback.PlayerPrefsStore
import io.github.iamandelib.cyberjuke.playback.QueueCommands
import io.github.iamandelib.cyberjuke.playback.QueueInfo
import io.github.iamandelib.cyberjuke.playback.SessionPolicy
import io.github.iamandelib.cyberjuke.playback.SleepInfo
import io.github.iamandelib.cyberjuke.playback.SleepTimer
import io.github.iamandelib.cyberjuke.playback.StreamResolver
import io.github.iamandelib.cyberjuke.playback.TooLargeException
import io.github.iamandelib.cyberjuke.playback.TrackExtras
import io.github.iamandelib.cyberjuke.playback.heardLog
import io.github.iamandelib.cyberjuke.playback.playsNow
import io.github.iamandelib.cyberjuke.playback.previousTarget
import io.github.iamandelib.cyberjuke.widget.JukeWidget
import io.github.iamandelib.cyberjuke.yt.MusicText
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.roundToInt

/**
 * Capacitor bridge to PlaybackService. Contract (TS side):
 *   setQueue, addToQueue, removeItem, moveItem, play, pause, seekTo, skipToNext,
 *   skipToPrevious, skipToIndex, setShuffle, setRepeat, setQuality, setCrossfade, setGapless, getState,
 *   setCanGoBack (Android back then comes as the `backbutton` document event),
 *   getAppInfo, latestRelease, getLaunchOptions, getBlockState, setNetworkPrefs, retryNow, getNetStatus,
 *   setGestureExclusion, setTheme, firstScreenShown, addAutoplay, setAutoplay, restore,
 *   removeIds, clearQueued, setLikedIds, setSleepTimer, setNormalise, setAppIcon,
 *   setCacheLimit, setDownloadOnMobileData, clearCache, signedOut, signedIn, cachedIds; events 'state', 'trackError',
 *   'blocked', 'unblocked', 'extractorBroken', 'queueLow', 'tracks', 'openNowPlaying',
 *   'cacheChanged'.
 *
 * - The listening cache ([AudioCache]): setLikedIds({ ytIds, membersOnly?, covers? }) (newest like
 *   first; covers: a Jukebox MP3's cover by audio id), setCacheLimit({ mb }), setDownloadOnMobileData({ enabled }) (liked songs saved
 *   on any network, not only Wi-Fi), clearCache(), signedOut() (members-only audio goes, and stays
 *   out until signedIn()), cachedIds() -> { ytIds }: the liked songs saved whole, which play
 *   offline. cacheChanged { ytIds } sends that set again when it changes, at most every 2 s.
 *   clearCache() empties the listening cache only, never the saved store.
 *   Each `ytIds` holds audio ids ([SessionPolicy.isValidAudioId]): a video id, or `mp3:<file>`
 *   for a Jukebox MP3 (its latex.gg file name); anything else is dropped.
 *   The upkeep calls resolve once done, and reject when there is no cache;
 *   setDownloadOnMobileData needs none.
 * - trackError is { trackId, message, skipped, kind: 'network' | 'track', resumes }: 'network'
 *   when the connection failed (paused on the item; `resumes`: it plays on by itself once the
 *   network is back), 'track' when the track itself did.
 * - setQueue replaces the whole queue (S1), shuffled from the start track with `shuffle` (SH1),
 *   and starts autoplay over from the started track (a Global one gets its radio natively,
 *   refilled in the service).
 * - state also carries `upNextKinds` (one letter per upNextIds entry: l = a list song,
 *   q = queued by you (QB6), a = autoplay), `queueKinds` (one letter per list entry: the same and o = a queued
 *   song playing), `filling` (the radio's next page is on its way), `upNextIndex` (K1: each
 *   entry's index in the list, always sent), `context` ({ label, mode } or null), `seedId`, `bufferedAheadMs` (how much of the
 *   current track is loaded past the position; 0 for a restored session not loaded yet) and `nextLoaded` (the next one is loaded
 *   to its end).
 * - skipToIndex, removeItem and moveItem take an optional `expectId` (K2: the id the caller
 *   sees at `index` / `from`); if the item there has another id, or there is none (past the
 *   end), the call rejects with code STALE_INDEX and nothing changes. Checked in the service, on
 *   the player itself, whose count the MediaController's may lag.
 * - removeItem resolves { removal }, an Undo token; restore({ removal }) puts the song back
 *   (J2, [io.github.iamandelib.cyberjuke.playback.NativeQueue.restore]).
 * - clearQueued resolves { removal } too: the songs of Queued by you still to come go, and one
 *   restore puts them all back (QB9).
 * - removeIds({ ids, autoOnly? }) (K5): removes every item with one of these ids (with autoOnly,
 *   only the autoplay ones); if the current one goes, the next one that stays plays, or playback
 *   pauses when none is left.
 * - Size caps (K6): more than 2000 tracks or ids, or a string over 2000 characters, rejects
 *   with code TOO_LARGE.
 * - queueLow { left, seedId }: the queue wants more, with `left` songs still to go after the
 *   playing one (5 or fewer on an endless queue; a list wants suggestions from its start): the
 *   web side computes more and sends them with addAutoplay({ tracks, seedId }).
 * - tracks { tracks: NativeTrack[] }: the Global tracks in the queue (the web side can't look
 *   them up anywhere: radio items the service added itself, and after a WebView reload also the
 *   albums and playlists the user started), so it can show them; sent again after a resume or a
 *   new state listener.
 * - A track's optional `artists` ([{ name, channelId }], a Global song's credited artists) is
 *   kept with the last session and echoed in `tracks`, like `album`; radio items carry it too.
 *
 * - state: NativeState. Sent on every player event and once a second while playing and the
 *   app is in the foreground (no ticks in the background). `queueIds` is only included when
 *   the list changed since the last event; otherwise it is left out and
 *   `queueIdsUnchanged: true` is set. getState() always includes it.
 * - blocked { until: epoch ms, reason: 'BOT_CHECK' | 'RATE_LIMIT' | 'STREAM_FORBIDDEN' }: YouTube
 *   is backing us off (see [NetBlock]); sent when a back-off starts or is extended, and again
 *   when play()/setQueue is refused during one. unblocked {}: the back-off ran out or was lifted
 *   (new network, IPv4 setting changed, retryNow), or playback worked again.
 *   extractorBroken { message }: YouTube changed something (parse failure).
 * - state's `waitingForNetwork`: an outage paused playback, and it resumes by itself once the
 *   network is back (NetBlock.waitingForNetwork); sent again whenever it changes.
 * - While blocked, setQueue/play still update the queue but do not prepare (no extraction):
 *   playback stays paused with isBuffering false. Once the back-off ends, the service resumes
 *   playback it stopped (or a play() it refused), within NetBlock.RESUME_WINDOW_MS.
 *
 * Threading: plugin methods arrive on Capacitor's background thread. Everything that
 * touches the MediaController is posted to the main thread; calls made before the
 * controller is connected are queued and run once it is.
 */
@CapacitorPlugin(name = "JukePlayer")
class JukePlayerPlugin : Plugin() {

    private val main = Handler(Looper.getMainLooper())
    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var controller: MediaController? = null
    private val pending = ArrayList<Pair<PluginCall, (MediaController) -> Unit>>()

    /** The host activity is in the foreground (between handleOnResume and handleOnPause). */
    private var foreground = true

    /** The list changed since `queueIds` was last sent (or the web needs it again). */
    private var queueDirty = true
    private var lastQueueIds: List<String>? = null

    /** A `blocked` event was sent and no `unblocked` since. */
    private var announcedBlock = false

    /** handleOnDestroy ran: no new controller, calls reject (L8). Main thread after the first. */
    @Volatile
    private var destroyed = false

    /** Autoplay items already described to the web in a `tracks` event. */
    private val announcedTracks = HashSet<String>()

    private val queueLowListener = QueueInfo.QueueLowListener { left, seedId ->
        main.post {
            val data = JSObject()
            data.put("left", left)
            data.put("seedId", seedId ?: JSONObject.NULL)
            notifyListeners("queueLow", data)
        }
    }

    private val ticker = object : Runnable {
        override fun run() {
            val c = controller ?: return
            // The CI smoke test counts these, and fails on one nobody hears (debug builds; R8 strips Log.v from release).
            Log.v(TICK_TAG, if (hasListeners("state")) "tick" else "tick, nobody listens")
            emitState(c)
            if (c.isPlaying && foreground) main.postDelayed(this, TICK_MS)
        }
    }

    private fun restartTicker(c: MediaController) {
        main.removeCallbacks(ticker)
        if (c.isPlaying && foreground) main.postDelayed(ticker, TICK_MS)
    }

    private val playerListener = object : Player.Listener {
        override fun onEvents(player: Player, events: Player.Events) {
            val c = controller ?: return
            if (!StateEvents.changeState(events.size(), events::get)) return
            if (events.contains(Player.EVENT_TIMELINE_CHANGED)) {
                queueDirty = true
                announceTracks(c)
            }
            emitState(c)
            if (events.contains(Player.EVENT_IS_PLAYING_CHANGED)) restartTicker(c)
        }
    }

    private val blockListener = object : NetBlock.Listener {
        override fun onBlocked(until: Long, reason: BlockReason) {
            main.post { announceBlocked(until, reason) }
        }

        override fun onUnblocked() {
            main.post { announceUnblocked() }
        }

        // `waitingForNetwork` changed while paused: no player event would carry it.
        override fun onWaitingChanged(waiting: Boolean) {
            main.post { controller?.let { emitState(it) } }
        }
    }

    // `filling` or the sleep timer changed: no player event carries either (a radio page that added nothing changes no item).
    private val fillingListener = Runnable { main.post { controller?.let { emitState(it) } } }

    // The network's validation flipped: `waitingForNetwork` may have, and no player event carries it.
    private val onlineListener = AudioCache.OnlineListener {
        main.post { controller?.let { emitState(it) } }
    }

    private val unblockTimer = Runnable {
        if (!NetBlock.isBlocked()) announceUnblocked()
    }

    /** Called on loader and JukeMusic threads: notify from the main thread like the others. */
    private val brokenListener = PlayerBus.ExtractorBrokenListener { message ->
        main.post {
            val data = JSObject()
            data.put("message", message)
            notifyListeners("extractorBroken", data)
        }
    }

    /** The liked songs saved whole last sent in `cacheChanged`, and when (elapsedRealtime). */
    private var lastSaved: Pair<Set<String>, Boolean>? = null
    private var lastSavedAt = 0L
    private var savedEmitPending = false

    private val emitSaved = Runnable {
        savedEmitPending = false
        val ids = AudioCache.savedLiked
        val now = ids to AudioCache.lowSpace
        if (now == lastSaved) return@Runnable
        lastSaved = now
        lastSavedAt = SystemClock.elapsedRealtime()
        notifyListeners("cacheChanged", savedIds(ids))
    }

    private fun savedIds(ids: Set<String>): JSObject {
        val arr = JSArray()
        ids.forEach { arr.put(it) }
        val data = JSObject()
        data.put("ytIds", arr)
        data.put("lowSpace", AudioCache.lowSpace)
        return data
    }

    /** Any thread: the saved liked songs changed. Sent only when the set did, at most every [SAVED_EVENT_GAP_MS]. */
    private val cacheListener = AudioCache.Listener {
        main.post {
            if (savedEmitPending) return@post
            savedEmitPending = true
            val wait = (lastSavedAt + SAVED_EVENT_GAP_MS - SystemClock.elapsedRealtime()).coerceAtLeast(0L)
            main.postDelayed(emitSaved, wait)
        }
    }

    /** Already on the main thread (PlayerBus): notified at once, before the state it led to. */
    private val trackErrorListener = PlayerBus.TrackErrorListener { trackId, message, skipped, network, resumes ->
        val data = JSObject()
        data.put("trackId", trackId)
        data.put("message", message)
        data.put("skipped", skipped)
        data.put("kind", if (network) "network" else "track")
        data.put("resumes", resumes)
        notifyListeners("trackError", data)
    }

    /**
     * Android back, while [BackPolicy] gives it to the page (setCanGoBack): sent to it as the
     * `backbutton` document event, as Capacitor's App plugin does (its own handler is off:
     * App.disableBackButtonHandler, which would intercept back always).
     */
    private val pageBack = object : OnBackPressedCallback(BackPolicy.intercept(Build.VERSION.SDK_INT, canGoBack = false)) {
        override fun handleOnBackPressed() {
            bridge?.triggerDocumentJSEvent("backbutton")
        }
    }

    override fun load() {
        // The activity's (removed with it); main thread, while the bridge is created.
        activity.onBackPressedDispatcher.addCallback(activity, pageBack)
        NetPrefsStore.load(context)
        AudioCache.init(context, PlayerPrefsStore.cacheMb(context), PlayerPrefsStore.downloadOnMobileData(context))
        AudioCache.addListener(cacheListener)
        AudioCache.addOnlineListener(onlineListener)
        PlayerBus.add(trackErrorListener)
        PlayerBus.addBroken(brokenListener)
        NetBlock.add(blockListener)
        QueueInfo.addLow(queueLowListener)
        QueueInfo.addFilling(fillingListener)
        SleepInfo.add(fillingListener)
        main.post {
            // No page listens yet (it asks getBlockState): armed, so the block's end still is.
            val (until, reason) = NetBlock.active()
            if (reason != null) armBlock(until)
            connect()
        }
        openNowPlayingFor(activity?.intent, "page start")
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        openNowPlayingFor(intent, "new intent")
    }

    /**
     * The media notification was tapped: the page opens Now Playing (`openNowPlaying`, kept
     * until the page listens, for a cold start). Once: the intent is marked used, so the page
     * reloading (or the activity being recreated) doesn't open it again.
     */
    private fun openNowPlayingFor(intent: Intent?, how: String) {
        if (!LaunchOptions.opensNowPlaying(intent)) return
        intent?.action = Intent.ACTION_MAIN
        // The CI smoke test looks for this (debug builds; R8 strips Log.i from release).
        Log.i(TAG, "Opening Now Playing ($how)")
        notifyListeners("openNowPlaying", JSObject(), true)
    }

    override fun handleOnPause() {
        super.handleOnPause()
        main.post {
            foreground = false
            main.removeCallbacks(ticker)
        }
    }

    override fun handleOnResume() {
        super.handleOnResume()
        main.post {
            foreground = true
            val c = controller ?: return@post
            // Background events may have been throttled by the WebView: send everything once.
            queueDirty = true
            lastQueueIds = null
            announcedTracks.clear()
            announceTracks(c)
            emitState(c)
            restartTicker(c)
        }
    }

    /**
     * A new 'state' listener (e.g. the web reloaded) gets the full queue on the next event. A
     * new 'state' or 'tracks' listener gets the radio tracks again (K4): whichever registers
     * last, the `tracks` event reaches it.
     */
    @PluginMethod(returnType = PluginMethod.RETURN_NONE)
    override fun addListener(call: PluginCall) {
        super.addListener(call)
        val event = call.getString("eventName")
        if (event == "state" || event == "tracks") {
            main.post {
                if (event == "state") {
                    queueDirty = true
                    lastQueueIds = null
                }
                announcedTracks.clear()
                controller?.let { announceTracks(it) }
            }
        }
        // A reloaded page: the "running low" it missed, so autoplay goes on.
        if (event == "queueLow") QueueInfo.lastLow?.let { (left, seed) -> queueLowListener.onQueueLow(left, seed) }
    }

    override fun handleOnDestroy() {
        destroyed = true
        AudioCache.removeListener(cacheListener)
        AudioCache.removeOnlineListener(onlineListener)
        PlayerBus.remove(trackErrorListener)
        PlayerBus.hasPage = false
        PlayerBus.removeBroken(brokenListener)
        NetBlock.remove(blockListener)
        QueueInfo.removeLow(queueLowListener)
        QueueInfo.removeFilling(fillingListener)
        SleepInfo.remove(fillingListener)
        main.post {
            main.removeCallbacks(ticker)
            main.removeCallbacks(unblockTimer)
            main.removeCallbacks(emitSaved)
            controller?.removeListener(playerListener)
            controllerFuture?.let { MediaController.releaseFuture(it) }
            controllerFuture = null
            controller = null
            pending.forEach { (call, _) -> call.reject("Plugin destroyed") }
            pending.clear()
        }
    }

    // ---- connection (main thread only) ------------------------------------------------------

    private fun connect() {
        if (controllerFuture != null || destroyed) return
        val ctx: Context = context
        val token = SessionToken(ctx, ComponentName(ctx, PlaybackService::class.java))
        val futureRef = arrayOfNulls<ListenableFuture<MediaController>>(1)
        val future = MediaController.Builder(ctx, token)
            // Proves to PlaybackService that this is the plugin (the private queue commands).
            .setConnectionHints(ControllerKey.hints())
            .setListener(object : MediaController.Listener {
                override fun onDisconnected(controller: MediaController) {
                    // A late call for a controller already replaced must not drop the new one (L7).
                    if (controllerFuture !== futureRef[0]) return
                    Log.w(TAG, "MediaController disconnected")
                    onControllerLost()
                }
            })
            .buildAsync()
        futureRef[0] = future
        controllerFuture = future
        future.addListener({
            if (controllerFuture !== future) {
                // Replaced or destroyed meanwhile.
                MediaController.releaseFuture(future)
                return@addListener
            }
            val c = try {
                future.get()
            } catch (e: Exception) {
                Log.e(TAG, "MediaController connection failed", e)
                controllerFuture = null
                val failed = ArrayList(pending)
                pending.clear()
                failed.forEach { (call, _) -> call.reject("Player service unavailable: ${e.message}") }
                return@addListener
            }
            controller = c
            c.addListener(playerListener)
            val queued = ArrayList(pending)
            pending.clear()
            queued.forEach { (call, action) -> runAction(call, c, action) }
            maybePlayCiTone(c)
            queueDirty = true
            lastQueueIds = null
            // Tracks the page may not know (Global, a restored session) before the state that
            // names them: on a cold start the page listened before the controller was here.
            announceTracks(c)
            emitState(c)
            restartTicker(c)
        }, ContextCompat.getMainExecutor(ctx))
    }

    /** CI only, see [LaunchOptions.CI_TONE]. */
    private fun maybePlayCiTone(c: MediaController) {
        if (LaunchOptions.autoplay != LaunchOptions.CI_TONE || LaunchOptions.ciToneConsumed) return
        LaunchOptions.ciToneConsumed = true
        Log.i(TAG, "CI: queueing bundled test tone")
        c.setMediaItems(listOf(JukeTracks.ciTone()))
        c.prepare()
        c.play()
    }

    private fun onControllerLost() {
        main.removeCallbacks(ticker)
        controller?.removeListener(playerListener)
        controllerFuture?.let { MediaController.releaseFuture(it) }
        controllerFuture = null
        controller = null
    }

    private fun withController(call: PluginCall, action: (MediaController) -> Unit) {
        main.post {
            if (destroyed) {
                call.reject("Plugin destroyed")
                return@post
            }
            val c = controller
            if (c != null && c.isConnected) {
                runAction(call, c, action)
            } else {
                if (c != null) onControllerLost()
                pending.add(call to action)
                connect()
            }
        }
    }

    private fun runAction(call: PluginCall, c: MediaController, action: (MediaController) -> Unit) {
        try {
            action(c)
        } catch (e: Exception) {
            Log.w(TAG, "${call.methodName} failed: ${e.javaClass.simpleName}")
            call.reject(e.message ?: e.toString(), e)
        }
    }

    // ---- plugin methods -----------------------------------------------------------------------

    /**
     * `setQueue({ tracks, startIndex, positionMs?, playWhenReady, shuffle, context?: { label, mode } })`:
     * a new list replacing the queue (S1), shuffled from the start track with `shuffle` (SH1); autoplay starts over.
     */
    @PluginMethod
    fun setQueue(call: PluginCall) {
        val tracks = call.getArray("tracks") ?: return call.reject("tracks is required")
        val count = countTracksOrReject(call, tracks) ?: return
        val startIndex = call.intArg("startIndex") ?: 0
        // Only with the playing song tapped in another list: SET_LIST then keeps that song playing.
        val positionMs = call.longArg("positionMs")
        val playWhenReady = call.getBoolean("playWhenReady", true) ?: true
        val shuffle = call.getBoolean("shuffle", false) ?: false
        val ctx = call.getObject("context")
        val label = stringArg(call, ctx?.getString("label"), "context.label") ?: return
        val key = stringArg(call, ctx?.getString("key"), "context.key") ?: return
        Log.i(TAG, "BRIDGE setQueue n=$count")
        withController(call) { c ->
            // An empty list goes through SET_LIST too: it clears the seed, radio and context (L4).
            val args = Bundle().apply {
                putString(QueueCommands.ARG_TRACKS, tracks.toString())
                putInt(QueueCommands.ARG_START, startIndex.coerceIn(0, (count - 1).coerceAtLeast(0)))
                if (positionMs != null) putLong(QueueCommands.ARG_POSITION, positionMs.coerceAtLeast(0L))
                putString(QueueCommands.ARG_LABEL, label)
                putString(QueueCommands.ARG_MODE, ctx?.getString("mode") ?: "list")
                if (key.isNotEmpty()) putString(QueueCommands.ARG_KEY, key)
                putBoolean(QueueCommands.ARG_SHUFFLE, shuffle)
            }
            sendCommand(call, c, QueueCommands.SET_LIST, args) { mc, result ->
                if (count == 0) {
                    // Nothing to load.
                } else if (result.extras.getBoolean(QueueCommands.RESULT_KEPT, false)) {
                    // The playing song stayed loaded: it plays on, during a back-off too (nothing to extract); paused, it resumes unless held.
                    if (playWhenReady && !mc.playWhenReady && !result.held) mc.play()
                } else if (refuseWhileBlocked(mc, play = playWhenReady, held = result.held)) {
                    // Queue updated, but no extraction until the back-off ends.
                } else {
                    mc.playWhenReady = playWhenReady
                    mc.prepare()
                }
                call.resolve()
            }
        }
    }

    /**
     * `addAutoplay({ tracks, seedId })`: Jukebox songs (after a `queueLow`) for the seed they were
     * computed for, suggestions on a list or the queue's own on an endless one; dropped if the seed
     * changed meanwhile or the queue no longer wants more (Stations.wantsMore).
     */
    @PluginMethod
    fun addAutoplay(call: PluginCall) {
        val tracks = call.getArray("tracks")
        val count = countTracksOrReject(call, tracks) ?: return
        stringArg(call, call.getString("seedId"), "seedId") ?: return
        if (count == 0) {
            call.resolve()
            return
        }
        val args = Bundle().apply {
            putString(QueueCommands.ARG_TRACKS, tracks.toString())
            putString(QueueCommands.ARG_SEED, call.getString("seedId"))
        }
        withController(call) { c -> sendCommand(call, c, QueueCommands.ADD_AUTOPLAY, args) }
    }

    /**
     * `setAutoplay({ enabled })`: the Autoplay setting (C3). Off drops a list's suggestions to come (A3), or a song's
     * radio's similar songs (D28), and nothing of a station or Home's Shuffle (Stations.dropOnAutoplayOff).
     */
    @PluginMethod
    fun setAutoplay(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: return call.reject("enabled is required")
        val args = Bundle().apply { putBoolean(QueueCommands.ARG_ENABLED, enabled) }
        withController(call) { c -> sendCommand(call, c, QueueCommands.SET_AUTOPLAY, args) }
    }

    /** `setSleepTimer({ minutes, endOfTrack })`: the sleep timer (P1), counted in PlaybackService ([SleepTimer]); minutes 0 = off. */
    @PluginMethod
    fun setSleepTimer(call: PluginCall) {
        val minutes = SleepTimer.valid(call.getInt("minutes")) ?: return call.reject("minutes must be 0, 5, 10, 15, 30, 45, 60, 90 or 120")
        val args = Bundle().apply {
            putInt(QueueCommands.ARG_MINUTES, minutes)
            putBoolean(QueueCommands.ARG_END_OF_TRACK, call.getBoolean("endOfTrack") ?: false)
        }
        withController(call) { c -> sendCommand(call, c, QueueCommands.SET_SLEEP, args) }
    }

    /** Sends a custom command to PlaybackService; [then] runs on success, with the result (default: resolve). */
    private fun sendCommand(
        call: PluginCall,
        c: MediaController,
        command: SessionCommand,
        args: Bundle,
        then: (MediaController, SessionResult) -> Unit = { _, _ -> call.resolve() },
    ) {
        val name = command.customAction.substringAfterLast('.')
        val future = c.sendCustomCommand(command, args)
        future.addListener({
            val result = try {
                future.get()
            } catch (e: Exception) {
                call.reject("$name failed: ${e.message}")
                return@addListener
            }
            if (result.resultCode == SessionResult.RESULT_SUCCESS) {
                runAction(call, c) { then(it, result) }
            } else {
                // STALE_INDEX or TOO_LARGE from the service, as the reject code.
                val code = result.extras.getString(QueueCommands.RESULT_CODE)
                if (code != null) {
                    call.reject("$name failed: $code", code)
                } else {
                    call.reject("$name failed: result ${result.resultCode}")
                }
            }
        }, ContextCompat.getMainExecutor(context))
    }

    /**
     * Add to queue (QB1, QB2): at the bottom of Queued by you, right after the current song. In PlaybackService, as
     * [QueueCommands.ADD_TO_QUEUE].
     */
    @PluginMethod
    fun addToQueue(call: PluginCall) {
        val tracks = call.getArray("tracks")
        // Validate here so bad input rejects with a clear message.
        val count = countTracksOrReject(call, tracks) ?: return
        if (count == 0) {
            call.resolve()
            return
        }
        val args = Bundle().apply { putString(QueueCommands.ARG_TRACKS, tracks.toString()) }
        withController(call) { c -> sendCommand(call, c, QueueCommands.ADD_TO_QUEUE, args) }
    }

    /** `removeItem({ index, expectId? })` -> `{ removal }`: done in the service, which checks `index` and `expectId` (K2). */
    @PluginMethod
    fun removeItem(call: PluginCall) {
        val index = call.intArg("index") ?: return call.reject("index is required")
        val expectId = stringArg(call, call.getString("expectId"), "expectId") ?: return
        val args = Bundle().apply {
            putInt(QueueCommands.ARG_INDEX, index)
            putExpect(expectId)
        }
        sendRemoval(call, QueueCommands.REMOVE, args)
    }

    /** `clearQueued()` -> `{ removal }`: the songs of Queued by you still to come go (QB9). */
    @PluginMethod
    fun clearQueued(call: PluginCall) = sendRemoval(call, QueueCommands.CLEAR_QUEUED, Bundle.EMPTY)

    /** A command that removes songs, resolved with its Undo token: `{ removal }`. */
    private fun sendRemoval(call: PluginCall, command: SessionCommand, args: Bundle) = withController(call) { c ->
        sendCommand(call, c, command, args) { _, result ->
            call.resolve(JSObject().apply { put("removal", result.extras.getLong(QueueCommands.ARG_REMOVAL, 0L)) })
        }
    }

    /** `moveItem({ from, to, expectId? })`: `expectId` is the id at `from` (K2). */
    @PluginMethod
    fun moveItem(call: PluginCall) {
        val from = call.intArg("from") ?: return call.reject("from is required")
        val to = call.intArg("to") ?: return call.reject("to is required")
        val expectId = stringArg(call, call.getString("expectId"), "expectId") ?: return
        val args = Bundle().apply {
            putInt(QueueCommands.ARG_FROM, from)
            putInt(QueueCommands.ARG_TO, to)
            putExpect(expectId)
        }
        withController(call) { c -> sendCommand(call, c, QueueCommands.MOVE, args) }
    }

    /**
     * `restore({ removal })`: Undo of a removeItem (J2) or clearQueued (QB9) by its token: back at its places, and the
     * same track playing if nothing moved on since. An unknown token does nothing.
     */
    @PluginMethod
    fun restore(call: PluginCall) {
        val removal = call.longArg("removal") ?: return call.reject("removal is required")
        val args = Bundle().apply { putLong(QueueCommands.ARG_REMOVAL, removal) }
        withController(call) { c -> sendCommand(call, c, QueueCommands.RESTORE, args) }
    }

    /**
     * `removeIds({ ids, autoOnly? })` (K5, sign-out): removes every item with one of [ids], with
     * `autoOnly` only the autoplay ones (NSFW off). If the current item goes, the next one that
     * stays plays; with none left, playback pauses.
     */
    @PluginMethod
    fun removeIds(call: PluginCall) {
        val ids = try {
            BridgeLimits.idsOf(call.getArray("ids") ?: return call.reject("ids is required"))
        } catch (e: TooLargeException) {
            return call.reject(e.message, QueueCommands.TOO_LARGE)
        } catch (e: Exception) {
            return call.reject("Invalid ids: ${e.message}")
        }
        if (ids.isEmpty()) return call.resolve()
        val args = Bundle().apply {
            putStringArrayList(QueueCommands.ARG_IDS, ArrayList(ids))
            putBoolean(QueueCommands.ARG_AUTO_ONLY, call.getBoolean("autoOnly", false) ?: false)
        }
        withController(call) { c ->
            sendCommand(call, c, QueueCommands.REMOVE_IDS, args) { mc, result ->
                if (mc.playbackState == Player.STATE_IDLE && mc.mediaItemCount > 0 && mc.playWhenReady && !result.held) {
                    mc.prepare()
                }
                call.resolve()
            }
        }
    }

    @PluginMethod
    fun play(call: PluginCall) {
        withController(call) { c ->
            // A loaded item resumes from its cached stream; only a prepare (IDLE/ENDED) would
            // extract, and that waits for the back-off to end.
            val needsLoad = c.playbackState == Player.STATE_IDLE || c.playbackState == Player.STATE_ENDED
            if (c.mediaItemCount > 0 && !(needsLoad && refuseWhileBlocked(c))) {
                when (c.playbackState) {
                    Player.STATE_IDLE -> c.prepare()
                    // Played to the end: on to what was added since, else the last track again.
                    Player.STATE_ENDED -> if (c.hasNextMediaItem()) c.seekToNextMediaItem() else c.seekTo(c.currentMediaItemIndex, 0L)
                    else -> Unit
                }
                c.play()
            }
            call.resolve()
        }
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        // The user paused: a back-off that ends later must not start playback again.
        NetBlock.cancelResume()
        withController(call) { c ->
            c.pause()
            call.resolve()
        }
    }

    @PluginMethod
    fun seekTo(call: PluginCall) {
        val positionMs = call.longArg("positionMs") ?: return call.reject("positionMs is required")
        withController(call) { c ->
            c.seekTo(positionMs.coerceAtLeast(0L))
            call.resolve()
        }
    }

    @PluginMethod
    fun skipToNext(call: PluginCall) {
        withController(call) { c ->
            // Media3's: repeat one is as off here, so the app's Next matches the notification's.
            if (c.hasNextMediaItem()) {
                c.seekToNextMediaItem()
                if (c.playbackState == Player.STATE_IDLE && !blocked(c)) c.prepare()
            }
            call.resolve()
        }
    }

    @PluginMethod
    fun skipToPrevious(call: PluginCall) {
        withController(call) { c ->
            if (c.mediaItemCount == 0) return@withController call.resolve()
            // The song before (offline, the nearest saved one, as the notification's), else a restart, as from past the
            // first few seconds, like most players. Sought here, not with seekToPrevious: offline the controller would first
            // show the item before. A restart by index: seeking within the item needs it seekable, which a restored session
            // not loaded yet isn't.
            val to = c.previousTarget(playable = { c.playsNow(it) })
            if (to >= 0) c.seekToDefaultPosition(to) else c.seekTo(c.currentMediaItemIndex, 0L)
            if (c.playbackState == Player.STATE_IDLE && !blocked(c)) c.prepare()
            call.resolve()
        }
    }

    /** `skipToIndex({ index, expectId? })`; the service checks `index` and `expectId` (K2). */
    @PluginMethod
    fun skipToIndex(call: PluginCall) {
        val index = call.intArg("index") ?: return call.reject("index is required")
        val expectId = stringArg(call, call.getString("expectId"), "expectId") ?: return
        // In the service (J1): a tapped row plays where it is, and what it jumps over is played; on a suggestion the radio continues from it.
        val args = Bundle().apply {
            putInt(QueueCommands.ARG_INDEX, index)
            putExpect(expectId)
        }
        withController(call) { c ->
            sendCommand(call, c, QueueCommands.SKIP_TO, args) { mc, result ->
                if (mc.playbackState == Player.STATE_IDLE && !result.held) mc.prepare()
                call.resolve()
            }
        }
    }

    @PluginMethod
    fun setShuffle(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: return call.reject("enabled is required")
        withController(call) { c ->
            c.shuffleModeEnabled = enabled
            call.resolve()
        }
    }

    @PluginMethod
    fun setRepeat(call: PluginCall) {
        val mode = when (call.getString("mode")) {
            "off" -> Player.REPEAT_MODE_OFF
            "all" -> Player.REPEAT_MODE_ALL
            "one" -> Player.REPEAT_MODE_ONE
            else -> return call.reject("mode must be 'off', 'all' or 'one'")
        }
        withController(call) { c ->
            c.repeatMode = mode
            call.resolve()
        }
    }

    /** `setQuality({ quality: 'auto' | 'high' | 'low' })`; an unknown value is 'auto'. */
    @PluginMethod
    fun setQuality(call: PluginCall) {
        StreamResolver.quality = AudioQuality.of(call.getString("quality"))
        PlayerPrefsStore.setQuality(context, StreamResolver.quality)
        // Takes effect from the next resolution (next track / next prepare).
        call.resolve()
    }

    /**
     * `setCrossfade({ ms: 0 | 3000 | 6000 | 10000 })`: Off, or the fade between tracks that end by
     * themselves (the service saves it). Anything else rejects.
     */
    @PluginMethod
    fun setCrossfade(call: PluginCall) {
        val ms = CrossfadePlan.valid(call.intArg("ms")) ?: return call.reject("ms must be 0, 3000, 6000 or 10000")
        val args = Bundle().apply { putInt(QueueCommands.ARG_MS, ms) }
        withController(call) { c -> sendCommand(call, c, QueueCommands.SET_CROSSFADE, args) }
    }

    /**
     * `setGapless({ enabled })`: Gapless playback (the service saves it). On, the next track is
     * readied while this one plays; off, it loads only once it is current (unless Crossfade is on).
     */
    @PluginMethod
    fun setGapless(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: return call.reject("enabled is required")
        val args = Bundle().apply { putBoolean(QueueCommands.ARG_ENABLED, enabled) }
        withController(call) { c -> sendCommand(call, c, QueueCommands.SET_GAPLESS, args) }
    }

    /** `setNormalise({ enabled })`: Normalise volume (the service saves it); every player follows at once. */
    @PluginMethod
    fun setNormalise(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: return call.reject("enabled is required")
        val args = Bundle().apply { putBoolean(QueueCommands.ARG_ENABLED, enabled) }
        withController(call) { c -> sendCommand(call, c, QueueCommands.SET_NORMALISE, args) }
    }

    // ---- the listening cache ----------------------------------------------------------------
    // Its upkeep runs on the one background thread (Background). A liked save in progress there
    // is stopped first, so the call never waits behind it; the call resolves once the work is
    // done, and rejects when there is no cache (it couldn't be opened).

    /** Runs [work] on the background thread, after stopping a liked save; resolves when it's done. */
    private fun upkeep(call: PluginCall, what: String, work: () -> Boolean) {
        AudioCache.cancelSave?.invoke()
        Background.run(what) {
            try {
                if (work()) call.resolve() else call.reject("No listening cache")
            } catch (e: Exception) {
                call.reject("$what failed: ${e.javaClass.simpleName}")
            }
        }
    }

    /**
     * `setLikedIds({ ytIds, membersOnly? })`: the liked songs' audio ids (a video id, or
     * `mp3:<file>`), newest like first (at most BRIDGE_MAX_ITEMS), and which of them are
     * members-only. Kept in the cache last, and saved for offline (those liked since the last
     * call first), on Wi-Fi unless Download using mobile data is on. `covers?` gives a Jukebox
     * MP3's cover by audio id, kept with it ([ArtStore.setMp3Covers]).
     */
    @PluginMethod
    fun setLikedIds(call: PluginCall) {
        val ids = audioIdsArg(call, "ytIds") ?: return
        val members = if (call.data.has("membersOnly")) audioIdsArg(call, "membersOnly") ?: return else emptyList()
        val covers = call.getObject("covers")
        ArtStore.setMp3Covers(ids.mapNotNull { id -> covers?.optString(id)?.takeIf { it.isNotEmpty() }?.let { id to it } }.toMap())
        AudioCache.markMembers(members)
        // Counted as sent, before invalid ids are dropped: a list at the cap is cut, whatever it holds.
        val complete = (call.getArray("ytIds")?.length() ?: 0) < BridgeLimits.MAX_ITEMS
        upkeep(call, "setLikedIds") { AudioCache.setLiked(ids, complete) }
    }

    /** `setCacheLimit({ mb: 128 | 256 | 512 })`; anything else is 256. A smaller one evicts at once. */
    @PluginMethod
    fun setCacheLimit(call: PluginCall) {
        val mb = AudioCache.sizeOf(call.intArg("mb") ?: AudioCache.DEFAULT_MB)
        PlayerPrefsStore.setCacheMb(context, mb)
        upkeep(call, "setCacheLimit") { AudioCache.setLimitMb(mb) }
    }

    /**
     * `setDownloadOnMobileData({ enabled })`: Settings' Download using mobile data (off by
     * default). Off, liked songs are saved on Wi-Fi only, and a save running on mobile data stops.
     */
    @PluginMethod
    fun setDownloadOnMobileData(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: return call.reject("enabled is required")
        PlayerPrefsStore.setDownloadOnMobileData(context, enabled)
        AudioCache.setDownloadOnMobileData(enabled)
        call.resolve()
    }

    /** `clearCache()`: Settings' Clear cache: the recent songs go, the saved liked songs stay. Playback goes on. */
    @PluginMethod
    fun clearCache(call: PluginCall) {
        upkeep(call, "clearCache") { AudioCache.clear() }
    }

    /**
     * `signedOut()`: signed out (or starting signed out). The cached audio of every members-only
     * track goes, and none is cached again until `signedIn()`; so do those waiting in [HeardLog]. Cheap when there is none.
     */
    @PluginMethod
    fun signedOut(call: PluginCall) {
        upkeep(call, "signedOut") { AudioCache.signedOut().also { heardLog(context).dropMembersOnly() } }
    }

    /**
     * `signedIn()`: members-only audio may be cached again. Queued behind any `signedOut()` like
     * the rest of the upkeep, so a quick sign-out and sign-in can't end signed out.
     */
    @PluginMethod
    fun signedIn(call: PluginCall) {
        upkeep(call, "signedIn") {
            AudioCache.signedIn()
            true
        }
    }

    /** `heard()`: `{ heard: [{ at, track }] }`, the songs that played while no page was there ([HeardLog]), until `heardSaved()`. */
    @PluginMethod
    fun heard(call: PluginCall) {
        val heard = JSArray()
        try {
            heardLog(context).read().forEach { heard.put(it) }
        } catch (e: Exception) {
            return call.reject("heard failed: ${e.javaClass.simpleName}")
        }
        call.resolve(JSObject().apply { put("heard", heard) })
    }

    /** `heardSaved()`: what `heard()` gave is in Recently played. */
    @PluginMethod
    fun heardSaved(call: PluginCall) {
        try {
            heardLog(context).saved()
        } catch (e: Exception) {
            return call.reject("heardSaved failed: ${e.javaClass.simpleName}")
        }
        call.resolve()
    }

    /**
     * `cachedIds()`: `{ ytIds, lowSpace }`, the audio ids of the liked songs saved whole (they play offline). On the
     * background thread too: the first call opens the cache, which waits for its index to be
     * read, and every plugin call would wait behind that on the plugins' one thread.
     */
    @PluginMethod
    fun cachedIds(call: PluginCall) {
        AudioCache.cancelSave?.invoke()
        Background.run("cachedIds") {
            try {
                call.resolve(savedIds(AudioCache.savedLikedNow()))
            } catch (e: Exception) {
                call.reject("cachedIds failed: ${e.javaClass.simpleName}")
            }
        }
    }

    /** The call's [key] audio ids (valid ones only), or null after rejecting it (missing, TOO_LARGE). */
    private fun audioIdsArg(call: PluginCall, key: String): List<String>? {
        val arr = call.getArray(key) ?: return null.also { call.reject("$key is required") }
        return try {
            BridgeLimits.idsOf(arr).filter { SessionPolicy.isValidAudioId(it) }
        } catch (e: TooLargeException) {
            call.reject(e.message, QueueCommands.TOO_LARGE)
            null
        } catch (e: Exception) {
            call.reject("Invalid $key: ${e.message}")
            null
        }
    }

    @PluginMethod
    fun getState(call: PluginCall) {
        PlayerBus.hasPage = true
        withController(call) { c -> call.resolve(buildState(c, fullQueue = true)) }
    }

    /**
     * `{ version, installer? }`: the installed versionName ("1.0.3", "1.0.3-preview") and the
     * package that installed the app (F-Droid's client, a browser, adb: null). The update
     * check leaves F-Droid installs to F-Droid.
     */
    @PluginMethod
    fun getAppInfo(call: PluginCall) {
        val ctx = context
        val out = JSObject()
        try {
            out.put("version", ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "")
        } catch (e: Exception) {
            out.put("version", "")
        }
        val installer = try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                ctx.packageManager.getInstallSourceInfo(ctx.packageName).installingPackageName
            } else {
                @Suppress("DEPRECATION")
                ctx.packageManager.getInstallerPackageName(ctx.packageName)
            }
        } catch (e: Exception) {
            null
        }
        installer?.let { out.put("installer", it) }
        call.resolve(out)
    }

    /** Settings → Updates: the latest release's tag, from github.com ([LatestRelease]). */
    @PluginMethod
    fun latestRelease(call: PluginCall) {
        Thread({
            try {
                call.resolve(JSObject().apply { put("tag", LatestRelease.fetch()) })
            } catch (e: Exception) {
                call.reject(e.message ?: e.javaClass.simpleName, "UNAVAILABLE")
            }
        }, "JukeUpdates").start()
    }

    @PluginMethod
    fun getLaunchOptions(call: PluginCall) {
        // CI smoke test: proves a web -> native plugin call got through (CSP, bridge injection).
        Log.i(TAG, "BRIDGE getLaunchOptions")
        val result = JSObject()
        LaunchOptions.autoplay?.takeIf { it == "latest" }?.let { result.put("autoplay", it) }
        call.resolve(result)
    }

    /** `{ until: number | 0, reason?: 'BOT_CHECK' | 'RATE_LIMIT' | 'STREAM_FORBIDDEN' }` */
    @PluginMethod
    fun getBlockState(call: PluginCall) {
        val (until, reason) = NetBlock.active()
        val out = JSObject()
        out.put("until", until)
        reason?.let { out.put("reason", it.name) }
        call.resolve(out)
    }

    /**
     * `setNetworkPrefs({ ipv4: 'auto' | 'always' | 'off' })`:
     * applies to the shared OkHttp client (NewPipe and streaming) right away and is persisted
     * natively, so it also applies at the next service start before the web side loads. A
     * change lifts a running back-off: the next request goes out the new way.
     */
    @PluginMethod
    fun setNetworkPrefs(call: PluginCall) {
        val mode = when (call.getString("ipv4")) {
            "auto" -> Ipv4Mode.AUTO
            "always" -> Ipv4Mode.ALWAYS
            "off" -> Ipv4Mode.OFF
            null -> return call.reject("ipv4 is required")
            else -> return call.reject("ipv4 must be 'auto', 'always' or 'off'")
        }
        val changed = mode != NetPrefs.mode
        NetPrefsStore.setMode(context, mode)
        if (changed) NetBlock.reset(keepLevel = false)
        call.resolve()
    }

    /** `retryNow()`: the banner's "Try now". Lifts the back-off; playback it stopped resumes. */
    @PluginMethod
    fun retryNow(call: PluginCall) {
        NetBlock.reset(keepLevel = true)
        call.resolve()
    }

    /**
     * `getNetStatus()`: for the Settings diagnostics line. `{ family?: 'IPv4' | 'IPv6',
     * ipv4: 'auto' | 'always' | 'off', autoIpv4: boolean, lastLimit?: { at, reason, surface } }`
     */
    @PluginMethod
    fun getNetStatus(call: PluginCall) {
        val out = JSObject()
        Families.last?.let { out.put("family", if (it == Family.IPV6) "IPv6" else "IPv4") }
        out.put("ipv4", NetPrefs.mode.name.lowercase())
        out.put("autoIpv4", NetPrefs.mode == Ipv4Mode.AUTO && NetPrefs.autoActive)
        NetBlock.lastLimit?.let {
            val l = JSObject()
            l.put("at", it.at)
            l.put("reason", it.reason.name)
            l.put("surface", it.surface.name.lowercase())
            out.put("lastLimit", l)
        }
        call.resolve(out)
    }

    /**
     * `setCanGoBack({ canGoBack })`: whether the page has something for back to close (a sheet,
     * Now Playing, a page, Settings, a tab other than Home). Turns the back callback on or off
     * ([BackPolicy]); at the page's root Android 12+ handle back themselves.
     */
    @PluginMethod
    fun setCanGoBack(call: PluginCall) {
        val canGoBack = call.getBoolean("canGoBack") ?: return call.reject("canGoBack is required")
        main.post {
            pageBack.isEnabled = BackPolicy.intercept(Build.VERSION.SDK_INT, canGoBack)
            call.resolve()
        }
    }

    /**
     * `setGestureExclusion({ left, top, width, height } | null)`, in CSS px relative to the
     * WebView: keeps Android's back gesture off that strip (the A-Z fast scroller). The height
     * is clamped to Android's 200dp limit, centred on the given rect. `null` (or no rect)
     * clears it.
     */
    @PluginMethod
    fun setGestureExclusion(call: PluginCall) {
        val left = call.numArg("left")?.toDouble()
        val top = call.numArg("top")?.toDouble()
        val width = call.numArg("width")?.toDouble()
        val height = call.numArg("height")?.toDouble()
        val clear = left == null || top == null || width == null || height == null
        main.post {
            val view = bridge?.webView
            if (view == null) {
                call.resolve()
                return@post
            }
            if (clear || width <= 0.0 || height <= 0.0) {
                view.systemGestureExclusionRects = emptyList()
            } else {
                val density = view.resources.displayMetrics.density
                val maxH = MAX_EXCLUSION_DP * density
                val h = (height * density).coerceAtMost(maxH.toDouble())
                val centreY = (top + height / 2.0) * density
                val l = (left * density).roundToInt()
                val t = (centreY - h / 2.0).roundToInt()
                val r = ((left + width) * density).roundToInt()
                val b = (centreY + h / 2.0).roundToInt()
                view.systemGestureExclusionRects = listOf(Rect(l, t, r, b))
            }
            call.resolve()
        }
    }

    /**
     * `setTheme({ id, background })`: the theme's id and background (`#rgb` or `#rrggbb`). Kept for
     * the next start ([ThemeWindow]: the window and the WebView open in the background, before the
     * page has loaded) and the background put on them now; another theme than before redraws the
     * home-screen widgets and changes the next launch's splash. Anything else rejects.
     */
    @PluginMethod
    fun setTheme(call: PluginCall) {
        val id = ThemeWindow.themeId(call.getString("id")) ?: return call.reject("id must be a theme id")
        val color = ThemeWindow.parse(call.getString("background")) ?: return call.reject("background must be #rgb or #rrggbb")
        val changed = ThemeWindow.save(context, id, color)
        main.post {
            (activity as? AppActivity)?.applyBackground(color)
            // Another theme: the widgets are drawn in it (on the main thread, as the service pushes
            // to them), and the splash follows it from the next launch.
            if (changed) {
                JukeWidget.themeChanged(context)
                (activity as? AppActivity)?.keepSplashTheme()
            }
            call.resolve()
        }
    }

    /**
     * `setAppIcon({ theme })`: the theme whose home-screen icon is wanted ("dark" with Match app
     * icon to theme off), kept for [IconSwitch]. Anything but a theme id rejects.
     */
    @PluginMethod
    fun setAppIcon(call: PluginCall) {
        val theme = ThemeWindow.themeId(call.getString("theme")) ?: return call.reject("theme must be a theme id")
        IconSwitch.want(context, theme)
        call.resolve()
    }

    /** `firstScreenShown()`: the page has rendered its first screen; the launch splash may go. */
    @PluginMethod
    fun firstScreenShown(call: PluginCall) {
        // Posted like setTheme: the background sent before it is on before the splash goes.
        main.post {
            (activity as? AppActivity)?.firstScreenShown()
            call.resolve()
        }
    }

    // ---- YouTube back-off (main thread) ---------------------------------------------------

    /**
     * A YouTube back-off holds [c]'s current item: no prepare (it would extract). One that asks
     * nothing of YouTube plays on through it ([JukeUris.playsOn]).
     */
    private fun blocked(c: MediaController): Boolean = BackOffHold.resumeWaits(NetBlock.isBlocked(), JukeUris.playsOn(c.currentMediaItem))

    /** [blocked] as the service saw it once the command was done, when [blocked] would still go by the song before. */
    private val SessionResult.held: Boolean get() = extras.getBoolean(QueueCommands.RESULT_HELD, false)

    /**
     * While a back-off runs: pause (no prepare, no extraction) and remind the web. [play]: the
     * user asked to play, so it starts once the back-off is over. Not for a song that plays on ([held] false).
     */
    private fun refuseWhileBlocked(c: MediaController, play: Boolean = true, held: Boolean = blocked(c)): Boolean {
        val (until, reason) = NetBlock.active()
        if (reason == null || !held) return false
        // Already false in the usual case; the service only cancels a resume on a change.
        if (c.playWhenReady) c.playWhenReady = false
        if (play) NetBlock.wantResume()
        announceBlocked(until, reason, force = true)
        return true
    }

    private fun announceBlocked(until: Long, reason: BlockReason, force: Boolean = false) {
        if (until <= System.currentTimeMillis()) return
        if (announcedBlock && !force && lastBlockUntil == until) return
        armBlock(until)
        val data = JSObject()
        data.put("until", until)
        data.put("reason", reason.name)
        notifyListeners("blocked", data)
    }

    /** A block the page knows of (or will ask about): its end gets announced. */
    private fun armBlock(until: Long) {
        if (until <= System.currentTimeMillis()) return
        announcedBlock = true
        lastBlockUntil = until
        main.removeCallbacks(unblockTimer)
        main.postDelayed(unblockTimer, (until - System.currentTimeMillis()).coerceAtLeast(0L) + 100L)
    }

    private var lastBlockUntil = 0L

    private fun announceUnblocked() {
        main.removeCallbacks(unblockTimer)
        if (!announcedBlock) return
        announcedBlock = false
        notifyListeners("unblocked", JSObject())
    }

    // ---- state ----------------------------------------------------------------------------

    private fun emitState(c: MediaController) {
        if (!hasListeners("state")) return
        notifyListeners("state", buildState(c, fullQueue = false))
    }

    /**
     * Main thread only. Shape matches NativeState in the TS contract ([StateEncoder]). Unless
     * [fullQueue], `queueIds` is replaced by `queueIdsUnchanged: true` when the list did not
     * change since it was last sent (P1: no 1s re-send of a long list).
     */
    private fun buildState(c: MediaController, fullQueue: Boolean): JSObject {
        var queueIds: List<String>? = null
        if (fullQueue || queueDirty || lastQueueIds == null) {
            val ids = StateEncoder.queueIdsOf(c)
            queueDirty = false
            if (fullQueue || ids != lastQueueIds) queueIds = ids
            if (!fullQueue) lastQueueIds = ids
        }
        return StateEncoder.encode(c, queueIds)
    }

    /** Describes the tracks the web may not be able to look up ([SessionPolicy.toDescribe]) to it, once each. */
    private fun announceTracks(c: MediaController) {
        if (!hasListeners("tracks")) return
        val arr = JSArray()
        for (i in 0 until c.mediaItemCount) {
            val item = c.getMediaItemAt(i)
            val id = item.mediaId
            val extra = TrackExtras.get(id)
            if (!SessionPolicy.toDescribe(id, extra?.restored == true, extra?.membersOnly == true) || id in announcedTracks) continue
            val ytId = JukeUris.ytIdOf(item)
            val local = ytId == null && JukeUris.isLocal(item)
            val mp3 = if (ytId == null && !local) JukeUris.mp3UrlOf(item) ?: continue else null
            announcedTracks.add(id)
            val o = JSObject()
            o.put("id", id)
            o.put("ytId", ytId ?: "")
            mp3?.let { o.put("mp3", it) }
            if (local) o.put("local", true)
            o.put("title", item.mediaMetadata.title?.toString() ?: "")
            o.put("artist", item.mediaMetadata.artist?.toString() ?: "")
            // A local song's cover is served on the page's own origin (ArtWebViewClient), when the phone keeps one.
            o.put(
                "artworkUrl",
                if (local) id.takeIf { LocalLibrary.songs[it]?.cover == true }?.let { ArtWebViewClient.localArtPath(it) } ?: ""
                else item.mediaMetadata.artworkUri?.toString() ?: "",
            )
            extra?.by?.let { o.put("by", it) }
            extra?.postUrl?.let { o.put("postUrl", it) }
            if (extra?.membersOnly == true) o.put("membersOnly", true)
            extra?.genre?.let { o.put("genre", it) }
            if (extra?.nsfw == true) o.put("nsfw", true)
            item.mediaMetadata.albumTitle?.toString()?.let { o.put("album", it) }
            extra?.artists?.takeIf { it.isNotEmpty() }?.let { o.put("artists", MusicText.creditsJson(it)) }
            arr.put(o)
        }
        if (announcedTracks.size > MAX_ANNOUNCED) announcedTracks.clear()
        if (arr.length() == 0) return
        val data = JSObject()
        data.put("tracks", arr)
        notifyListeners("tracks", data)
    }

    // ---- helpers --------------------------------------------------------------------------

    /** How many tracks, or null after rejecting the call (TOO_LARGE over the caps, K6); the service parses them. */
    private fun countTracksOrReject(call: PluginCall, arr: JSONArray?): Int? = try {
        JukeTracks.validate(arr)
    } catch (e: TooLargeException) {
        call.reject(e.message, QueueCommands.TOO_LARGE)
        null
    } catch (e: Exception) {
        call.reject("Invalid tracks: ${e.message}")
        null
    }

    /**
     * An optional string argument checked against the cap: "" when absent, null after
     * rejecting the call with TOO_LARGE.
     */
    private fun stringArg(call: PluginCall, value: String?, what: String): String? = try {
        BridgeLimits.checkString(value, what) ?: ""
    } catch (e: TooLargeException) {
        call.reject(e.message, QueueCommands.TOO_LARGE)
        null
    }

    private fun Bundle.putExpect(expectId: String) {
        if (expectId.isNotEmpty()) putString(QueueCommands.ARG_EXPECT, expectId)
    }

    companion object {
        private const val TAG = "CyberJukePlugin"
        private const val TICK_TAG = "CyberJukeTick"
        private const val TICK_MS = 1000L

        /** `cacheChanged` at most this often. */
        private const val SAVED_EVENT_GAP_MS = 2000L

        /** Android ignores gesture exclusion beyond 200dp per edge. */
        private const val MAX_EXCLUSION_DP = 200f
        private const val MAX_ANNOUNCED = 5000
    }
}
