package io.github.iamandelib.cyberjuke.playback

import io.github.iamandelib.cyberjuke.yt.YtMusic
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The saved session (what the app reopens on after a restart): codec, window and validation. */
class LastSessionTest {

    private fun yt(i: Int) = "video${i.toString().padStart(6, '0')}" // 11 characters

    private fun entry(i: Int, auto: Boolean = false, queued: Boolean = false) = LastSession.Entry(
        id = "t$i", ytId = yt(i), title = "Title $i", artist = "Artist $i",
        artworkUrl = "https://i.ytimg.com/vi/${yt(i)}/hqdefault.jpg", by = "poster$i", postUrl = null, auto = auto, queued = queued,
    )

    /** [n] songs in play order, the last one autoplay's; shuffled when [original] is given. */
    private fun session(n: Int, index: Int, original: IntArray? = null) = LastSession.of(
        (0 until n).map { entry(it, auto = it == n - 1) },
        index, 61_000L, 200_000L, shuffle = original != null, original = original, repeat = 1,
        context = PlayContext("Liked", "list"), seedId = "t0",
    )!!

    /** PlaybackService.restoreLastSession: repeat, the shuffle flag (not as a press), then the queue. */
    private fun restore(s: LastSession): QueueRulesTest.Rig {
        val r = QueueRulesTest.Rig(1L)
        r.player.setRepeatMode(s.repeat)
        r.restoring = true
        r.player.setShuffleMode(s.shuffle)
        r.restoring = false
        r.queue.restoreSession(s.entries.map { it.id }, s.entries.map { it.kind }, s.index, s.positionMs, s.shuffle, s.original)
        r.assertInStep("restored")
        return r
    }

    private val QueueRulesTest.Rig.playing get() = player.ids[player.current]

    /** A file as 1.4.0 wrote it: [kinds] ("q", "l", "a") in list order, current at list index [index]. */
    private fun v1File(kinds: List<String>, index: Int, shuffle: Boolean, order: IntArray?, offset: Int = 0, mode: String = "list", repeat: Int = 0) = JSONObject().apply {
        put("v", 1)
        put("tracks", JSONArray(kinds.mapIndexed { i, k -> entry(i).toNativeTrack().put("k", k).put("h", i <= index) }))
        put("index", index)
        put("positionMs", 61_000L)
        put("durationMs", 200_000L)
        put("shuffle", shuffle)
        order?.let { put("order", JSONArray(it.toList())) }
        put("repeat", repeat)
        put("label", "Liked")
        put("mode", mode)
        put("seedId", "t0")
        put("savedAtMs", 1_000L)
        put("offset", offset)
    }.toString()

    @Test
    fun theListsKeyComesBackSoARecreatedPageKnowsItsList() {
        val s = LastSession.of(listOf(entry(0, auto = false)), 0, 0L, 0L, shuffle = false, original = null, repeat = 0,
            context = PlayContext("Title radio", "song", "radio:Home · Latest"), seedId = "t0")!!
        assertEquals(PlayContext("Title radio", "song", "radio:Home · Latest"), LastSession.decode(s.encode())!!.context)
    }

    @Test
    fun aV2RoundTripKeepsThePlayOrderAndTheListOrder() {
        // Play order t0..t5 (t5 autoplay's), t2 playing; the list order t2, t4, t0, t1, t5, t3.
        val s = session(6, 2, intArrayOf(2, 4, 0, 1, 5, 3))
        val o = JSONObject(s.encode())
        assertEquals(2, o.getInt("v"))
        val back = LastSession.decode(s.encode())!!
        assertEquals(s, back)
        assertEquals((0 until 6).map { "t$it" }, back.entries.map { it.id })
        assertArrayEquals(intArrayOf(2, 4, 0, 1, 5, 3), back.original)
        assertEquals(listOf(false, false, false, false, false, true), back.entries.map { it.auto })
        assertEquals(PlayContext("Liked", "list"), back.context)
        // Restored: the play order on the player; shuffle off, the list order, the same song playing.
        val r = restore(back)
        assertEquals((0 until 6).map { "t$it" }, r.player.ids)
        assertEquals("t2", r.playing)
        r.player.setShuffleMode(false)
        assertEquals(listOf("t2", "t4", "t0", "t1", "t5", "t3"), r.player.ids)
        assertEquals("t2", r.playing)
        r.assertInStep("shuffle off")
        // Unshuffled, there is no list order to keep: the play order is it.
        val plain = LastSession.decode(session(3, 1).encode())!!
        assertEquals(false, plain.shuffle)
        assertNull(plain.original)
    }

