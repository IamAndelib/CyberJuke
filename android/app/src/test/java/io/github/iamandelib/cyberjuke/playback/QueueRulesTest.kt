package io.github.iamandelib.cyberjuke.playback

import androidx.media3.common.Player
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized
import java.io.File

/**
 * Runs each case of the shared queue rule table (tests/spec/queue-rules.json, also run against the
 * web MusicQueue by src/player/queueRules.test.ts) twice: against [MusicQueue], through a
 * [ModelDriver] that navigates it as ExoPlayer navigates the timeline, and on the player, through
 * [NativeQueue] on a [FakePlayer] wired as PlaybackService wires its ExoPlayer ([Rig]), with the
 * player's ids checked against the model's after every step. Shuffled cases run with 25 seeds.
 */
@RunWith(Parameterized::class)
class QueueRulesTest(private val name: String, private val case: JSONObject) {

    companion object {
        /** Up next rows, as src/core/guards.ts UP_NEXT_MAX. */
        private const val UP_NEXT_MAX = 50

        /** P1: Previous restarts the song from 5 s played (Metrolist's RESTART_CURRENT_ITEM_THRESHOLD_MS). */
        private const val RESTART_MS = 5_000L

        @JvmStatic
        @Parameterized.Parameters(name = "{0}")
        fun cases(): List<Array<Any>> {
            val spec = JSONObject(specFile().readText())
            check(spec.getInt("version") == 15) { "queue-rules.json is version ${spec.getInt("version")}, not 15" }
            val cases = spec.getJSONArray("cases")
            check(cases.length() > 0)
            return (0 until cases.length()).map { arrayOf<Any>(cases.getJSONObject(it).getString("name"), cases.getJSONObject(it)) }
        }

        private fun specFile(): File {
            var dir: File? = File(System.getProperty("user.dir")).absoluteFile
            while (dir != null) {
                val f = File(dir, "tests/spec/queue-rules.json")
                if (f.isFile) return f
                dir = dir.parentFile
            }
            throw IllegalStateException("tests/spec/queue-rules.json not found above ${System.getProperty("user.dir")}")
        }

        private fun strings(a: JSONArray) = (0 until a.length()).map { a.getString(it) }

        private fun repeatMode(name: String) = when (name) {
            "all" -> Player.REPEAT_MODE_ALL
            "one" -> Player.REPEAT_MODE_ONE
            else -> Player.REPEAT_MODE_OFF
        }
    }

    /** Shuffled cases only check sets and fixed positions: they run with 25 seeds. */
    private val seeds: LongRange get() {
        val steps = case.getJSONArray("steps")
        val shuffles = case.optBoolean("shuffled", false) || (0 until steps.length()).any { steps.getJSONObject(it).getString("op") == "setShuffle" }
        return 1L..(if (shuffles) 25L else 1L)
    }

    @Test
    fun rule() {
        for (seed in seeds) runCase(seed)
    }

    @Test
    fun onThePlayer() {
        for (seed in seeds) runOnPlayer(seed)
    }

