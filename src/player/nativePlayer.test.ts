import type { Signal } from '@preact/signals';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '../data/model';

vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }));

/** The fake JukePlayer plugin: listeners in the order added, every command a mock. */
const fake = vi.hoisted(() => {
  const listeners = new Map<string, (e: unknown) => void>();
  const order: string[] = [];
  const ok = () => Promise.resolve();
  const cmd = () => vi.fn((_o?: any): Promise<void> => Promise.resolve());
  return {
    listeners,
    order,
    plugin: {
      addListener: (ev: string, cb: (e: unknown) => void) => {
        listeners.set(ev, cb);
        order.push(ev);
        return Promise.resolve({ remove: ok });
      },
      getState: vi.fn((): Promise<unknown> => new Promise(() => {})),
      setQueue: cmd(),
      skipToIndex: cmd(),
      clearQueued: vi.fn((): Promise<unknown> => Promise.resolve({ removal: 1 })),
      removeItem: vi.fn((_o?: any): Promise<unknown> => Promise.resolve({ removal: 1 })),
      moveItem: cmd(),
      restore: cmd(),
      removeIds: cmd(),
      addToQueue: cmd(),
      addAutoplay: cmd(),
      play: cmd(),
      pause: cmd(),
      setShuffle: cmd(),
      setRepeat: cmd(),
      setSleepTimer: cmd(),
    },
  };
});

vi.mock('./native', async (orig) => ({ ...(await orig<object>()), JukePlayer: fake.plugin }));
vi.mock('./autoplay', async () => {
  const { signal: sig } = await import('@preact/signals');
  return { autoplayFilling: sig(false) };
});
vi.mock('../stores/catalog', async () => {
  const { signal: sig } = await import('@preact/signals');
  return { catalog: { all: sig<Track[]>([]) } };
});

const { NativePlayer, bridgeWindow, namedTrack, toNative } = await import('./nativePlayer');
const { catalog } = await import('../stores/catalog');
const lib = await import('../stores/library');
const { BRIDGE_MAX_ITEMS, BRIDGE_MAX_STRING } = await import('./native');
const { UP_NEXT_MAX } = await import('../core/guards');
const { toasts } = await import('../stores/toast');
const autoplayFilling = (await import('./autoplay')).autoplayFilling as Signal<boolean>;

const tr = (id: string, extra: Partial<Track> = {}): Track => ({
  id,
  ytId: (id + '___________').slice(0, 11),
  title: 'Title ' + id,
  artist: 'X',
  genre: '',
  by: '',
  postTitle: '',
  postUrl: '',
  createdAt: '',
  nsfw: false,
  artworkUrl: '',
  ...extra,
});

/** A state event; every queue entry a list song unless `queueKinds` says otherwise. */
function state(p: Record<string, unknown> = {}) {
  const ids = p.queueIds;
  return {
    isPlaying: true,
    index: 0,
    trackId: 'A',
    positionMs: 0,
    durationMs: 1000,
    shuffle: false,
    repeat: 'off',
    context: null,
    seedId: 'A',
    queueKinds: 'l'.repeat(Array.isArray(ids) ? ids.length : 0),
    ...p,
  };
}

const emit = (ev: string, e: unknown) => fake.listeners.get(ev)!(e);
const flush = () => new Promise((r) => setTimeout(r, 0));
const rows = (p: InstanceType<typeof NativePlayer>) => p.state.value.upNext.map((u) => [u.track.id, u.index]);

beforeEach(() => {
  fake.listeners.clear();
  fake.order.length = 0;
  vi.clearAllMocks();
  fake.plugin.getState.mockImplementation(() => new Promise(() => {}));
  lib.allLikes.value = [];
  lib.allPlays.value = [];
  (catalog.all as Signal<Track[]>).value = [];
  toasts.value = [];
});

describe('NativePlayer: Add to queue', () => {
  it('goes to its bridge command; with nothing playing, it starts a list of those songs (Q3)', async () => {
    const p = new NativePlayer();
    emit('state', state({ queueIds: ['A'], upNextIds: [], upNextKinds: '' }));
    await p.addToQueue([tr('C')]);
    expect(fake.plugin.addToQueue).toHaveBeenCalledWith({ tracks: [toNative(tr('C'))] });
    const empty = new NativePlayer();
    emit('state', state({ isPlaying: false, index: -1, trackId: null, seedId: null, queueIds: [], upNextIds: [], upNextKinds: '' }));
    await empty.addToQueue([tr('D'), tr('E')]);
    expect(fake.plugin.setQueue).toHaveBeenCalledWith(expect.objectContaining({ tracks: [toNative(tr('D')), toNative(tr('E'))], startIndex: 0 }));
    expect(fake.plugin.addToQueue).toHaveBeenCalledTimes(1);
  });

  it("before native's first state, it goes to native, which knows whether its queue (a restored session) is empty", async () => {
    const p = new NativePlayer();
    await p.addToQueue([tr('C')]);
    expect(fake.plugin.addToQueue).toHaveBeenCalledWith({ tracks: [toNative(tr('C'))] });
    expect(fake.plugin.setQueue).not.toHaveBeenCalled();
  });
});