    @Test
    fun aFileFrom140Restores() {
        // 1.4.0: list order t0 (l), t1 (q), t2 (a); play order 2, 0, 1 with t0 playing.
        val s = LastSession.decode(v1File(listOf("l", "q", "a"), index = 0, shuffle = true, order = intArrayOf(2, 0, 1)))!!
        assertEquals(listOf("t2", "t0", "t1"), s.entries.map { it.id })
        assertEquals("t0", s.entries[s.index].id)
        assertEquals(true, s.shuffle)
        // The list order, as indices into the play order.
        assertArrayEquals(intArrayOf(1, 2, 0), s.original)
        // Queued by you stays queued (QB7), the list songs are list songs, autoplay's stays autoplay's.
        assertEquals(listOf(true, false, false), s.entries.map { it.auto })
        assertEquals(listOf(false, false, true), s.entries.map { it.queued })
        assertEquals(61_000L, s.positionMs)
        assertEquals(PlayContext("Liked", "list"), s.context)
        assertEquals("t0", s.seedId)
        // On the player: t0 playing, paused at its spot; shuffle off goes back to the list order.
        val r = restore(s)
        assertEquals(listOf("t2", "t0", "t1"), r.player.ids)
        assertEquals("t0", r.playing)
        assertEquals(listOf(MusicQueue.Kind.AUTO, MusicQueue.Kind.LIST, MusicQueue.Kind.QUEUED), r.player.kinds)
        r.player.setShuffleMode(false)
        assertEquals(listOf("t0", "t1", "t2"), r.player.ids)
        assertEquals("t0", r.playing)
        r.assertInStep("shuffle off")
    }

    @Test
    fun aSongsRadioComesBackAsOne() {
        // D28: its mode says Autoplay decides whether it keeps going; its songs are list songs, as any endless queue's.
        val o = JSONObject(session(3, 0).encode()).put("mode", "song").put("label", "Search")
        val s = LastSession.decode(o.toString())!!
        assertEquals(PlayContext("Search", "song"), s.context)
        assertEquals(listOf(false, false, false), s.entries.map { it.auto })
    }

    @Test
    fun aRadioFileFrom140ComesBackAsTheRadiosOwnSongs() {
        // 1.4.0 tagged a radio's songs autoplay's; an endless queue has none (S2), so Undo brings one back.
        val s = LastSession.decode(v1File(listOf("l", "a", "a"), index = 0, shuffle = false, order = null, mode = "radio"))!!
        assertEquals(listOf(false, false, false), s.entries.map { it.auto })
        val r = restore(s)
        val token = r.queue.remove(1)
        assertEquals(listOf("t0", "t2"), r.player.ids)
        assertTrue(r.queue.restore(token, autoplay = false))
        assertEquals(listOf("t0", "t1", "t2"), r.player.ids)
        r.assertInStep("undone")
    }

    @Test
    fun aListFileFrom140UnderRepeatAllComesBackWithoutItsSuggestions() {
        // R2 on the restored queue: repeat all loops the list, not 1.4.0's suggestions after it.
        val s = LastSession.decode(v1File(listOf("l", "l", "a", "a"), index = 0, shuffle = false, order = null, repeat = 2))!!
        val r = restore(s)
        assertEquals(listOf("t0", "t1"), r.player.ids)
        assertEquals("t0", r.playing)
    }

    @Test
    fun aFileFrom140KeepsTheNewerPositionOfItsTrack() {
        // 1.4.0 saved where it was by list index: t1 (play index 2), later than the list.
        val pref = LastSession.positionPref(1, "t1", 42_000L, 190_000L, savedAtMs = 2_000L)
        val s = LastSession.decode(v1File(listOf("l", "l", "l"), index = 0, shuffle = true, order = intArrayOf(2, 0, 1)), pref)!!
        assertEquals(2, s.index)
        assertEquals("t1", s.entries[s.index].id)
        assertEquals(42_000L, s.positionMs)
        // In a window of a long list, by its index in the whole list.
        val windowed = LastSession.decode(v1File(listOf("l", "l", "l"), 0, true, intArrayOf(2, 0, 1), offset = 400), LastSession.positionPref(401, "t1", 42_000L, 0L, 2_000L))!!
        assertEquals("t1", windowed.entries[windowed.index].id)
    }