    private fun runCase(seed: Long) {
        val d = ModelDriver(seed)
        val q = d.q
        if (case.has("repeat")) d.setRepeat(case.getString("repeat"))
        q.setQueue(strings(case.getJSONArray("list")), case.getInt("start"), case.optBoolean("shuffled", false))
        val steps = case.getJSONArray("steps")
        var token = 0L
        for (k in 0 until steps.length()) {
            val s = steps.getJSONObject(k)
            val where = "'$name' (seed $seed) step $k ${s.getString("op")}"
            val at = { id: String -> entryAt(q.entries.map { it.item }, q.currentIndex, id, where) }
            when (s.getString("op")) {
                "setList" -> q.setQueue(strings(s.getJSONArray("ids")), s.getInt("start"), s.optBoolean("shuffled", false))
                "addBatch" -> q.addBatch(strings(s.getJSONArray("ids")), s.getBoolean("auto"))
                "addToQueue" -> q.addToQueue(strings(s.getJSONArray("ids")))
                "skipTo" -> q.skipTo(at(s.getString("id")))
                "remove" -> q.removeAt(at(s.getString("id")))
                "removeRow" -> {
                    token = q.removeAt(at(s.getString("id")))
                    assertTrue("a token in $where", token > 0L)
                }
                "clearQueued" -> token = q.clearQueued()
                "undo" -> q.restore(token)
                "removeIds" -> q.removeIds(strings(s.getJSONArray("ids")).toSet(), s.optBoolean("autoOnly", false))
                "next" -> d.next()
                "nextAuto" -> d.nextAuto()
                "prev" -> d.prev(s.getLong("positionMs"))
                "dropAuto" -> q.dropUpcomingAuto()
                "dropList" -> q.dropUpcomingList()
                "trimHistory" -> q.trimHistory(QueueCommands.KEEP_PLAYED_AUTO, s.getBoolean("all"))
                "move" -> q.move(s.getInt("from"), s.getInt("to"))
                "setShuffle" -> if (s.getBoolean("on") != q.isShuffled) q.toggleShuffle()
                "setRepeat" -> d.setRepeat(s.getString("mode"))
                "expect" -> {
                    val byKey = q.entries.associate { it.key to it.item }
                    expect(q.entries.map { it.item }, q.currentIndex, q.entries.map { it.kind }, q.originalKeys().map(byKey::getValue), s, where)
                }
                else -> throw IllegalArgumentException("unknown op in $where")
            }
        }
    }

    /** The case on the player: edits through [NativeQueue], navigation and the modes the player's own, as the app and the notification do them. */
    private fun runOnPlayer(seed: Long) {
        val r = Rig(seed)
        val q = r.queue
        if (case.has("repeat")) r.player.setRepeatMode(repeatMode(case.getString("repeat")))
        r.setList(strings(case.getJSONArray("list")), case.getInt("start"), case.optBoolean("shuffled", false))
        r.assertInStep("'$name' (seed $seed) at the start")
        val steps = case.getJSONArray("steps")
        var token = 0L
        for (k in 0 until steps.length()) {
            val s = steps.getJSONObject(k)
            val where = "'$name' on the player (seed $seed) step $k ${s.getString("op")}"
            val p = r.player
            val at = { id: String -> entryAt(p.ids, p.current, id, where) }
            when (s.getString("op")) {
                "setList" -> r.setList(strings(s.getJSONArray("ids")), s.getInt("start"), s.optBoolean("shuffled", false))
                "addBatch" -> q.addBatch(strings(s.getJSONArray("ids")), s.getBoolean("auto"))
                "addToQueue" -> q.addToQueue(strings(s.getJSONArray("ids")))
                "skipTo" -> q.skipTo(at(s.getString("id")))
                "remove" -> q.remove(at(s.getString("id")))
                "removeRow" -> {
                    token = q.remove(at(s.getString("id")))
                    assertTrue("a token in $where", token > 0L)
                }
                "clearQueued" -> token = q.clearQueued()
                "undo" -> q.restore(token)
                "removeIds" -> q.removeIds(strings(s.getJSONArray("ids")).toSet(), s.optBoolean("autoOnly", false))
                "next" -> p.next()
                "nextAuto" -> p.nextAuto()
                "prev" -> r.prev(s.getLong("positionMs"))
                "dropAuto" -> q.dropUpcomingAuto()
                "dropList" -> q.dropUpcomingList()
                "trimHistory" -> q.trimHistory(QueueCommands.KEEP_PLAYED_AUTO, s.getBoolean("all"))
                "move" -> q.move(s.getInt("from"), s.getInt("to"))
                "setShuffle" -> p.setShuffleMode(s.getBoolean("on"))
                "setRepeat" -> p.setRepeatMode(repeatMode(s.getString("mode")))
                "expect" -> {
                    expect(p.ids, p.current, p.kinds, q.originalIndices()?.map { p.ids[it] } ?: p.ids, s, where)
                    if (s.has("stopped")) assertEquals("stopped in $where", s.getBoolean("stopped"), p.paused)
                }
                else -> throw IllegalArgumentException("unknown op in $where")
            }
            r.assertInStep(where)
        }
    }