describe('NativePlayer: Up next rows (K1)', () => {
  it('maps rows by the list index native sends, so an added copy of a played track is that copy', async () => {
    const p = new NativePlayer();
    emit('state', state({ index: 2, trackId: 'C', queueIds: ['A', 'B', 'C', 'A', 'D'], upNextIds: ['A', 'D'], upNextKinds: 'll', upNextIndex: [3, 4] }));
    expect(rows(p)).toEqual([
      ['A', 3],
      ['D', 4],
    ]);
    await p.remove(3, 'A');
    expect(fake.plugin.removeItem).toHaveBeenCalledWith({ index: 3, expectId: 'A' });
  });

  it('each row says its kind by the letter native sends: q queued by you (QB6), a autoplay, l a list song', () => {
    const p = new NativePlayer();
    emit('state', state({ queueIds: ['A', 'B', 'C', 'D'], upNextIds: ['B', 'C', 'D'], upNextKinds: 'qla', upNextIndex: [1, 2, 3] }));
    expect(p.state.peek().upNext.map((u) => [u.track.id, u.queued ?? false, u.auto ?? false])).toEqual([
      ['B', true, false],
      ['C', false, false],
      ['D', false, true],
    ]);
  });

  it('without indices (an older native), looks after the current track first, then from the top', () => {
    const p = new NativePlayer();
    emit('state', state({ index: 2, trackId: 'C', queueIds: ['A', 'B', 'C', 'A', 'D'], upNextIds: ['A', 'D'], upNextKinds: 'll' }));
    expect(rows(p)).toEqual([
      ['A', 3],
      ['D', 4],
    ]);
    // Repeat all: the wrap-around rows are before the current one.
    emit('state', state({ index: 1, trackId: 'B', queueIds: ['A', 'B'], upNextIds: ['A'], upNextKinds: 'l', repeat: 'all' }));
    expect(rows(p)).toEqual([['A', 0]]);
  });
});

describe('NativePlayer: after the WebView is recreated (K4)', () => {
  it('listens for tracks before state', () => {
    new NativePlayer();
    expect(fake.order.indexOf('tracks')).toBeLessThan(fake.order.indexOf('state'));
  });

  it('names tracks from the catalog, and again once Liked or the catalog loads', () => {
    const p = new NativePlayer();
    const st = (pos: number, more: Record<string, unknown> = {}) =>
      state({ positionMs: pos, queueIds: ['A', 'B', 'C'], upNextIds: ['B', 'C'], upNextKinds: 'll', upNextIndex: [1, 2], ...more });
    emit('state', st(0));
    expect(p.state.value.current?.title).toBe('Unknown track');
    lib.allLikes.value = [{ track: tr('A') }];
    expect(p.state.value.current?.title).toBe('Title A');
    expect(p.state.value.current?.ytId).toBe(tr('A').ytId);
    (catalog.all as Signal<Track[]>).value = [tr('B'), tr('C')];
    expect(p.state.value.upNext.map((u) => u.track.title)).toEqual(['Title B', 'Title C']);
    // Later ticks keep them.
    emit('state', st(1000, { queueIds: undefined, queueIdsUnchanged: true, queueKinds: 'lll' }));
    expect(p.state.value.upNext[1].track.title).toBe('Title C');
  });

  it('names a song that is only in a playlist, also one read later (signed out there is no catalog)', async () => {
    const { playlists } = await import('../stores/playlists');
    const p = new NativePlayer();
    emit('state', state({ trackId: 'P', queueIds: ['P'], upNextIds: [], upNextKinds: '' }));
    expect(p.state.value.current?.title).toBe('Unknown track');
    playlists.value = [{ id: 'pl', name: 'Mine', created: 1, updated: 1, tracks: [tr('P')] }];
    expect(p.state.value.current?.title).toBe('Title P');
    playlists.value = [];
  });

  it('names Signal Radio tracks from the bundled stations, seed included', async () => {
    const { STATIONS, stationTracks } = await import('./radio');
    const [a, b] = stationTracks(STATIONS[0]);
    const p = new NativePlayer();
    emit(
      'state',
      state({
        trackId: a.id,
        seedId: a.id,
        queueIds: [a.id, b.id, 'sig:nowhere:abcdefghijk'],
        upNextIds: [b.id, 'sig:nowhere:abcdefghijk'],
        upNextKinds: 'la',
        upNextIndex: [1, 2],
      }),
    );
    expect(p.state.value.current).toBe(a);
    expect(p.state.value.current?.source).toBe('signal');
    expect(p.state.value.seed).toBe(a);
    expect(p.state.value.upNext.map((u) => u.track.title)).toEqual([b.title, 'Unknown track']);
  });
  it("keeps the list's key: the playing song tapped in its list opens Now Playing, as before the page was recreated", async () => {
    const p = new NativePlayer();
    await p.playList([tr('A')], 0, { label: 'Title A radio', mode: 'song', key: 'radio:Home · Latest' });
    expect(fake.plugin.setQueue.mock.calls[0][0].context).toEqual({ label: 'Title A radio', mode: 'song', key: 'radio:Home · Latest' });
    const again = new NativePlayer();
    emit('state', state({ queueIds: ['A'], upNextIds: [], upNextKinds: '', context: { label: 'Title A radio', mode: 'song', key: 'radio:Home · Latest' } }));
    expect(again.state.value.context?.key).toBe('radio:Home · Latest');
  });
});