    @Test
    fun aFileFrom140WithoutShuffleRestoresInListOrder() {
        // 1.4.0 wrote the player's shuffle order even with shuffle off: it is not the play order then.
        val s = LastSession.decode(v1File(listOf("l", "q", "l", "a"), index = 1, shuffle = false, order = intArrayOf(3, 1, 0, 2)))!!
        assertEquals(listOf("t0", "t1", "t2", "t3"), s.entries.map { it.id })
        assertEquals(1, s.index)
        assertEquals(false, s.shuffle)
        assertNull(s.original)
        assertEquals(listOf(false, false, false, true), s.entries.map { it.auto })
        val r = restore(s)
        assertEquals(listOf("t0", "t1", "t2", "t3"), r.player.ids)
        assertEquals("t1", r.playing)
    }

    @Test
    fun anAlbumTrackKeepsItsAlbum() {
        // Crossfade's same-album rule reads the album back after a restart; a track without one has none.
        val s = LastSession.of(listOf(entry(0).copy(album = "Blue Lines"), entry(1)), 0, 0L, 0L, false, null, 0, null, null)!!
        val back = LastSession.decode(s.encode())!!
        assertEquals(listOf("Blue Lines", null), back.entries.map { it.album })
        assertEquals("Blue Lines", back.entries[0].toNativeTrack().getString("album"))
        assertEquals(false, back.entries[1].toNativeTrack().has("album"))
        // An album that isn't a string is no album.
        val odd = JSONObject(s.encode())
        odd.getJSONArray("tracks").getJSONObject(0).put("album", 7)
        assertNull(LastSession.decode(odd.toString())!!.entries[0].album)
    }

    @Test
    fun aGlobalSongKeepsItsArtists() {
        // Its artist page opens by channel after a restart too; a track without them has none.
        val credits = listOf(YtMusic.Credit("Bill Withers", "UCDjpW6k2Sfg_FTr1toLvffQ"), YtMusic.Credit("Grover Washington, Jr.", "UCsN1HTruhFfXcSMGMsBmX_w"))
        val s = LastSession.of(listOf(entry(0).copy(artists = credits), entry(1)), 0, 0L, 0L, false, null, 0, null, null)!!
        val back = LastSession.decode(s.encode())!!
        assertEquals(listOf(credits, emptyList()), back.entries.map { it.artists })
        assertEquals("Grover Washington, Jr.", back.entries[0].toNativeTrack().getJSONArray("artists").getJSONObject(1).getString("name"))
        assertEquals(false, back.entries[1].toNativeTrack().has("artists"))
    }

    @Test
    fun aMembersOnlyTrackStaysMembersOnly() {
        val s = LastSession.of(listOf(entry(0).copy(membersOnly = true), entry(1)), 0, 0L, 0L, false, null, 0, null, null)!!
        val back = LastSession.decode(s.encode())!!
        assertEquals(listOf(true, false), back.entries.map { it.membersOnly })
        assertEquals(true, back.entries[0].toNativeTrack().optBoolean("membersOnly"))
        assertEquals(false, back.entries[1].toNativeTrack().has("membersOnly"))
    }

    @Test
    fun aListThatLostAMembersOnlySongIsKnownByIt() {
        fun of(vararg e: LastSession.Entry) = LastSession.of(e.toList(), 0, 0L, 0L, false, null, 0, null, null)!!
        val members = entry(0).copy(membersOnly = true)
        // Signed out: the one on a full phone's disk still has it, and goes.
        assertTrue(of(entry(1)).dropsMembersOnly(of(members, entry(1))))
        // Still there, or a song that was anyone's: the old one may stay.
        assertFalse(of(members, entry(1)).dropsMembersOnly(of(members)))
        assertFalse(of(entry(1)).dropsMembersOnly(of(entry(0), entry(1))))
    }

    @Test
    fun aTrackKeepsItsGenreAndNsfwMark() {
        // Resumed from a headset, the app reopens on it with no list of its own: Recently played must still hide an
        // NSFW song, and a like keeps the genre.
        val s = LastSession.of(listOf(entry(0).copy(genre = "metal", nsfw = true), entry(1)), 0, 0L, 0L, false, null, 0, null, null)!!
        val back = LastSession.decode(s.encode())!!
        assertEquals(s, back)
        val (marked, plain) = back.entries.map { it.toNativeTrack() }
        assertEquals("metal", marked.getString("genre"))
        assertEquals(true, marked.getBoolean("nsfw"))
        assertEquals(listOf(false, false), listOf(plain.has("genre"), plain.has("nsfw")))
    }

