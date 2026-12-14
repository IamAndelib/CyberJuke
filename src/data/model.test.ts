import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/entries-sample.json';
import { artworkUrl, audioKey, parseYouTubeId, smallArtworkUrl, tracksFromEntry, type ApiEntry } from './model';

const entries = fixture.data as ApiEntry[];

describe('parseYouTubeId', () => {
  const cases: [string, string | null][] = [
    ['https://www.youtube.com/watch?v=WeVLw9GJbWM', 'WeVLw9GJbWM'],
    ['https://youtu.be/VgUy-Mazsbw', 'VgUy-Mazsbw'],
    ['https://youtu.be/VgUy-Mazsbw?si=abc&t=10', 'VgUy-Mazsbw'],
    ['https://music.youtube.com/watch?v=gPbGK_62bLU', 'gPbGK_62bLU'],
    ['http://music.youtube.com/watch?v=5jxdjeYumRY', '5jxdjeYumRY'],
    ['https://m.youtube.com/watch?v=DVkrh9fihFk&list=RDDVkrh9fihFk&start_radio=1&pp=ygUbY2xvYWsgb2YgZmVhdGhlcnMgdGhlIHN3b3JkoAcB&ra=m', 'DVkrh9fihFk'],
    ['https://m.youtube.com/watch?v=MJkr0DWbhTk&ra=m', 'MJkr0DWbhTk'],
    ['https://www.youtube.com/live/Q89Dzox4jAE?si=fTtVGemhUy5tccwJ', 'Q89Dzox4jAE'],
    ['https://www.youtube.com/shorts/abcdefghijk', 'abcdefghijk'],
    ['https://www.youtube.com/embed/abcdefghijk?autoplay=1', 'abcdefghijk'],
    ['https://www.youtube-nocookie.com/embed/abcdefghijk', 'abcdefghijk'],
    ['https://www.youtube.com/watch?feature=share&v=WeVLw9GJbWM#t=30', 'WeVLw9GJbWM'],
    ['https://youtu.be/WeVLw9GJbWM#frag', 'WeVLw9GJbWM'],
    ['youtube.com/watch?v=WeVLw9GJbWM', 'WeVLw9GJbWM'],
    ['  https://youtu.be/WeVLw9GJbWM  ', 'WeVLw9GJbWM'],
    ['https://www.youtube.com/watch?v=short', null],
    ['https://www.youtube.com/watch?v=WeVLw9GJbWMXX', null],
    ['https://youtu.be/WeVLw9GJbW!', null],
    ['https://www.youtube.com/channel/UCabcdefghijklmnop', null],
    ['https://www.youtube.com/', null],
    ['https://soundcloud.com/foo/bar', null],
    ['https://notyoutube.com/watch?v=WeVLw9GJbWM', null],
    ['https://evil.com/youtu.be/WeVLw9GJbWM', null],
    ['javascript:alert(1)', null],
    ['not a url', null],
    ['', null],
    [null as unknown as string, null],
  ];
  it.each(cases)('%s -> %s', (src, want) => {
    expect(parseYouTubeId(src)).toBe(want);
  });
});

describe('tracksFromEntry with real posts', () => {
  const tracks = entries.flatMap(tracksFromEntry);

  it('parses every post into exactly one track', () => {
    expect(entries.length).toBe(12);
    expect(tracks.length).toBe(12);
  });

  it('extracts the id from every src form in the fixtures', () => {
    expect(tracks.map((t) => t.ytId)).toEqual([
      'VgUy-Mazsbw',
      'gPbGK_62bLU',
      'jVExs4d4-7o',
      'WeVLw9GJbWM',
      'qfXMbZTMP4k',
      '2Ng9Pf_p7Fw',
      '5jxdjeYumRY',
      'DVkrh9fihFk',
      'MJkr0DWbhTk',
      'Q89Dzox4jAE',
      'JeyLI3xgQok',
      'EXRu5ihe8jU',
    ]);
  });

  it('maps all fields of a track', () => {
    expect(tracks[0]).toEqual({
      id: 'zxQ91atgkGA6lzKlLobH',
      ytId: 'VgUy-Mazsbw',
      title: 'Kaigomai',
      artist: 'APON',
      genre: 'greek',
      by: 'monimos',
      postTitle: 'Am I being stalked by a Greek Celebrity???',
      postUrl: 'https://beta.cyberspace.online/monimos/am-i-being-stalked-by-a-greek-celebrity',
      createdAt: '2026-10-05T00:26:30.893Z',
      nsfw: false,
      artworkUrl: 'https://i.ytimg.com/vi/VgUy-Mazsbw/hqdefault.jpg',
      saves: 1,
      replies: 16,
    });
  });

  it('leaves saves/replies undefined when the counts are missing', () => {
    const [t] = tracksFromEntry({ postId: 'x', createdAt: '', attachments: [{ type: 'audio', src: 'https://youtu.be/VgUy-Mazsbw' }] });
    expect(t.saves).toBeUndefined();
    expect(t.replies).toBeUndefined();
    expect('saves' in t).toBe(false);
  });

  it('flags the NSFW post', () => {
    const nsfw = tracks.filter((t) => t.nsfw);
    expect(nsfw.map((t) => t.id)).toEqual(['nesQOZiWyMuSEWpTRZjL']);
  });

  it('keeps genres as lowercase free text', () => {
    expect(new Set(tracks.map((t) => t.genre))).toEqual(
      new Set([
        'greek',
        'indie pop',
        'death metal',
        'heavy metal',
        'folk',
        'electronic',
        'doom metal',
        'folk-rock',
        'chillout',
        'electro house',
        'electronic rock',
      ]),
    );
  });

  it('handles empty titles', () => {
    expect(tracks[1].postTitle).toBe('');
  });
});