    /** The first entry with that id after the current one, else the first entry. */
    private fun entryAt(ids: List<String>, current: Int, id: String, where: String): Int {
        val ahead = (current + 1 until ids.size).firstOrNull { ids[it] == id }
        val i = ahead ?: ids.indexOf(id)
        assertTrue("$id in the queue in $where", i >= 0)
        return i
    }

    private fun expect(ids: List<String>, i: Int, kinds: List<MusicQueue.Kind>, original: List<String>, s: JSONObject, where: String) {
        fun idsOf(kind: MusicQueue.Kind) = ids.filterIndexed { k, _ -> kinds[k] == kind }
        val upNext = ids.drop(i + 1).take(UP_NEXT_MAX)
        if (s.has("current")) {
            val want = if (s.isNull("current")) null else s.getString("current")
            assertEquals("current in $where", want, ids.getOrNull(i))
        }
        if (s.has("index")) assertEquals("index in $where", s.getInt("index"), i)
        if (s.has("entries")) assertEquals("entries in $where", strings(s.getJSONArray("entries")), ids)
        if (s.has("history")) assertEquals("history in $where", strings(s.getJSONArray("history")), ids.take(i.coerceAtLeast(0)))
        if (s.has("upNext")) assertEquals("upNext in $where", strings(s.getJSONArray("upNext")), upNext)
        if (s.has("upNextStartsWith")) {
            val want = strings(s.getJSONArray("upNextStartsWith"))
            assertEquals("upNextStartsWith in $where (got $upNext)", want, upNext.take(want.size))
        }
        if (s.has("upNextEndsWith")) {
            val want = strings(s.getJSONArray("upNextEndsWith"))
            assertEquals("upNextEndsWith in $where (got $upNext)", want, upNext.takeLast(want.size))
        }
        if (s.has("upNextSet")) assertEquals("upNextSet in $where", strings(s.getJSONArray("upNextSet")).sorted(), upNext.sorted())
        if (s.has("autoIds")) assertEquals("autoIds in $where", strings(s.getJSONArray("autoIds")), idsOf(MusicQueue.Kind.AUTO))
        if (s.has("queuedIds")) assertEquals("queuedIds in $where", strings(s.getJSONArray("queuedIds")), idsOf(MusicQueue.Kind.QUEUED))
        if (s.has("original")) assertEquals("original in $where", strings(s.getJSONArray("original")), original)
    }

    /**
     * ExoPlayer's navigation over the model, as the service does it over the timeline: Next
     * (Player.seekToNext, repeat one counting as off), the song ending by itself, and Previous
     * (P1: back one before 5 s, wrapping on the first song under repeat all, else a restart).
     */
    private class ModelDriver(seed: Long) {
        val q = MusicQueue<String>({ it }, kotlin.random.Random(seed))
        private var repeat = "off"

        fun setRepeat(mode: String) {
            repeat = mode
            q.setRepeat(mode == "all")
        }

        fun next() = step(wrap = repeat == "all")

        /** Repeat one replays the song; repeat all wraps; repeat off stops on the last song (P2). */
        fun nextAuto() {
            if (repeat != "one") step(wrap = repeat == "all")
        }

        private fun step(wrap: Boolean) {
            val i = q.currentIndex
            if (i < 0) return
            if (i < q.entries.lastIndex) moveTo(i + 1) else if (wrap) moveTo(0)
        }

        fun prev(positionMs: Long) {
            val i = q.currentIndex
            val back = if (i > 0) i - 1 else if (repeat == "all" && q.entries.size > 1) q.entries.lastIndex else -1
            if (back >= 0 && positionMs < RESTART_MS) moveTo(back)
        }

        /** The player moved on: NativeQueue.onTransition. */
        private fun moveTo(index: Int) {
            q.currentIndex = index
            q.keepQueuedNext()
        }
    }

    /**
     * Just enough ExoPlayer: a plain list with an unshuffled shuffle order (PlaybackService.buildPlayer),
     * the shuffle flag, repeat, Media3's navigation over the list, and its listener callbacks:
     * after the change, and the ones raised inside a callback queued up after it (Media3's ListenerSet).
     */
    internal class FakePlayer : QueueHost<String> {
        /** PlaybackService's player listener, as far as the queue goes. */
        interface Listener {
            /** [auto]: a song's end (MEDIA_ITEM_TRANSITION_REASON_AUTO). */
            fun onTransition(auto: Boolean = false)
            fun onTimeline()
            fun onShuffle(enabled: Boolean)
            fun onRepeat(mode: Int)
        }