describe('NativePlayer: a session native restored after a restart', () => {
  it('names a track nothing else knows from what native describes, members-only kept; the catalog still wins', () => {
    const p = new NativePlayer();
    emit('tracks', {
      tracks: [
        {
          id: 'M',
          ytId: tr('M').ytId,
          title: 'Members',
          artist: 'Y',
          artworkUrl: '',
          by: 'poster',
          postUrl: 'https://cyberspace.online/post/1',
          membersOnly: true,
        },
        { id: 'B', ytId: tr('B').ytId, title: 'Old title', artist: 'Y', artworkUrl: '' },
      ],
    });
    // Every track known (only from native): the catalog loading still names them in full.
    emit('state', state({ trackId: 'M', queueIds: ['M', 'B'], upNextIds: ['B'], upNextKinds: 'l', upNextIndex: [1] }));
    const m = p.state.value.current!;
    expect([m.title, m.by, m.membersOnly]).toEqual(['Members', 'poster', true]);
    expect(p.state.value.upNext[0].track.title).toBe('Old title');
    (catalog.all as Signal<Track[]>).value = [tr('B')];
    expect(p.state.value.upNext[0].track.title).toBe('Title B');
  });

  it("keeps a restored track's album (a string only), so the same-album rule survives a restart", () => {
    const p = new NativePlayer();
    emit('tracks', {
      tracks: [
        { id: 'M', ytId: tr('M').ytId, title: 'One', artist: 'Y', artworkUrl: '', album: 'Blue Lines' },
        { id: 'B', ytId: tr('B').ytId, title: 'Two', artist: 'Y', artworkUrl: '', album: 7 },
        { id: 'C', ytId: tr('C').ytId, title: 'Three', artist: 'Y', artworkUrl: '' },
      ],
    });
    emit('state', state({ trackId: 'M', queueIds: ['M', 'B', 'C'], upNextIds: ['B', 'C'], upNextKinds: 'll', upNextIndex: [1, 2] }));
    expect(p.state.value.current?.album).toBe('Blue Lines');
    expect(p.state.value.upNext.map((u) => 'album' in u.track)).toEqual([false, false]);
  });

  it("sends a Global song's artists to native, and keeps the ones native describes", () => {
    const artists = [
      { name: 'Bill Withers', channelId: 'UCDjpW6k2Sfg_FTr1toLvffQ' },
      { name: 'Grover Washington, Jr.', channelId: 'UCsN1HTruhFfXcSMGMsBmX_w' },
    ];
    expect(toNative(tr('G', { artists })).artists).toEqual(artists);
    expect('artists' in toNative(tr('A'))).toBe(false);
    const p = new NativePlayer();
    emit('tracks', {
      tracks: [
        {
          id: 'ytm:' + tr('G').ytId,
          ytId: tr('G').ytId,
          title: 'Just the Two of Us',
          artist: 'Bill Withers & Grover Washington, Jr.',
          artworkUrl: '',
          artists: [...artists, { name: 'No channel' }],
        },
        { id: 'ytm:' + tr('H').ytId, ytId: tr('H').ytId, title: 'Other', artist: 'Y', artworkUrl: '' },
      ],
    });
    emit(
      'state',
      state({
        trackId: 'ytm:' + tr('G').ytId,
        queueIds: ['ytm:' + tr('G').ytId, 'ytm:' + tr('H').ytId],
        upNextIds: ['ytm:' + tr('H').ytId],
        upNextKinds: 'a',
        upNextIndex: [1],
      }),
    );
    expect(p.state.value.current?.artists).toEqual(artists);
    expect(p.state.value.upNext[0].track).not.toHaveProperty('artists');
  });

  const LOC = 'loc:0123456789abcdef';

  it('sends a local song to native by its id only (local: true, no link), and names a restored one', async () => {
    const l = tr(LOC, { ytId: '', source: 'local', artworkUrl: '/_local/art/0123456789abcdef.jpg' });
    expect(toNative(l)).toMatchObject({ id: LOC, ytId: '', local: true });
    expect('mp3' in toNative(l)).toBe(false);
    expect('local' in toNative(tr('A'))).toBe(false);
    const p = new NativePlayer();
    await p.playList([tr('A'), l], 1, { label: 'Local', mode: 'list' });
    expect(fake.plugin.setQueue.mock.calls[0][0].tracks.map((t: { id: string; local?: boolean }) => [t.id, t.local])).toEqual([
      ['A', undefined],
      [LOC, true],
    ]);
  });

  it('names a local song native restored after a restart, its cover only as the phone keeps it', () => {
    const p = new NativePlayer();
    emit('tracks', {
      tracks: [
        {
          id: LOC,
          ytId: '',
          local: true,
          title: 'Night Shift',
          artist: 'The Low Hum',
          artworkUrl: '/_local/art/0123456789abcdef.jpg',
          album: 'Basement Weather',
        },
        { id: 'loc:fedcba9876543210', ytId: '', local: true, title: 'Other', artist: 'X', artworkUrl: 'https://evil.example/x.jpg' },
        { id: 'loc:bad', ytId: '', local: true, title: 'Bad', artist: 'X', artworkUrl: '' },
      ],
    });
    emit(
      'state',
      state({ trackId: LOC, queueIds: [LOC, 'loc:fedcba9876543210', 'loc:bad'], upNextIds: ['loc:fedcba9876543210'], upNextKinds: 'l', upNextIndex: [1] }),
    );
    const cur = p.state.value.current!;
    expect([cur.source, cur.title, cur.album, cur.artworkUrl]).toEqual(['local', 'Night Shift', 'Basement Weather', '/_local/art/0123456789abcdef.jpg']);
    expect(p.state.value.upNext[0].track.artworkUrl).toBe('');
    // As the player itself names it, in what was heard with the app closed.
    const own = { id: 'loc:00000000000000aa', ytId: '', local: true, title: 'Own', artist: 'X', artworkUrl: 'cyberjuke://local-art/00000000000000aa' };
    expect(namedTrack(own)?.artworkUrl).toBe('/_local/art/00000000000000aa.jpg');
  });

  const MP3 = 'https://latex.gg/share/IZq8cMcx.mp3';
  const COVER = 'https://bunker.cyberspace.online/uploads/jukebox/u/1.jpg';

  it('sends a Jukebox MP3 to native with its link (no video id), and plays a list that has one', async () => {
    const m = tr('M', { ytId: '', mp3: MP3, artworkUrl: COVER });
    expect(toNative(m)).toMatchObject({ id: 'M', ytId: '', mp3: MP3, artworkUrl: COVER });
    expect('mp3' in toNative(tr('A'))).toBe(false);
    const p = new NativePlayer();
    await p.playList([tr('A'), m], 1, { label: 'Liked', mode: 'list' });
    const call = fake.plugin.setQueue.mock.calls[0][0];
    expect(call.tracks.map((t: { id: string; mp3?: string }) => [t.id, t.mp3])).toEqual([
      ['A', undefined],
      ['M', MP3],
    ]);
    expect(call.startIndex).toBe(1);
  });

  it('a list always starts its first track from its start: no position is sent, 0:00 shows at once', async () => {
    const p = new NativePlayer();
    await p.playList([tr('A'), tr('B')], 1, { label: 'Liked', mode: 'list' });
    expect(fake.plugin.setQueue.mock.calls[0][0]).toMatchObject({ startIndex: 1, playWhenReady: true });
    expect('positionMs' in fake.plugin.setQueue.mock.calls[0][0]).toBe(false);
    expect(p.state.value.positionMs).toBe(0);
  });

  it('clear sends an empty list (L4) and shows nothing loaded at once', async () => {
    const p = new NativePlayer();
    await p.playList([tr('A'), tr('B')], 0, { label: 'Liked', mode: 'list' });
    await p.clear();
    expect(fake.plugin.setQueue.mock.calls[1][0]).toMatchObject({ tracks: [], playWhenReady: false });
    expect(p.state.value).toMatchObject({ current: null, queue: [], index: -1, isPlaying: false });
  });

  it('names a restored MP3 from what native describes, with its cover; a bad link or cover is dropped', () => {
    const p = new NativePlayer();
    emit('tracks', {
      tracks: [
        { id: 'M', ytId: '', mp3: MP3, title: 'Träume', artist: 'Mephisztoe', artworkUrl: COVER },
        { id: 'N', ytId: '', mp3: MP3, title: 'Cover gone', artist: 'Y', artworkUrl: 'https://evil.example/x.jpg' },
        { id: 'X', ytId: '', mp3: 'https://evil.example/x.mp3', title: 'Bad', artist: 'Y', artworkUrl: '' },
      ],
    });
    emit('state', state({ trackId: 'M', queueIds: ['M', 'N', 'X'], upNextIds: ['N', 'X'], upNextKinds: 'll', upNextIndex: [1, 2] }));
    expect(p.state.value.current).toMatchObject({ id: 'M', ytId: '', mp3: MP3, title: 'Träume', artworkUrl: COVER });
    const [n, x] = p.state.value.upNext.map((u) => u.track);
    expect([n.mp3, n.artworkUrl]).toEqual([MP3, '']);
    expect([x.title, x.mp3]).toEqual(['Unknown track', undefined]);
  });

  it('sends members-only to native, so a restored session still knows it', () => {
    expect(toNative(tr('M', { membersOnly: true })).membersOnly).toBe(true);
    expect('membersOnly' in toNative(tr('A'))).toBe(false);
  });

  it("a song's genre and NSFW mark go to native and come back with a restored session (strings and true only)", () => {
    const sent = toNative(tr('M', { genre: 'metal', nsfw: true }));
    expect([sent.genre, sent.nsfw]).toEqual(['metal', true]);
    expect(['genre' in toNative(tr('A')), 'nsfw' in toNative(tr('A'))]).toEqual([false, false]);
    const p = new NativePlayer();
    emit('tracks', { tracks: [sent, { ...toNative(tr('B')), genre: 7, nsfw: 'yes' }] });
    emit('state', state({ trackId: 'M', queueIds: ['M', 'B'], upNextIds: ['B'], upNextKinds: 'l', upNextIndex: [1] }));
    expect(p.state.value.current).toMatchObject({ genre: 'metal', nsfw: true });
    expect(p.state.value.upNext[0].track).toMatchObject({ genre: '', nsfw: false });
  });

  it("sends an album track's album to native (clipped like the other text), none otherwise", () => {
    expect(toNative(tr('M', { album: 'Blue Lines' })).album).toBe('Blue Lines');
    expect(toNative(tr('M', { album: 'x'.repeat(BRIDGE_MAX_STRING + 1) })).album).toHaveLength(BRIDGE_MAX_STRING);
    expect('album' in toNative(tr('A'))).toBe(false);
  });
});