describe('tracksFromEntry edge cases', () => {
  type Attachment = NonNullable<ApiEntry['attachments']>[number];
  const withAttachments = (attachments: Attachment[]): ApiEntry => ({ ...entries[0], attachments });
  const att = (src: string, extra: Attachment = {}): Attachment => ({
    type: 'audio',
    origin: 'youtube',
    src,
    artist: 'A',
    title: 'T',
    genre: 'rock',
    ...extra,
  });

  it('tidies the text of a post: one line, a few hundred characters at most', () => {
    const doc = withAttachments([att('https://youtu.be/aaaaaaaaaaa', { artist: 'Earth,' + ' '.repeat(50_000) + 'Wind & Fire', title: 'x'.repeat(5000) })]);
    const [t] = tracksFromEntry(doc);
    expect(t!.artist).toBe('Earth, Wind & Fire');
    expect(t!.title.length).toBeLessThanOrEqual(300);
  });

  it('suffixes ids with the attachment index when a post has several audio attachments', () => {
    const doc = withAttachments([{ type: 'image', src: 'x.png' }, att('https://youtu.be/aaaaaaaaaaa'), att('https://youtu.be/bbbbbbbbbbb')]);
    expect(tracksFromEntry(doc).map((t) => t.id)).toEqual(['zxQ91atgkGA6lzKlLobH-1', 'zxQ91atgkGA6lzKlLobH-2']);
  });

  it('skips unparseable and non-youtube attachments', () => {
    const doc = withAttachments([
      att('https://soundcloud.com/x/y', { origin: 'soundcloud' }),
      att('https://youtube.com/watch?v=bad'),
      att('https://youtu.be/ccccccccccc'),
    ]);
    const t = tracksFromEntry(doc);
    expect(t.map((x) => x.ytId)).toEqual(['ccccccccccc']);
    expect(t[0].id).toBe('zxQ91atgkGA6lzKlLobH-2');
  });

  // Cyberspace 4.0: an MP3 attachment, exactly as the site stores it.
  const COVER = 'https://bunker.cyberspace.online/uploads/jukebox/Q7qxDvsvrvUsGoFQ3AUbsCQtkyx1/1792922249462-97625ca1611e2070.jpg';
  const mp3 = (src: string, extra: Attachment = {}) =>
    att(src, { origin: 'latex', cover: COVER, artist: 'Mephisztoe', title: 'Träume', genre: 'hip hop', ...extra });

  it('reads a latex.gg MP3 attachment, with its cover', () => {
    const [t] = tracksFromEntry(withAttachments([mp3('https://latex.gg/share/IZq8cMcx.mp3')]));
    expect(t).toMatchObject({
      id: 'zxQ91atgkGA6lzKlLobH',
      ytId: '',
      mp3: 'https://latex.gg/share/IZq8cMcx.mp3',
      title: 'Träume',
      artist: 'Mephisztoe',
      genre: 'hip hop',
      artworkUrl: COVER,
    });
  });

  it('plays only latex.gg share links ending in .mp3', () => {
    const bad = [
      'http://latex.gg/share/IZq8cMcx.mp3',
      'https://latex.gg/share/IZq8cMcx',
      'https://latex.gg/files/IZq8cMcx.mp3',
      'https://evil.latex.gg/share/IZq8cMcx.mp3',
      'https://latex.gg.evil.com/share/IZq8cMcx.mp3',
      'https://latex.gg/share/../x.mp3',
      'https://latex.gg/share/IZq8cMcx.mp3?x=1',
      'https://youtu.be/ccccccccccc',
    ];
    for (const src of bad) expect(tracksFromEntry(withAttachments([mp3(src)])), src).toEqual([]);
  });

  it('keeps an MP3 without a usable cover, with no artwork', () => {
    for (const cover of [
      'https://evil.com/x.jpg',
      'http://bunker.cyberspace.online/uploads/x.jpg',
      'https://bunker.cyberspace.online/admin/x.jpg',
      'https://bunker.cyberspace.online/uploads/../admin/x.jpg',
      'https://bunker.cyberspace.online/uploads/%2e%2e/x.jpg',
      'https://bunker.cyberspace.online/uploads/x.jpg?go=1',
    ]) {
      const [t] = tracksFromEntry(withAttachments([mp3('https://latex.gg/share/IZq8cMcx.mp3', { cover })]));
      expect(t.artworkUrl, cover).toBe('');
    }
  });

  it('reads a post that mixes a YouTube and an MP3 attachment', () => {
    const t = tracksFromEntry(withAttachments([att('https://youtu.be/ccccccccccc'), mp3('https://latex.gg/share/IZq8cMcx.mp3')]));
    expect(t.map((x) => [x.id, x.ytId, x.mp3])).toEqual([
      ['zxQ91atgkGA6lzKlLobH-0', 'ccccccccccc', undefined],
      ['zxQ91atgkGA6lzKlLobH-1', '', 'https://latex.gg/share/IZq8cMcx.mp3'],
    ]);
  });

  it('returns nothing for a post without attachments', () => {
    expect(tracksFromEntry({ postId: 'x', createdAt: '' })).toEqual([]);
  });

  it('falls back to placeholder title/artist', () => {
    const [t] = tracksFromEntry(withAttachments([att('https://youtu.be/ccccccccccc', { title: ' ', artist: '' })]));
    expect(t.title).toBe('Unknown track');
    expect(t.artist).toBe('Unknown artist');
  });
});