        var listener: Listener? = null
        val ids = ArrayList<String>()
        val kinds = ArrayList<MusicQueue.Kind>()

        /**
         * The kinds a controller sees (the page's MediaController, StateEncoder): the session sends the items with a timeline
         * change only, and a retag changes the timeline only if the MediaItem changes ([itemTagOf]; MediaMetadata.equals
         * ignores the extras).
         */
        val shipped = ArrayList<MusicQueue.Kind>()

        /** Each item's own id in the player (Media3's media source holder): kept by moves, new for what goes in. */
        val uids = ArrayList<Long>()
        private var nextUid = 1L
        private fun newUids(n: Int) = List(n) { nextUid++ }
        var current = -1
        var shuffle = false
            private set
        var repeat = Player.REPEAT_MODE_OFF
            private set

        /** The list played to its end (PlaybackService: ENDED). */
        override var ended = false

        /** Paused (Player.pause): a seek then doesn't start playback. */
        var paused = false

        override fun pause() {
            paused = true
        }

        /** moveItem calls so far. */
        var moves = 0

        /** replaceRange calls so far. */
        var replaces = 0

        private val events = ArrayDeque<(Listener) -> Unit>()
        private var dispatching = false

        private fun emit(vararg e: (Listener) -> Unit) {
            events.addAll(e)
            if (dispatching) return
            dispatching = true
            try {
                // The listener there now: a hand-over moves it to another player (PlaybackService.adopt).
                while (events.isNotEmpty()) events.removeFirst().let { f -> listener?.let(f) }
            } finally {
                dispatching = false
            }
        }

        private val timeline: (Listener) -> Unit = { it.onTimeline() }

        /** A timeline change: the controllers get the items as they are now. */
        private fun timelineChanged(vararg then: (Listener) -> Unit) {
            shipped.clear()
            shipped.addAll(kinds)
            // The MediaSession's listener (MediaSessionImpl.onTimelineChanged) pairs this timeline with the player's
            // current index when the event is delivered, which for a change made inside another callback is after the
            // later changes too; PlayerInfo.Builder.build then requires the index within the timeline, else the app
            // crashes (IllegalStateException).
            val windows = ids.size
            val session: (Listener) -> Unit = {
                check(windows == 0 || current < windows) { "the session gets index $current with a timeline of $windows items" }
            }
            emit(session, timeline, *then)
        }
        private val transition: (Listener) -> Unit = { it.onTransition() }

        /** Player.setShuffleModeEnabled, from the app, the notification or a car alike. */
        fun setShuffleMode(on: Boolean) {
            if (on == shuffle) return
            shuffle = on
            emit({ it.onShuffle(on) })
        }

        fun setRepeatMode(mode: Int) {
            if (mode == repeat) return
            repeat = mode
            emit({ it.onRepeat(mode) })
        }

        /** The crossfade's second player: this one's list, modes and the track [at], else the next (PlaybackService.startIncoming). */
        fun incoming(at: Int? = null) = FakePlayer().also { it.takeOver(this, at) }

        /**
         * PlaybackService.bringInStep: [old]'s list, around the track [at], else [old]'s next, and its modes; nobody listens
         * yet. A track it plays already is never replaced: it keeps its tag.
         */
        fun takeOver(old: FakePlayer, at: Int? = null) {
            val held = kinds.getOrNull(current)
            ids.clear()
            ids.addAll(old.ids)
            kinds.clear()
            kinds.addAll(old.kinds)
            uids.clear()
            uids.addAll(old.uids)
            // Else the next track, wrapping under repeat all (crossfadeTarget online: the player's nextMediaItemIndex).
            current = at ?: nextIndex(old.current, old.repeat)
            if (held != null) kinds[current] = held
            // Adopted, it is the session's player: controllers get its whole state (PlaybackService.adopt).
            shipped.clear()
            shipped.addAll(kinds)
            shuffle = old.shuffle
            repeat = old.repeat
        }