describe('NativePlayer: play/pause', () => {
  it('a quick second tap undoes the first, before native has answered', async () => {
    const p = new NativePlayer();
    emit('state', state({ isPlaying: true, queueIds: ['A'], upNextIds: [], upNextKinds: '' }));
    await p.toggle();
    expect(p.state.value.isPlaying).toBe(false);
    await p.toggle();
    expect(fake.plugin.pause).toHaveBeenCalledTimes(1);
    expect(fake.plugin.play).toHaveBeenCalledTimes(1);
    expect(p.state.value.isPlaying).toBe(true);
  });

  it('shows the wait for the network while native says so, until the user takes over', async () => {
    const p = new NativePlayer();
    emit('state', state({ isPlaying: false, queueIds: ['A'], upNextIds: [], upNextKinds: '', waitingForNetwork: true }));
    expect(p.state.value.waitingForNetwork).toBe(true);
    emit('state', state({ isPlaying: false, queueIds: ['A'], upNextIds: [], upNextKinds: '' }));
    expect(p.state.value.waitingForNetwork).toBe(false);
    emit('state', state({ isPlaying: false, queueIds: ['A'], upNextIds: [], upNextKinds: '', waitingForNetwork: true }));
    await p.toggle();
    expect(p.state.value.waitingForNetwork).toBe(false);
  });

  it('during the wait for the network, the button pauses: the resume is called off, nothing starts', async () => {
    const p = new NativePlayer();
    emit('state', state({ isPlaying: false, queueIds: ['A'], upNextIds: [], upNextKinds: '', waitingForNetwork: true }));
    await p.toggle();
    expect(fake.plugin.pause).toHaveBeenCalledTimes(1);
    expect(fake.plugin.play).not.toHaveBeenCalled();
    expect(p.state.value).toMatchObject({ isPlaying: false, waitingForNetwork: false });
  });

  it('keeps how much audio native has loaded ahead (none from an older native, none for a list just started)', async () => {
    const p = new NativePlayer();
    emit('state', state({ isPlaying: false, queueIds: ['A'], upNextIds: [], upNextKinds: '', bufferedAheadMs: 30_000 }));
    expect(p.state.value.bufferedAheadMs).toBe(30_000);
    emit('state', state({ isPlaying: false, queueIds: ['A'], upNextIds: [], upNextKinds: '' }));
    expect(p.state.value.bufferedAheadMs).toBe(0);
    emit('state', state({ isPlaying: false, queueIds: ['A'], upNextIds: [], upNextKinds: '', bufferedAheadMs: 30_000 }));
    await p.playList([tr('B')], 0);
    expect(p.state.value.bufferedAheadMs).toBe(0);
  });
});