describe('members-only and deleted posts', () => {
  it('only a post marked public is public: false or missing is members-only', () => {
    const { isPublic: _, ...unmarked } = entries[0];
    expect(tracksFromEntry({ ...unmarked, isPublic: true })[0].membersOnly).toBeUndefined();
    expect(tracksFromEntry({ ...unmarked, isPublic: false })[0].membersOnly).toBe(true);
    expect(tracksFromEntry(unmarked)[0].membersOnly).toBe(true);
  });
  it('drops a deleted post', () => {
    expect(tracksFromEntry({ ...entries[0], deleted: true })).toEqual([]);
  });
});

describe('audioKey', () => {
  it('is the same for two links to one latex.gg file, in any case of host name', () => {
    const a = { id: 'p1', ytId: '', mp3: 'https://latex.gg/share/IZq8cMcx.mp3' };
    const b = { id: 'p2', ytId: '', mp3: 'https://LATEX.GG/share/IZq8cMcx.mp3' };
    expect(audioKey(a)).toBe(audioKey(b));
    expect(audioKey({ ...b, mp3: 'https://latex.gg/share/Other001.mp3' })).not.toBe(audioKey(a));
    expect(audioKey({ id: 'v', ytId: 'abcdefghijk' })).toBe('abcdefghijk');
    expect(audioKey({ id: 'placeholder', ytId: '' })).toBe('placeholder');
  });
});

describe('smallArtworkUrl', () => {
  it('swaps a video thumbnail for its 16:9 mqdefault', () => {
    expect(smallArtworkUrl(artworkUrl('VgUy-Mazsbw'))).toBe('https://i.ytimg.com/vi/VgUy-Mazsbw/mqdefault.jpg');
  });
  it('leaves other artwork alone', () => {
    expect(smallArtworkUrl('https://lh3.googleusercontent.com/abc=w120-h120')).toBeNull();
    expect(smallArtworkUrl('https://i.ytimg.com/vi/VgUy-Mazsbw/maxresdefault.jpg')).toBeNull();
    expect(smallArtworkUrl('')).toBeNull();
  });
});
