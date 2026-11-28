package io.github.iamandelib.cyberjuke.playback

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized
import java.io.File
import java.util.Random
import kotlin.random.asKotlinRandom

/**
 * Runs each case of the shared queue rule table (tests/spec/queue-rules.json, also run against the
 * web MusicQueue by src/player/queueRules.test.ts) against [MusicQueue], through a [ModelDriver]
 * that navigates it as ExoPlayer navigates the timeline. Shuffled cases run with 25 seeds.
 *
 * [FakePlayer] stays for QueueOpsTest and LastSessionTest, which test the old NativeQueue.
 */
@RunWith(Parameterized::class)
class QueueRulesTest(private val name: String, private val case: JSONObject) {

    companion object {
        /** Up next and history rows, as src/core/guards.ts UP_NEXT_MAX. */
        private const val UP_NEXT_MAX = 50

        /** P1: Previous restarts the song from 5 s played (Metrolist's RESTART_CURRENT_ITEM_THRESHOLD_MS). */
        private const val RESTART_MS = 5_000L

        @JvmStatic
        @Parameterized.Parameters(name = "{0}")
        fun cases(): List<Array<Any>> {
            val spec = JSONObject(specFile().readText())
            check(spec.getInt("version") == 5) { "queue-rules.json is version ${spec.getInt("version")}, not 5" }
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
    }

    @Test
    fun rule() {
        // Shuffled cases only check sets and fixed positions: run them with 25 seeds.
        val steps = case.getJSONArray("steps")
        val shuffles = case.optBoolean("shuffled", false) || (0 until steps.length()).any { steps.getJSONObject(it).getString("op") == "setShuffle" }
        for (seed in 1L..(if (shuffles) 25L else 1L)) runCase(seed)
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
            // The first entry with that id after the current one, else the first entry.
            fun at(id: String): Int {
                val ids = q.entries.map { it.item }
                val ahead = (q.currentIndex + 1 until ids.size).firstOrNull { ids[it] == id }
                val i = ahead ?: ids.indexOf(id)
                assertTrue("$id in the queue in $where", i >= 0)
                return i
            }
            when (s.getString("op")) {
                "setList" -> q.setQueue(strings(s.getJSONArray("ids")), s.getInt("start"), s.optBoolean("shuffled", false))
                "addBatch" -> q.addBatch(strings(s.getJSONArray("ids")), s.getBoolean("auto"))
                "playNext" -> q.playNext(strings(s.getJSONArray("ids")))
                "addToQueue" -> q.addToQueue(strings(s.getJSONArray("ids")))
                "skipTo" -> q.skipTo(at(s.getString("id")))
                "remove" -> q.removeAt(at(s.getString("id")))
                "removeRow" -> {
                    token = q.removeAt(at(s.getString("id")))
                    assertTrue("a token in $where", token > 0L)
                }
                "undo" -> q.restore(token)
                "removeIds" -> q.removeIds(strings(s.getJSONArray("ids")).toSet())
                "next" -> d.next()
                "nextAuto" -> d.nextAuto()
                "prev" -> d.prev(s.getLong("positionMs"))
                "move" -> q.move(s.getInt("from"), s.getInt("to"))
                "setShuffle" -> if (s.getBoolean("on") != q.isShuffled) q.toggleShuffle()
                "setRepeat" -> d.setRepeat(s.getString("mode"))
                "expect" -> expect(q, s, where)
                else -> throw IllegalArgumentException("unknown op in $where")
            }
        }
    }

    private fun expect(q: MusicQueue<String>, s: JSONObject, where: String) {
        val ids = q.entries.map { it.item }
        val i = q.currentIndex
        val upNext = ids.drop(i + 1).take(UP_NEXT_MAX)
        if (s.has("current")) {
            val want = if (s.isNull("current")) null else s.getString("current")
            assertEquals("current in $where", want, ids.getOrNull(i))
        }
        if (s.has("index")) assertEquals("index in $where", s.getInt("index"), i)
        if (s.has("entries")) assertEquals("entries in $where", strings(s.getJSONArray("entries")), ids)
        if (s.has("history")) assertEquals("history in $where", strings(s.getJSONArray("history")), ids.subList((i - UP_NEXT_MAX).coerceAtLeast(0), i.coerceAtLeast(0)))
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
        if (s.has("autoIds")) assertEquals("autoIds in $where", strings(s.getJSONArray("autoIds")), q.entries.filter { it.auto }.map { it.item })
        if (s.has("original")) {
            val byKey = q.entries.associate { it.key to it.item }
            assertEquals("original in $where", strings(s.getJSONArray("original")), q.originalKeys().map(byKey::getValue))
        }
    }