describe('NativePlayer: shuffle and repeat', () => {
  it('show at once, and a state event sent before native took them does not undo them', async () => {
    const p = new NativePlayer();
    emit('state', state({ queueIds: ['A'], upNextIds: [], upNextKinds: '' }));
    let answer: () => void = () => {};
    fake.plugin.setShuffle.mockImplementationOnce(() => new Promise<void>((r) => (answer = r)));
    const done = p.setShuffle(true);
    expect(p.state.value.shuffle).toBe(true);
    void p.setRepeat('all');
    expect(p.state.value.repeat).toBe('all');
    // A tick from before: shuffle off, repeat off.
    emit('state', state({ queueIds: ['A'], upNextIds: [], upNextKinds: '' }));
    expect(p.state.value.shuffle).toBe(true);
    expect(p.state.value.repeat).toBe('all');
    fake.plugin.getState.mockResolvedValueOnce(state({ queueIds: ['A'], upNextIds: [], upNextKinds: '', shuffle: true, repeat: 'all' }));
    answer();
    await done;
    await flush();
    expect(fake.plugin.getState).toHaveBeenCalled();
    expect(p.state.value.shuffle).toBe(true);
  });
});

describe('NativePlayer: edits (K2)', () => {
  const list = (p: InstanceType<typeof NativePlayer>) => {
    void p;
    emit('state', state({ queueIds: ['A', 'B', 'C', 'D'], upNextIds: ['B', 'C', 'D'], upNextKinds: 'lll', upNextIndex: [1, 2, 3] }));
  };

  it('a move shows at once, so a second quick tap uses the new indices', async () => {
    const p = new NativePlayer();
    list(p);
    const tap = () => {
      const k = p.state.value.upNext.findIndex((u) => u.track.id === 'D');
      const it = p.state.value.upNext[k];
      return p.move(it.index, p.state.value.upNext[k - 1].index, it.track.id);
    };
    await Promise.all([tap(), tap()]);
    expect(fake.plugin.moveItem.mock.calls).toEqual([[{ from: 3, to: 2, expectId: 'D' }], [{ from: 2, to: 1, expectId: 'D' }]]);
    expect(rows(p)).toEqual([
      ['D', 1],
      ['B', 2],
      ['C', 3],
    ]);
  });

  it('a move past the playing song shows the queued songs right after it, where native puts them (QB3)', async () => {
    const p = new NativePlayer();
    emit(
      'state',
      state({
        queueIds: ['A', 'B', 'Q', 'C', 'D'],
        queueKinds: 'llqll',
        index: 1,
        trackId: 'B',
        upNextIds: ['Q', 'C', 'D'],
        upNextKinds: 'qll',
        upNextIndex: [2, 3, 4],
      }),
    );
    let answer: () => void = () => {};
    fake.plugin.moveItem.mockImplementationOnce(() => new Promise<void>((r) => (answer = r)));
    const done = p.move(1, 3, 'B');
    expect(p.state.value.queue.map((t) => t.id)).toEqual(['A', 'C', 'B', 'Q', 'D']);
    expect(p.state.value.queueKinds).toEqual(['l', 'l', 'l', 'q', 'l']);
    expect(p.state.value.index).toBe(2);
    fake.plugin.getState.mockResolvedValueOnce(
      state({
        queueIds: ['A', 'C', 'B', 'Q', 'D'],
        queueKinds: 'lllql',
        index: 2,
        trackId: 'B',
        upNextIds: ['Q', 'D'],
        upNextKinds: 'ql',
        upNextIndex: [3, 4],
      }),
    );
    answer();
    await done;
  });

  it('state events from before an edit is answered are held back, then the state is fetched', async () => {
    const p = new NativePlayer();
    list(p);
    let answer: () => void = () => {};
    fake.plugin.removeItem.mockImplementationOnce(() => new Promise<void>((r) => (answer = r)));
    const done = p.remove(1, 'B');
    expect(rows(p).map((r) => r[0])).toEqual(['C', 'D']);
    // Sent before native took the remove: ignored.
    list(p);
    expect(rows(p).map((r) => r[0])).toEqual(['C', 'D']);
    const fresh = state({ queueIds: ['A', 'C', 'D'], upNextIds: ['C', 'D'], upNextKinds: 'll', upNextIndex: [1, 2] });
    fake.plugin.getState.mockResolvedValueOnce(fresh);
    answer();
    await done;
    await flush();
    expect(fake.plugin.getState).toHaveBeenCalled();
    expect(rows(p)).toEqual([
      ['C', 1],
      ['D', 2],
    ]);
  });

  it('a stale index is no error: nothing to toast, the state is fetched again', async () => {
    const p = new NativePlayer();
    list(p);
    fake.plugin.skipToIndex.mockRejectedValueOnce(Object.assign(new Error('STALE_INDEX'), { code: 'STALE_INDEX' }));
    await expect(p.skipTo(2, 'C')).resolves.toBeUndefined();
    expect(fake.plugin.skipToIndex).toHaveBeenCalledWith({ index: 2, expectId: 'C' });
    expect(fake.plugin.getState).toHaveBeenCalled();
    fake.plugin.moveItem.mockRejectedValueOnce(new Error('service gone'));
    await expect(p.move(2, 1, 'C')).rejects.toThrow('service gone');
  });

  it('a tap on a row plays it, even when paused, as the web player does; a stale one plays nothing', async () => {
    const p = new NativePlayer();
    list(p);
    await p.skipTo(2, 'C');
    expect(fake.plugin.play).toHaveBeenCalledTimes(1);
    expect(fake.plugin.skipToIndex.mock.invocationCallOrder[0]).toBeLessThan(fake.plugin.play.mock.invocationCallOrder[0]);
    fake.plugin.skipToIndex.mockRejectedValueOnce(Object.assign(new Error('STALE_INDEX'), { code: 'STALE_INDEX' }));
    await p.skipTo(2, 'C');
    expect(fake.plugin.play).toHaveBeenCalledTimes(1);
  });

  it('✕ then Undo sends the removal token back (J2)', async () => {
    const p = new NativePlayer();
    list(p);
    fake.plugin.removeItem.mockResolvedValueOnce({ removal: 7 });
    const token = await p.remove(2, 'C');
    expect(token).toBe(7);
    await p.restore(token);
    expect(fake.plugin.restore).toHaveBeenCalledWith({ removal: 7 });
    // A stale row removes nothing: no token, and an Undo of none sends nothing.
    fake.plugin.removeItem.mockRejectedValueOnce(Object.assign(new Error('STALE_INDEX'), { code: 'STALE_INDEX' }));
    expect(await p.remove(1, 'B')).toBe(0);
    await p.restore(0);
    expect(fake.plugin.restore).toHaveBeenCalledTimes(1);
  });

  it('Clear shows the queued songs gone at once, the playing one kept, and gives one Undo token (QB9)', async () => {
    const p = new NativePlayer();
    emit(
      'state',
      state({
        queueIds: ['A', 'O', 'Q', 'R', 'B'],
        queueKinds: 'loqql',
        index: 1,
        trackId: 'O',
        upNextIds: ['Q', 'R', 'B'],
        upNextKinds: 'qql',
        upNextIndex: [2, 3, 4],
      }),
    );
    let answer: (r: unknown) => void = () => {};
    fake.plugin.clearQueued.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    const done = p.clearQueued();
    expect(p.state.value.queue.map((t) => t.id)).toEqual(['A', 'O', 'B']);
    expect(p.state.value.queueKinds).toEqual(['l', 'o', 'l']);
    expect(p.state.value.index).toBe(1);
    expect(rows(p)).toEqual([['B', 2]]);
    answer({ removal: 9 });
    expect(await done).toBe(9);
  });

  it('Clear with more songs queued than native names as next shows the songs after them, not an empty Up next', async () => {
    const p = new NativePlayer();
    const queued = Array.from({ length: UP_NEXT_MAX + 5 }, (_, k) => `Q${k}`);
    const ids = ['A', ...queued, 'B', 'C'];
    const next = ids.slice(1, 1 + UP_NEXT_MAX);
    emit(
      'state',
      state({
        queueIds: ids,
        queueKinds: 'l' + 'q'.repeat(queued.length) + 'la',
        upNextIds: next,
        upNextKinds: 'q'.repeat(next.length),
        upNextIndex: next.map((_, k) => k + 1),
      }),
    );
    void p.clearQueued();
    expect(rows(p)).toEqual([
      ['B', 1],
      ['C', 2],
    ]);
    expect(p.state.value.upNext.map((u) => u.auto)).toEqual([undefined, true]);
  });

  it('removeIds sends at most BRIDGE_MAX_ITEMS ids a call (K5, K6), and autoOnly with each', async () => {
    const p = new NativePlayer();
    const ids = Array.from({ length: BRIDGE_MAX_ITEMS + 5 }, (_, i) => `m${i}`);
    await p.removeIds([...ids, 'm0']);
    expect(fake.plugin.removeIds.mock.calls.map(([o]) => o.ids.length)).toEqual([BRIDGE_MAX_ITEMS, 5]);
    await p.removeIds(ids, { autoOnly: true });
    expect(fake.plugin.removeIds.mock.calls.slice(2).map(([o]) => o.autoOnly)).toEqual([true, true]);
  });
});