        // ---- QueueHost ----
        override val count get() = ids.size
        override val currentIndex get() = if (ids.isEmpty()) -1 else current
        override fun itemAt(index: Int) = ids[index]

        override fun moveItem(from: Int, to: Int) {
            moves++
            ids.add(to, ids.removeAt(from))
            kinds.add(to, kinds.removeAt(from))
            uids.add(to, uids.removeAt(from))
            current = when {
                current == from -> to
                current in (from + 1)..to -> current - 1
                current in to until from -> current + 1
                else -> current
            }
            timelineChanged()
        }

        override fun insert(at: Int, items: List<String>, kind: MusicQueue.Kind) {
            require(at in 0..ids.size)
            ids.addAll(at, items)
            kinds.addAll(at, items.map { kind })
            uids.addAll(at, newUids(items.size))
            if (current < 0) {
                current = 0
                timelineChanged(transition)
                return
            }
            if (at <= current) current += items.size
            timelineChanged()
        }

        /** The position the last setItems started at. */
        var lastPositionMs = -1L

        override fun setItems(items: List<String>, start: Int, positionMs: Long, kinds: List<MusicQueue.Kind>) {
            lastPositionMs = positionMs
            ids.clear()
            ids.addAll(items)
            this.kinds.clear()
            this.kinds.addAll(kinds)
            uids.clear()
            uids.addAll(newUids(items.size))
            current = if (items.isEmpty()) -1 else start.coerceIn(0, items.size - 1)
            ended = false
            timelineChanged(transition)
        }

        /** Media3: the playing item gone, the next one plays; it was the last, the first (no subsequent item). */
        override fun removeAt(index: Int) {
            require(index in ids.indices)
            ids.removeAt(index)
            kinds.removeAt(index)
            uids.removeAt(index)
            val playing = index == current
            if (index < current) current--
            // Media3 (removeMediaItemsInternal): the playing item gone, the one after it plays. With none (it was the last, or
            // under repeat one, whose next is itself) the player ends, on the first, unless repeat all wraps.
            if (playing && (repeat == Player.REPEAT_MODE_ONE || (current >= ids.size && repeat != Player.REPEAT_MODE_ALL))) {
                current = if (ids.isEmpty()) -1 else 0
                ended = true
            } else if (current >= ids.size) {
                current = if (ids.isEmpty()) -1 else 0
            }
            if (playing) timelineChanged(transition) else timelineChanged()
        }

        /** Player.replaceMediaItems: new items (new uids) in one timeline change; the playing item is never in it. */
        override fun replaceRange(from: Int, to: Int, items: List<String>, kinds: List<MusicQueue.Kind>) {
            require(from in 0..to && to <= ids.size && current !in from until to)
            replaces++
            repeat(to - from) {
                ids.removeAt(from)
                this.kinds.removeAt(from)
                uids.removeAt(from)
            }
            ids.addAll(from, items)
            this.kinds.addAll(from, kinds)
            uids.addAll(from, newUids(items.size))
            if (current >= to) current += items.size - (to - from)
            timelineChanged()
        }

        /** The playing item's position: Media3 starts a replaced playing item from 0 (getPeriodPositionUsAfterTimelineChanged). */
        override var positionMs = 0L

        /** Media3 adds the new item after the old one and removes the old one: playing, it moves on to the new one. */
        override fun replaceAt(index: Int, item: String) {
            require(index in ids.indices)
            if (index == current) positionMs = 0L
            ids[index] = item
            uids[index] = nextUid++
            if (index == current) timelineChanged(transition) else timelineChanged()
        }

        override fun kindAt(index: Int) = kinds[index]

        /** adopt calls so far: the index and the item it took. */
        val adopted = ArrayList<Pair<Int, String>>()

        /** Player.replaceMediaItem in place (the same source): the item's uid stays; a timeline change only if the tag differs. */
        override fun adopt(index: Int, item: String, kind: MusicQueue.Kind) {
            require(index in ids.indices && ids[index] == item)
            adopted.add(index to item)
            setKindAt(index, kind)
        }