    @Test
    fun aJukeboxMp3ComesBackAsAnMp3() {
        // An MP3 has no video id: the session keeps its latex.gg link instead (it used to be
        // dropped whole, the moment one MP3 was in the list).
        val link = "https://latex.gg/share/IZq8cMcx.mp3"
        val mp3 = entry(1).copy(ytId = "", mp3 = link, artworkUrl = "https://bunker.cyberspace.online/uploads/jukebox/x/1.jpg")
        val s = LastSession.of(listOf(entry(0), mp3), 1, 5_000L, 0L, false, null, 0, null, null)!!
        val back = LastSession.decode(s.encode())!!
        assertEquals(s, back)
        assertEquals(listOf(null, link), back.entries.map { it.mp3 })
        val track = back.entries[1].toNativeTrack()
        assertEquals(link, track.getString("mp3"))
        assertEquals("", track.getString("ytId"))
        assertEquals(false, back.entries[0].toNativeTrack().has("mp3"))
        // Only a latex.gg share link: anything else in its place drops the session.
        for (bad in listOf("https://evil.example/x.mp3", "file:///sdcard/x.mp3", "")) {
            val o = JSONObject(s.encode())
            o.getJSONArray("tracks").getJSONObject(1).put("mp3", bad)
            assertNull(bad, LastSession.decode(o.toString()))
        }
        // A video id wins over a stray link: the entry is the video's.
        val both = JSONObject(s.encode())
        both.getJSONArray("tracks").getJSONObject(0).put("mp3", link)
        assertNull(LastSession.decode(both.toString())!!.entries[0].mp3)
    }

    @Test
    fun aQueuedPlaylistComesBackWholeWithItsList() {
        // 1.8.5: a playlist queued while it plays is there twice, its queued copies and the list (roadmap P8).
        val s = LastSession.of((0 until 600).map { entry(it, queued = it < 300) }, 0, 0L, 0L, false, null, 0, null, null)!!
        val back = LastSession.decode(s.encode())!!
        assertEquals((0 until 600).map { "t$it" }, back.entries.map { it.id })
        assertEquals(300, back.entries.count { it.queued })
    }

    @Test
    fun theWindowOfALongListMapsTheListOrderIntoIt() {
        val max = LastSession.MAX_ENTRIES
        val n = max + 1000
        val at = 700
        val original = IntArray(n) { n - 1 - it }
        val s = session(n, at, original)
        assertEquals(max, s.entries.size)
        // 100 before the current one, the rest after it.
        assertEquals("t${at - 100}", s.entries.first().id)
        assertEquals(100, s.index)
        assertEquals("t$at", s.entries[s.index].id)
        // The list order keeps the window's tracks, in its order, renumbered.
        assertEquals(max, s.original!!.size)
        assertEquals(max - 1, s.original[0])
        assertEquals(0, s.original.last())
        // It comes back as written, and shuffle off on the player is that order.
        val r = restore(LastSession.decode(s.encode())!!)
        r.player.setShuffleMode(false)
        assertEquals((at - 100 + max - 1 downTo at - 100).map { "t$it" }, r.player.ids)
        assertEquals("t$at", r.playing)
        // Near the start, the window starts at 0.
        assertEquals("t0", session(n, 30).entries.first().id)
        assertEquals(30, session(n, 30).index)
    }

    @Test
    fun aNewerPositionAppliesOnlyToTheTrackItWasFor() {
        val s = session(4, 1)
        val moved = s.withPosition(2, "t2", 5_000L, 180_000L)
        assertEquals(2, moved.index)
        assertEquals(5_000L, moved.positionMs)
        assertEquals(180_000L, moved.durationMs)
        // Same track, length not known yet: the saved one stays.
        assertEquals(200_000L, s.withPosition(1, "t1", 9_000L, 0L).durationMs)
        // A different track at that index (the list changed since): ignored.
        assertEquals(s, s.withPosition(2, "t9", 5_000L, 0L))
        assertEquals(s, s.withPosition(99, "t2", 5_000L, 0L))
    }