describe('NativePlayer: starting a list', () => {
  it('starts at the tapped track, or the next one that plays, not the first', async () => {
    const p = new NativePlayer();
    const all = [tr('A'), tr('B'), tr('bad', { ytId: 'nope' }), tr('D'), tr('E')];
    await p.playList(all, 2, { label: 'Liked', mode: 'list' });
    const call = fake.plugin.setQueue.mock.calls[0][0];
    expect(call.tracks.map((t: { id: string }) => t.id)).toEqual(['A', 'B', 'D', 'E']);
    expect(call.startIndex).toBe(2);
    expect(p.state.value.current?.id).toBe('D');
    // Nothing playable from there on: nothing starts.
    await p.playList([tr('A'), tr('bad', { ytId: 'nope' })], 1, { label: 'Liked', mode: 'list' });
    expect(fake.plugin.setQueue).toHaveBeenCalledTimes(1);
    expect(toasts.value.map((t) => t.text)).toContain("Can't play this track");
  });

  it('an endless queue starts the same way: a station whose first song is unplayable starts at the next one', async () => {
    const p = new NativePlayer();
    await p.playList([tr('bad', { ytId: 'nope' }), tr('B'), tr('C')], 0, { label: 'Signal Radio · Cipher', mode: 'radio' });
    expect(fake.plugin.setQueue.mock.calls[0][0]).toMatchObject({ startIndex: 0, tracks: [toNative(tr('B')), toNative(tr('C'))] });
    expect(p.state.value.current?.id).toBe('B');
  });

  it('a shuffled start sends shuffle: true; any other start, shuffle: false (S1, SH1)', async () => {
    const p = new NativePlayer();
    await p.playList([tr('A'), tr('B'), tr('C')], 1, { label: 'Liked', mode: 'list' }, { shuffle: true });
    expect(fake.plugin.setQueue.mock.calls[0][0]).toMatchObject({ startIndex: 1, shuffle: true });
    expect(p.state.value.shuffle).toBe(true);
    await p.playList([tr('A'), tr('B'), tr('C')], 0, { label: 'Liked', mode: 'list' });
    expect(fake.plugin.setQueue.mock.calls[1][0]).toMatchObject({ startIndex: 0, shuffle: false });
    expect(p.state.value.shuffle).toBe(false);
  });

  it('a 1,500-song start stays within the bridge caps', async () => {
    const p = new NativePlayer();
    const all = Array.from({ length: 1500 }, (_, i) => tr(`t${i}`));
    await p.playList(all, 1000, { label: '', mode: 'list' });
    expect(fake.plugin.setQueue.mock.calls[0][0].tracks.length).toBeLessThanOrEqual(BRIDGE_MAX_ITEMS);
    const ids = all.map((t) => t.id);
    emit(
      'state',
      state({
        index: 1000,
        trackId: 't1000',
        queueIds: ids,
        upNextIds: ids.slice(1001),
        upNextKinds: 'l'.repeat(499),
        upNextIndex: ids.slice(1001).map((_, k) => 1001 + k),
      }),
    );
    expect(p.state.value.upNext).toHaveLength(50);
  });

  it('when native skips the start track, its events are trusted again at once', async () => {
    const p = new NativePlayer();
    await p.playList([tr('A'), tr('B')], 0, { label: '', mode: 'list' });
    emit('state', state({ index: 1, trackId: 'B', queueIds: ['A', 'B'], upNextIds: [], upNextKinds: '' }));
    expect(p.state.value.current?.id).toBe('A'); // waiting for A
    emit('trackError', { trackId: 'A', message: 'gone', skipped: true });
    emit('state', state({ index: 1, trackId: 'B', queueIds: ['A', 'B'], upNextIds: [], upNextKinds: '', positionMs: 10 }));
    expect(p.state.value.current?.id).toBe('B');
  });

  it('says why a track stopped: a lost signal that picks up by itself, one that waits for Play, or the track itself', async () => {
    const p = new NativePlayer();
    await p.playList([tr('A'), tr('B')], 0, { label: '', mode: 'list' });
    const said = (e: Record<string, unknown>) => {
      emit('trackError', { trackId: 'A', message: 'IO_NETWORK_CONNECTION_FAILED', ...e });
      return toasts.value.at(-1)?.text;
    };
    expect(said({ skipped: false, kind: 'network', resumes: true })).toBe("Signal lost. “Title A” picks up when you're back.");
    expect(said({ skipped: false, kind: 'network', resumes: false })).toBe("Signal lost. Press play once you're back online.");
    expect(said({ skipped: false, kind: 'track', resumes: false })).toBe("Can't play “Title A”");
    expect(said({ skipped: true, kind: 'track', resumes: false })).toBe('Skipped “Title A”: unavailable');
    // An older native without the fields: about the track, as before.
    expect(said({ skipped: false })).toBe("Can't play “Title A”");
    expect(said({ skipped: true })).toBe('Skipped “Title A”: unavailable');
  });

  it(`sends at most ${BRIDGE_MAX_ITEMS} tracks, around the start one, and no string longer than native takes (K6)`, async () => {
    const p = new NativePlayer();
    const all = Array.from({ length: BRIDGE_MAX_ITEMS + 500 }, (_, i) => tr(`t${i}`));
    await p.playList(all, BRIDGE_MAX_ITEMS + 400, { label: '', mode: 'list' });
    const call = fake.plugin.setQueue.mock.calls[0][0];
    expect(call.tracks).toHaveLength(BRIDGE_MAX_ITEMS);
    expect(call.tracks[call.startIndex].id).toBe(`t${BRIDGE_MAX_ITEMS + 400}`);
    expect(bridgeWindow([1, 2, 3], 1)).toEqual({ items: [1, 2, 3], start: 1 });
    const long = toNative(tr('L', { title: 'x'.repeat(BRIDGE_MAX_STRING + 1), postUrl: 'https://' + 'y'.repeat(BRIDGE_MAX_STRING) }));
    expect(long.title).toHaveLength(BRIDGE_MAX_STRING);
    expect(long.postUrl).toBe('');
  });
});