        /** Player.replaceMediaItem in place: a timeline change only if the MediaItem differs, by its tag. */
        override fun setKindAt(index: Int, kind: MusicQueue.Kind) {
            val item = itemTagOf(kinds[index])
            kinds[index] = kind
            if (itemTagOf(kind) != item) timelineChanged()
        }

        override fun seekTo(index: Int, positionMs: Long) {
            require(index in ids.indices)
            ended = false
            this.positionMs = positionMs
            if (index == current) return
            current = index
            emit(transition)
        }

        // ---- navigation, Media3's over the list ----
        private fun nextIndex(i: Int, rep: Int): Int = when {
            i + 1 < ids.size -> i + 1
            rep == Player.REPEAT_MODE_ALL && ids.isNotEmpty() -> 0
            else -> -1
        }

        private fun previousIndex(i: Int, rep: Int): Int = when {
            i > 0 -> i - 1
            rep == Player.REPEAT_MODE_ALL && ids.isNotEmpty() -> ids.size - 1
            else -> -1
        }

        /** Next and Previous count repeat one as off (Player.seekToNext / seekToPrevious). */
        private val navRepeat get() = if (repeat == Player.REPEAT_MODE_ONE) Player.REPEAT_MODE_OFF else repeat

        /** The item Next goes to from [i], -1 at the end (Player.offlineNext's order). */
        fun nextOf(i: Int) = nextIndex(i, navRepeat)

        /** Player.seekToNext. */
        fun next() {
            val n = nextIndex(current, navRepeat)
            if (n >= 0) seekTo(n)
        }

        /** The song ends by itself. */
        fun nextAuto() {
            if (repeat == Player.REPEAT_MODE_ONE) {
                emit(transition) // MEDIA_ITEM_TRANSITION_REASON_REPEAT
                return
            }
            val n = nextIndex(current, repeat)
            if (n < 0) {
                ended = true
                return
            }
            current = n
            emit({ it.onTransition(auto = true) })
        }

        /** Player.seekToPrevious with ExoPlayer.Builder.setMaxSeekToPreviousPositionMs (P1); else a restart. */
        fun prev(positionMs: Long) {
            val p = previousIndex(current, navRepeat)
            if (p >= 0 && positionMs <= QueueCommands.MAX_SEEK_TO_PREVIOUS_MS) seekTo(p)
        }
    }

    /**
     * The queue wired to a [FakePlayer] as PlaybackService wires it to its ExoPlayer: the host
     * resolves the player now (a crossfade swaps it), the listener's calls, the crossfade's
     * [settle], the per-change work ([changes], [afterChange]), the hand-over.
     */
    internal class Rig(seed: Long) {
        var player = FakePlayer()
            private set

        /** PlaybackService's crossfade?.settle(). */
        var settle: () -> Unit = {}

        /** Offline: the songs not saved on the phone (PlaybackService's AudioCache); null online. */
        var unsaved: Set<String>? = null

        /** PlaybackService.restoring: the shuffle flag of a session put back. */
        var restoring = false

        /** PlaybackService.listChanged's work: how many times it ran, and what else it does. */
        var changes = 0
        var afterChange: () -> Unit = {}

        /** The queue's calls on the host so far, reads too. */
        var hostCalls = 0
        private fun <R> call(r: R): R = r.also { hostCalls++ }