    @Test
    fun aPositionInALongListAppliesToTheTrackInTheWindow() {
        // The player saves its index in the whole list; the file keeps a window of it.
        val n = LastSession.MAX_ENTRIES + 500
        val at = LastSession.MAX_ENTRIES + 101
        val s = LastSession.decode(session(n, at - 1).copy(savedAtMs = 1_000L).encode())!!
        val pref = LastSession.positionPref(at, "t$at", 42_000L, 190_000L, savedAtMs = 2_000L)
        val back = s.withPositionPref(pref)
        assertEquals("t$at", back.entries[back.index].id)
        assertEquals(42_000L, back.positionMs)
        // Near the start (no offset), the same.
        val start = session(n, 3).copy(savedAtMs = 1_000L)
        assertEquals(4, start.withPositionPref(LastSession.positionPref(4, "t4", 1_000L, 0L, 2_000L)).index)
    }

    @Test
    fun onlyAPositionSavedNoEarlierThanTheListApplies() {
        val s = session(4, 1).copy(savedAtMs = 1_000L)
        // Saved later, same track: applies.
        val later = LastSession.positionPref(2, "t2", 42_000L, 190_000L, savedAtMs = 2_000L)
        assertEquals(2, s.withPositionPref(later).index)
        assertEquals(42_000L, s.withPositionPref(later).positionMs)
        // Saved before this list was (an earlier play of the same list): the list's position wins.
        val earlier = LastSession.positionPref(2, "t2", 42_000L, 190_000L, savedAtMs = 999L)
        assertEquals(s, s.withPositionPref(earlier))
        // Missing, malformed, or the old four-field format: ignored.
        assertEquals(s, s.withPositionPref(null))
        assertEquals(s, s.withPositionPref("2|42000|190000|t2"))
        assertEquals(s, s.withPositionPref("x|42000|190000|2000|t2"))
        // An id with the separator in it still matches.
        val odd = LastSession.of(listOf(entry(0).copy(id = "a|b")), 0, 0L, 0L, false, null, 0, null, null, savedAtMs = 5L)!!
        assertEquals(7_000L, odd.withPositionPref(LastSession.positionPref(0, "a|b", 7_000L, 0L, 6L)).positionMs)
        // The save time round-trips.
        assertEquals(1_000L, LastSession.decode(s.encode())!!.savedAtMs)
    }

    @Test
    fun anythingBrokenIsDroppedNotHalfRestored() {
        val good = JSONObject(session(3, 0).encode())
        assertNull(LastSession.decode("not json"))
        assertNull(LastSession.decode("{}"))
        assertNull(LastSession.decode(JSONObject(good.toString()).put("v", 3).toString()))
        assertNull(LastSession.decode(JSONObject(good.toString()).put("index", 3).toString()))
        val badTrack = JSONObject(good.toString())
        badTrack.getJSONArray("tracks").getJSONObject(1).put("ytId", "https://evil")
        assertNull(LastSession.decode(badTrack.toString()))
        val noId = JSONObject(good.toString())
        noId.getJSONArray("tracks").getJSONObject(0).remove("id")
        assertNull(LastSession.decode(noId.toString()))
        // A list order that doesn't fit is just left out.
        val badOrder = JSONObject(good.toString()).put("shuffle", true).put("original", JSONArray(listOf(0, 0, 1)))
        assertNull(LastSession.decode(badOrder.toString())!!.original)
        // So is a 1.4.0 shuffle order that doesn't: it comes back in its list order, at its list index.
        val badV1 = LastSession.decode(v1File(listOf("l", "l", "l"), index = 1, shuffle = true, order = intArrayOf(0, 0, 1)))!!
        assertEquals(listOf("t0", "t1", "t2"), badV1.entries.map { it.id })
        assertEquals(1, badV1.index)
        assertNull(badV1.original)
        // A track only this build may play (the CI tone in debug builds).
        val tone = JSONObject(good.toString())
        tone.getJSONArray("tracks").getJSONObject(0).put("ytId", "ci-tone")
        assertNull(LastSession.decode(tone.toString()))
        assertEquals("ci-tone", LastSession.decode(tone.toString()) { it == "ci-tone" || SessionPolicy.isValidYtId(it) }!!.entries[0].ytId)
    }

    @Test
    fun nothingToSaveForAnEmptyList() {
        assertNull(LastSession.of(emptyList(), 0, 0L, 0L, false, null, 0, null, null))
    }