describe('NativePlayer: shuffling a list longer than the bridge takes', () => {
  it(`sends the start track and ${BRIDGE_MAX_ITEMS - 1} others from the whole list, in its order (SH1, K6)`, async () => {
    const p = new NativePlayer();
    const all = Array.from({ length: BRIDGE_MAX_ITEMS + 500 }, (_, i) => tr(`t${i}`));
    await p.playList(all, 0, { label: '', mode: 'list' }, { shuffle: true });
    const call = fake.plugin.setQueue.mock.calls[0][0];
    const at: number[] = call.tracks.map((t: { id: string }) => Number(t.id.slice(1)));
    expect(at).toHaveLength(BRIDGE_MAX_ITEMS);
    expect(at[call.startIndex]).toBe(0);
    expect(at).toEqual([...new Set(at)].sort((a, b) => a - b));
    // A window around the start never reached past t1999: songs late in the list never came up.
    expect(at.filter((i) => i >= BRIDGE_MAX_ITEMS).length).toBeGreaterThan(200);
  });
});

describe('NativePlayer: running low', () => {
  it('a listener added after the signal (autoplay starts late on a reloaded page) still hears it', async () => {
    const p = new NativePlayer();
    emit('queueLow', { left: 2, seedId: 'A' });
    const heard: unknown[] = [];
    p.onQueueLow((e) => heard.push(e));
    await flush();
    expect(heard).toEqual([{ left: 2, seedId: 'A' }]);
  });
});