    /**
     * ExoPlayer's navigation over the model, as the service will do it over the timeline: Next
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
            if (i < q.entries.lastIndex) q.currentIndex = i + 1 else if (wrap) q.currentIndex = 0
        }

        fun prev(positionMs: Long) {
            val i = q.currentIndex
            val back = if (i > 0) i - 1 else if (repeat == "all" && q.entries.size > 1) q.entries.lastIndex else -1
            if (back >= 0 && positionMs < RESTART_MS) q.currentIndex = back
        }
    }

    /** Just enough ExoPlayer for the queue logic; ids are unique within a case. */
    internal class FakePlayer(private val rnd: Random) : QueueHost<String> {
        val ids = ArrayList<String>()
        val serials = ArrayList<Long>()
        val auto = ArrayList<Boolean>()
        val uids = ArrayList<Long>()
        private var nextUid = 1L
        var current = -1
        var shuffle = false
        var repeat = "off"
        private var order = ArrayList<Int>() // shuffle play order
        val queue = NativeQueue(this, rnd.asKotlinRandom())

        private val events = ArrayDeque<() -> Unit>()
        private var dispatching = false

        /** Listener callbacks run after the operation; ones raised inside a callback queue up. */
        private fun emit(vararg e: () -> Unit) {
            events.addAll(e)
            if (dispatching) return
            dispatching = true
            try {
                while (events.isNotEmpty()) events.removeFirst()()
            } finally {
                dispatching = false
            }
        }

        /** The list played to its end (PlaybackService: ENDED). */
        var ended = false

        /** After the queue saw a timeline change (PlaybackService.onTimelineChanged's own work). */
        var onTimeline: (() -> Unit)? = null

        private val timelineChanged: () -> Unit = {
            queue.onPlaylistChanged()
            onTimeline?.invoke()
        }
        private val transition: () -> Unit = { queue.onTransition() }

        // ---- QueueHost ----
        override val count get() = ids.size
        override val currentIndex get() = current
        override val shuffleEnabled get() = shuffle
        override fun serialAt(index: Int) = serials[index]
        override fun uidAt(index: Int) = uids[index]
        private fun newUids(n: Int) = List(n) { nextUid++ }
        override fun shuffleOrder(): IntArray = order.toIntArray()

        override fun setShuffleOrder(order: IntArray) {
            this.order = ArrayList(order.toList())
            emit(timelineChanged)
        }

        override fun moveItem(from: Int, to: Int) {
            ids.add(to, ids.removeAt(from))
            serials.add(to, serials.removeAt(from))
            auto.add(to, auto.removeAt(from))
            uids.add(to, uids.removeAt(from))
            current = when {
                current == from -> to
                current in (from + 1)..to -> current - 1
                current in to until from -> current + 1
                else -> current
            }
            orderRemove(from)
            orderInsert(to, 1)
            emit(timelineChanged)
        }

        override fun insertTagged(at: Int?, items: List<String>, serials: List<Long>) {
            val pos = at ?: ids.size
            ids.addAll(pos, items)
            this.serials.addAll(pos, serials)
            auto.addAll(pos, items.map { false })
            uids.addAll(pos, newUids(items.size))
            orderInsert(pos, items.size)
            if (current < 0) {
                current = 0
                emit(timelineChanged, transition)
                return
            }
            if (pos <= current) current += items.size
            emit(timelineChanged)
        }

        override fun itemAt(index: Int) = ids[index]
        override fun idAt(index: Int) = ids[index]
        override fun isAutoAt(index: Int) = auto[index]

        override fun setItems(items: List<String>, serials: List<Long>, start: Int, positionMs: Long, auto: List<Boolean>) {
            ids.clear()
            this.serials.clear()
            this.auto.clear()
            uids.clear()
            uids.addAll(newUids(items.size))
            ids.addAll(items)
            this.serials.addAll(serials)
            items.indices.forEach { this.auto.add(auto.getOrElse(it) { false }) }
            order = ArrayList((items.indices).toList().shuffled(rnd))
            current = if (items.isEmpty()) -1 else start.coerceIn(0, items.size - 1)
            emit(timelineChanged, transition)
        }

        override fun insertAuto(at: Int?, items: List<String>) {
            val pos = at ?: ids.size
            ids.addAll(pos, items)
            serials.addAll(pos, items.map { 0L })
            auto.addAll(pos, items.map { true })
            uids.addAll(pos, newUids(items.size))
            orderInsert(pos, items.size)
            if (current < 0) {
                current = 0
                emit(timelineChanged, transition)
                return
            }
            if (pos <= current) current += items.size
            emit(timelineChanged)
        }

        override fun removeAt(index: Int) = remove(index)