        val queue = NativeQueue(
            object : QueueHost<String> {
                override val count get() = call(player.count)
                override val currentIndex get() = call(player.currentIndex)
                override fun itemAt(index: Int) = call(player.itemAt(index))
                override fun moveItem(from: Int, to: Int) = call(player.moveItem(from, to))
                override fun insert(at: Int, items: List<String>, kind: MusicQueue.Kind) = call(player.insert(at, items, kind))
                override fun setItems(items: List<String>, start: Int, positionMs: Long, kinds: List<MusicQueue.Kind>) = call(player.setItems(items, start, positionMs, kinds))
                override fun removeAt(index: Int) = call(player.removeAt(index))
                override fun replaceRange(from: Int, to: Int, items: List<String>, kinds: List<MusicQueue.Kind>) = call(player.replaceRange(from, to, items, kinds))
                override fun replaceAt(index: Int, item: String) = call(player.replaceAt(index, item))
                override fun kindAt(index: Int) = call(player.kindAt(index))
                override fun setKindAt(index: Int, kind: MusicQueue.Kind) = call(player.setKindAt(index, kind))
                override fun adopt(index: Int, item: String, kind: MusicQueue.Kind) = call(player.adopt(index, item, kind))
                override val positionMs get() = call(player.positionMs)
                override fun seekTo(index: Int, positionMs: Long) = call(player.seekTo(index, positionMs))
                // Read before every edit: a state flag, not work on the playlist, so not counted.
                override val ended get() = player.ended
                override fun pause() = call(player.pause())
            },
            { it },
            kotlin.random.Random(seed),
            settle = { settle() },
            changed = {
                changes++
                afterChange()
            },
        )

        private val listener = object : FakePlayer.Listener {
            override fun onTransition(auto: Boolean) {
                // Offline, a song's end onto one not saved seeks on first (PlaybackService.onMediaItemTransition).
                val off = unsaved
                val ids = player.ids
                OfflineNext.skipOnArrival(auto, off == null, off == null || ids.getOrNull(player.current) !in off) { offlineNext() }?.let {
                    player.seekTo(it)
                    return
                }
                queue.onTransition()
                if (player.repeat != Player.REPEAT_MODE_ALL) queue.trimHistory(QueueCommands.KEEP_PLAYED_AUTO, all = false)
            }

            override fun onTimeline() = queue.onPlaylistChanged()

            override fun onShuffle(enabled: Boolean) {
                if (!restoring) queue.onShuffleModeChanged(enabled)
            }

            override fun onRepeat(mode: Int) = queue.onRepeatModeChanged(mode)
        }

        init {
            player.listener = listener
        }

        /** PlaybackService.setList: the list, then the flag (which then reorders nothing). */
        fun setList(ids: List<String>, start: Int, shuffled: Boolean = false) {
            queue.setList(ids, start, 0L, shuffled)
            player.setShuffleMode(shuffled)
        }

        /**
         * PlaybackService.SessionPlayer's Previous: online Media3's own; offline the nearest saved song before
         * (Player.previousTarget), else a restart (nothing to do here).
         */
        fun prev(positionMs: Long) {
            val p = player
            val off = unsaved ?: return p.prev(positionMs)
            val to = QueueOrder.previous(p.current, p.count, p.repeat == Player.REPEAT_MODE_ALL, positionMs, QueueCommands.MAX_SEEK_TO_PREVIOUS_MS) { p.ids[it] !in off }
            if (to >= 0) p.seekTo(to)
        }

        /** Offline, the next saved song after the playing one, past played queued ones (Player.offlineNext); null online or with none. */
        fun offlineNext(): Int? {
            val off = unsaved ?: return null
            return OfflineNext.target(player.current, player.count, player::nextOf) { OfflineNext.lands(player.ids[it] !in off, player.kinds[it] == MusicQueue.Kind.ONCE) }
        }

        /** PlaybackService.SessionPlayer.nextOffline: offline, Next goes on to the next saved song (nothing is loaded ahead here). */
        fun nextOffline(): Boolean {
            val to = OfflineNext.next(unsaved == null, loaded = false) { offlineNext() } ?: return false
            if (to >= 0) player.seekTo(to)
            return true
        }

        /** PlaybackService.handOver: [next], in step, becomes the player and hears of its track as of a jump. */
        fun handOver(next: FakePlayer) {
            next.takeOver(player, offlineNext())
            player.listener = null
            next.listener = listener
            player = next
            listener.onTransition()
        }

        /** The player holds the model's entries, kinds and current one. */
        fun assertInStep(where: String = "") {
            assertEquals("ids in $where", queue.entries.map { it.item }, player.ids)
            assertEquals("kinds in $where", queue.entries.map { it.kind }, player.kinds)
            assertEquals("kinds a controller sees in $where", player.kinds, player.shipped)
            assertEquals("songs ahead in $where", (player.count - player.currentIndex - 1).coerceAtLeast(0), queue.ahead())
        }
    }
}