    @Test
    fun theQueueComesBackWithItsAutoplaySongs() {
        val s = LastSession.of(
            listOf("a", "b", "c", "s1", "s2").mapIndexed { i, id -> entry(i, auto = i >= 3).copy(id = id) },
            1, 61_000L, 0L, false, null, 0, null, null,
        )!!
        val r = restore(LastSession.decode(s.encode())!!)
        assertEquals(listOf("a", "b", "c", "s1", "s2"), r.player.ids)
        assertEquals("b", r.playing)
        assertEquals(listOf(false, false, false, true, true), r.player.kinds.map { it == MusicQueue.Kind.AUTO })
        // A new list replaces it all (S1).
        r.setList(listOf("x", "y"), 0)
        assertEquals(listOf("x", "y"), r.player.ids)
        r.assertInStep()
    }

    @Test
    fun theQueuedSongsComeBackQueuedAndAFileWithoutThemStillRestores() {
        // QB7: b playing, t2 and t3 queued by the user.
        val s = LastSession.of((0 until 5).map { entry(it, queued = it in 2..3) }, 1, 61_000L, 0L, false, null, 0, null, null)!!
        val o = JSONObject(s.encode())
        assertEquals(true, o.getJSONArray("tracks").getJSONObject(2).getBoolean("queued"))
        assertEquals(false, o.getJSONArray("tracks").getJSONObject(1).has("queued"))
        val back = LastSession.decode(s.encode())!!
        assertEquals(s, back)
        val r = restore(back)
        assertEquals(listOf(false, false, true, true, false), r.player.kinds.map { it == MusicQueue.Kind.QUEUED })
        // A file saved before Queued by you came back has no "queued": it restores with nothing queued.
        val tracks = o.getJSONArray("tracks")
        for (i in 0 until tracks.length()) tracks.getJSONObject(i).remove("queued")
        assertEquals(List(5) { false }, LastSession.decode(o.toString())!!.entries.map { it.queued })
    }

    @Test
    fun aPlayedQueuedSongComesBackPlayedOnceAndAFileWithoutItStillRestores() {
        // QB4, QB7: under repeat all t2 plays, queued and played.
        val o = JSONObject(LastSession.of((0 until 4).map { entry(it) }, 2, 61_000L, 0L, false, null, 2, null, null)!!.encode())
        o.getJSONArray("tracks").getJSONObject(2).put("once", true)
        val back = LastSession.decode(o.toString())!!
        val tracks = JSONObject(back.encode()).getJSONArray("tracks")
        assertEquals(listOf(false, false, true, false), (0 until 4).map { tracks.getJSONObject(it).optBoolean("once", false) })
        // Back on the player it still plays once: it leaves the queue as the next song begins.
        val r = restore(back)
        assertEquals(MusicQueue.Kind.ONCE, r.player.kinds[2])
        r.player.next()
        assertEquals("t3", r.playing)
        assertEquals(listOf("t0", "t1", "t3"), r.player.ids)
        // A file saved before it has no "once": the song is a list song, as then.
        o.getJSONArray("tracks").getJSONObject(2).remove("once")
        assertEquals(List(4) { MusicQueue.Kind.LIST }, LastSession.decode(o.toString())!!.entries.map { it.kind })
    }

    @Test
    fun aFileThatSaysWhichSongsWereHeardStillRestoresAndTheFlagsAreDropped() {
        // Saved while Played showed only the songs heard (D25, since removed): the flags are ignored, and not written again.
        val s = LastSession.of((0 until 4).map { entry(it) }, 2, 61_000L, 0L, false, null, 0, null, null)!!
        val o = JSONObject(s.encode()).put("heard", true)
        for (i in 0..2) o.getJSONArray("tracks").getJSONObject(i).put("heard", true)
        val back = LastSession.decode(o.toString())!!
        assertEquals(s, back)
        assertEquals(false, back.encode().contains("heard"))
        assertEquals("t2", restore(back).playing)
    }

    @Test
    fun aLocalSongComesBackByItsIdOnly() {
        val local = entry(1).copy(id = "loc:0123456789abcdef", ytId = "", artworkUrl = null, local = true)
        val s = LastSession.of(listOf(entry(0), local), 1, 5_000L, 0L, false, null, 0, null, null)!!
        val back = LastSession.decode(s.encode())!!
        assertEquals(s, back)
        val track = back.entries[1].toNativeTrack()
        assertEquals(true, track.getBoolean("local"))
        assertEquals("", track.getString("ytId"))
        assertEquals(false, track.has("mp3"))
        assertEquals(false, back.entries[0].toNativeTrack().has("local"))
        // A local entry with an id that isn't a local song's drops the session.
        val o = JSONObject(s.encode())
        o.getJSONArray("tracks").getJSONObject(1).put("id", "t1")
        assertNull(LastSession.decode(o.toString()))
    }
}