        /**
         * Media3's replaceMediaItem with another source: it adds the item after the old one and
         * removes the old one (ExoPlayerImpl.replaceMediaItems). The item keeps its index and uid
         * (buildUpon keeps the extras), not its place in the shuffle order, and if it was playing,
         * playback moves on to what comes after it in the play order with the new item in it:
         * the new item itself in list order, anything with shuffle on.
         */
        override fun replaceAt(index: Int, item: String) {
            require(index in ids.indices)
            val playing = index == current
            ids.add(index + 1, item)
            serials.add(index + 1, serials[index])
            auto.add(index + 1, auto[index])
            uids.add(index + 1, uids[index])
            orderInsert(index + 1, 1)
            if (current > index) current++
            // The removed current one's successor, in the play order with the new item in it.
            var next = if (playing) nextIndex(current, "off") else -1
            if (next > index) next--
            if (!playing && current > index) current--
            ids.removeAt(index)
            serials.removeAt(index)
            auto.removeAt(index)
            uids.removeAt(index)
            orderRemove(index)
            if (playing) current = if (next >= 0) next else index.coerceAtMost(ids.size - 1)
            if (playing && current != index) emit(timelineChanged, transition) else emit(timelineChanged)
        }

        // ---- ExoPlayer shuffle order bookkeeping (DefaultShuffleOrder) ----
        private fun orderInsert(at: Int, n: Int) {
            for (k in order.indices) if (order[k] >= at) order[k] += n
            for (i in at until at + n) order.add(rnd.nextInt(order.size + 1), i)
        }

        private fun orderRemove(index: Int) {
            order.remove(index)
            for (k in order.indices) if (order[k] > index) order[k] -= 1
        }

        // ---- player operations ----
        override fun seekTo(index: Int) {
            require(index in ids.indices)
            if (index == current) return
            current = index
            ended = false
            emit(transition)
        }

        private fun playOrder(): List<Int> = if (shuffle) order else ids.indices.toList()

        private fun nextIndex(i: Int, rep: String): Int {
            val seq = playOrder()
            val pos = seq.indexOf(i)
            return when {
                pos + 1 < seq.size -> seq[pos + 1]
                rep == "all" && seq.isNotEmpty() -> seq[0]
                else -> -1
            }
        }

        private fun previousIndex(i: Int, rep: String): Int {
            val seq = playOrder()
            val pos = seq.indexOf(i)
            return when {
                pos > 0 -> seq[pos - 1]
                rep == "all" && seq.isNotEmpty() -> seq.last()
                else -> -1
            }
        }

        /** User navigation treats repeat-one as off (Player.seekToNext / seekToPrevious). */
        private val navRepeat get() = if (repeat == "one") "off" else repeat

        /** JukePlayerPlugin.skipToNext: Media3's (repeat one as off). */
        fun next() {
            val n = nextIndex(current, navRepeat)
            if (n >= 0) seekTo(n)
        }

        fun nextAuto() {
            if (repeat == "one") {
                emit(transition) // MEDIA_ITEM_TRANSITION_REASON_REPEAT
                return
            }
            val n = nextIndex(current, repeat)
            if (n < 0) {
                ended = true
                return
            }
            current = n
            emit(transition)
        }

        fun prev(positionMs: Long) {
            val p = previousIndex(current, navRepeat)
            if (p >= 0 && positionMs <= 3000L) seekTo(p) // else: restart the current track
        }

        fun remove(index: Int) {
            require(index in ids.indices)
            ids.removeAt(index)
            serials.removeAt(index)
            auto.removeAt(index)
            uids.removeAt(index)
            orderRemove(index)
            val changed = index == current
            if (index < current) current--
            if (current >= ids.size) current = ids.size - 1
            if (changed) emit(timelineChanged, transition) else emit(timelineChanged)
        }

        fun toggleShuffle(on: Boolean) {
            if (on == shuffle) return
            shuffle = on
            emit({ queue.onShuffleModeChanged(on) })
        }

        /** What played, oldest first: StateEncoder's walk back from the current item (repeat off), heard ones only. */
        fun played(): List<String> {
            if (current < 0) return emptyList()
            val seq = playOrder()
            return seq.subList(0, seq.indexOf(current)).filter { uids[it] in queue.heardUids }.map { ids[it] }
        }

        /** Same walk as StateEncoder (to the end of the play order, whatever the repeat mode). */
        fun upNext(): List<String> {
            val out = ArrayList<String>()
            if (current < 0) return out
            var i = nextIndex(current, "off")
            while (i >= 0 && i != current && out.size < 50) {
                out.add(ids[i])
                i = nextIndex(i, "off")
            }
            return out
        }
    }
}