describe('NativePlayer: the whole queue', () => {
  it("says each entry's kind, the playing played queued one too, as native sends them", () => {
    const p = new NativePlayer();
    emit(
      'state',
      state({ index: 1, trackId: 'B', queueIds: ['A', 'B', 'C', 'D'], queueKinds: 'loqa', upNextIds: ['C', 'D'], upNextKinds: 'qa', upNextIndex: [2, 3] }),
    );
    expect(p.state.value.queueKinds).toEqual(['l', 'o', 'q', 'a']);
  });

  it('is filling while native or the page loads more, and stops once neither does', () => {
    autoplayFilling.value = false;
    const p = new NativePlayer();
    const at = (filling: boolean) => state({ queueIds: ['A'], upNextIds: [], upNextKinds: '', filling });
    emit('state', at(true));
    expect(p.state.value.filling).toBe(true);
    emit('state', at(false));
    expect(p.state.value.filling).toBe(false);
    // The page's own refill (Jukebox picks, a station's round), with no event from native.
    autoplayFilling.value = true;
    expect(p.state.value.filling).toBe(true);
    autoplayFilling.value = false;
    expect(p.state.value.filling).toBe(false);
  });
});

describe('NativePlayer: the current track from autoplay', () => {
  it('follows native, and is false from an older native that does not say', () => {
    const p = new NativePlayer();
    emit('state', state({ index: 1, trackId: 'B', queueIds: ['A', 'B'], upNextIds: [], upNextKinds: '', upNextIndex: [], currentAuto: true }));
    expect(p.state.value.currentAuto).toBe(true);
    emit('state', state({ index: 1, trackId: 'B', queueIds: ['A', 'B'], upNextIds: [], upNextKinds: '', upNextIndex: [] }));
    expect(p.state.value.currentAuto).toBe(false);
  });
});

describe('NativePlayer: the sleep timer (P1)', () => {
  it('turns what native says is left into an end time, or the end of the track', () => {
    const p = new NativePlayer();
    const before = performance.now();
    emit('state', state({ queueIds: ['A'], upNextIds: [], upNextKinds: '', sleepMs: 90_000, sleepEndOfTrack: false }));
    const endsAt = p.state.value.sleep?.endsAt ?? 0;
    expect(endsAt).toBeGreaterThanOrEqual(before + 90_000);
    expect(endsAt).toBeLessThanOrEqual(performance.now() + 90_000);
    emit('state', state({ queueIds: ['A'], upNextIds: [], upNextKinds: '', sleepMs: null, sleepEndOfTrack: true }));
    expect(p.state.value.sleep).toEqual({ endsAt: null });
    emit('state', state({ queueIds: ['A'], upNextIds: [], upNextKinds: '', sleepMs: null, sleepEndOfTrack: false }));
    expect(p.state.value.sleep).toBeNull();
  });

  it('sends a choice as minutes, the end of the track, or off', async () => {
    const p = new NativePlayer();
    await p.setSleepTimer(30);
    await p.setSleepTimer('end');
    await p.setSleepTimer(null);
    expect(fake.plugin.setSleepTimer.mock.calls.map((c) => c[0])).toEqual([
      { minutes: 30, endOfTrack: false },
      { minutes: 0, endOfTrack: true },
      { minutes: 0, endOfTrack: false },
    ]);
  });

  it('keeps one sleep state while native counts down, so the screen redraws only when it changes', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    try {
      const p = new NativePlayer();
      emit('state', state({ queueIds: ['A'], upNextIds: [], upNextKinds: '', sleepMs: 60_000, sleepEndOfTrack: false }));
      const first = p.state.value.sleep;
      expect(first).not.toBeNull();
      vi.advanceTimersByTime(1_000);
      emit('state', state({ queueIds: ['A'], upNextIds: [], upNextKinds: '', sleepMs: 59_000, sleepEndOfTrack: false, positionMs: 1_000 }));
      expect(p.state.value.sleep).toBe(first);
      // Set again (another length): a new one.
      emit('state', state({ queueIds: ['A'], upNextIds: [], upNextKinds: '', sleepMs: 15 * 60_000, sleepEndOfTrack: false }));
      expect(p.state.value.sleep).not.toBe(first);
    } finally {
      vi.useRealTimers();
    }
  });
});
