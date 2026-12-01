/**
 * Track model and parsing of Firestore REST documents into Tracks.
 * Pure functions only: no network, no globals. Unit-tested against
 * real fixtures in __fixtures__/runquery-sample.json.
 */
import { audioIdOf, MP3_URL_RE, YT_ID_RE } from '../core/guards';
import { tidy } from '../core/text';

export interface Track {
  /** Firestore doc id, plus `-<attachmentIndex>` when the post has several audio attachments. */
  id: string;
  /** The YouTube video id; '' for a Jukebox MP3 (and for placeholders). */
  ytId: string;
  /**
   * A Jukebox MP3 (Cyberspace 4.0): its latex.gg share link (MP3_URL_RE), played as is.
   * Set exactly when the post's audio is an MP3; such a track has no ytId.
   */
  mp3?: string;
  title: string;
  artist: string;
  /** Free-text genre as entered by the poster (trimmed); '' when missing. */
  genre: string;
  /** Username of the poster. */
  by: string;
  postTitle: string;
  postUrl: string;
  /** ISO timestamp of the post. */
  createdAt: string;
  nsfw: boolean;
  artworkUrl: string;
  /** Times the post was saved (bookmarked) on Cyberspace, when known. */
  saves?: number;
  /** Replies to the post, when known. */
  replies?: number;
  /**
   * Where the track came from. Missing means 'jukebox' (everything stored before
   * Global search existed). 'ytmusic' tracks come from Global search / "More by":
   * id `ytm:<ytId>`, and genre, poster and post URL are empty. 'signal' tracks are Signal
   * Radio's (player/radio): id `sig:<station>:<ytId>`, the station's callsign as genre, no post.
   */
  source?: TrackOrigin;
  /**
   * A members-only post (isPublic false): only seen when signed in with Cyberspace,
   * and its post link needs a login on the site. Missing means public.
   */
  membersOnly?: boolean;
  /**
   * The album this track was opened from (a Global album page); the player knows two tracks
   * of one album by it, so Crossfade leaves their transition alone (Gapless playback).
   */
  album?: string;
  /**
   * A Global song's credited artists, each with their channel, as YouTube Music links them
   * (in credit order, at most 10): their artist pages open by channel, with no name search.
   */
  artists?: TrackArtist[];
}

/** A credited artist and their YouTube Music channel (`UC…`). */
export interface TrackArtist {
  name: string;
  channelId: string;
}

export type TrackOrigin = 'jukebox' | 'ytmusic' | 'signal' | 'local';

/** A track that isn't a Jukebox post (Global, from native, a placeholder): the post fields left empty. */
export function makeTrack(t: Pick<Track, 'id' | 'ytId' | 'title' | 'artist'> & Partial<Track>): Track {
  return { genre: '', by: '', postTitle: '', postUrl: '', createdAt: '', nsfw: false, artworkUrl: '', ...t };
}

/**
 * What makes two tracks the same audio: their audio id (audioIdOf: the video id, or the MP3's
 * file, so two links to one file match whatever the host's case), else the id (a placeholder).
 */
export function audioKey(t: Pick<Track, 'id' | 'ytId' | 'mp3'>): string {
  return audioIdOf(t) || t.id;
}

/** True for tracks from Global search (not shared on the Jukebox). */
export function isGlobal(t: Pick<Track, 'source'> | null | undefined): boolean {
  return t?.source === 'ytmusic';
}

/** True for songs from folders on the phone (data/local): id `loc:<hex>`, no video id or MP3 link. */
export function isLocal(t: Pick<Track, 'source'> | null | undefined): boolean {
  return t?.source === 'local';
}

/** True for Signal Radio's station tracks. */
export function isSignal(t: Pick<Track, 'source'> | null | undefined): boolean {
  return t?.source === 'signal';
}

export const SITE_ORIGIN = 'https://beta.cyberspace.online';

/** CyberJuke's own repository and its releases (the update check, Settings → About). */
export const REPO_URL = 'https://github.com/IamAndelib/CyberJuke';
export const RELEASES_URL = `${REPO_URL}/releases`;

/** What a track without a title or artist shows (artists.ts skips the placeholder). */
export const UNTITLED = 'Unknown track';
export const UNKNOWN_ARTIST = 'Unknown artist';

const YT_HOSTS = new Set(['youtube.com', 'youtube-nocookie.com', 'youtu.be']);
const PATH_PREFIXES = new Set(['live', 'shorts', 'embed', 'v', 'e']);

/**
 * Extract the 11-char YouTube video id from any of the URL shapes posters use.
 * Returns null for anything that is not a recognisable YouTube video URL.
 */
export function parseYouTubeId(src: string | null | undefined): string | null {
  if (!src) return null;
  let raw = src.trim();
  if (!raw) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    if (raw.startsWith('//')) raw = 'https:' + raw;
    else raw = 'https://' + raw;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  if (!YT_HOSTS.has(host)) return null;

  const segs = url.pathname.split('/').filter(Boolean);
  let candidate: string | null | undefined = null;
  if (host === 'youtu.be') {
    candidate = segs[0];
  } else if (segs[0] === 'watch' || segs.length === 0) {
    candidate = url.searchParams.get('v');
  } else if (PATH_PREFIXES.has(segs[0])) {
    candidate = segs[1];
  }
  if (!candidate) return null;
  // Tolerate stray junk glued to the id (e.g. "ID&t=1" inside a path segment).
  const m = /^[A-Za-z0-9_-]{11}/.exec(candidate);
  if (!m) return null;
  const id = m[0];
  // If the segment was longer, the next char must be a separator, not more id chars.
  if (candidate.length > 11 && /[A-Za-z0-9_-]/.test(candidate[11])) return null;
  return YT_ID_RE.test(id) ? id : null;
}

/**
 * A Jukebox MP3's cover: an image the site stored with the post, under /uploads/ (no dot
 * segments, no escapes, no query). Anything else is ignored. The native rule is the same
 * (SessionPolicy.isAllowedArtwork).
 */
const COVER_RE = /^https:\/\/bunker\.cyberspace\.online\/uploads\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
export const isCoverUrl = (x: unknown): x is string => typeof x === 'string' && COVER_RE.test(x);

export function artworkUrl(ytId: string): string {
  return `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
}

const HQ_ART = /^(https:\/\/i\.ytimg\.com\/vi\/[^/]+\/)hqdefault\.jpg$/;

/**
 * The small thumbnail for rows: YouTube's 320x180 mqdefault, a true 16:9 frame, instead
 * of the 480x360 letterboxed hqdefault (a third of the pixels to fetch and decode).
 * Null when `url` isn't a video thumbnail (keep it as it is).
 */
export function smallArtworkUrl(url: string): string | null {
  const m = HQ_ART.exec(url);
  return m ? `${m[1]}mqdefault.jpg` : null;
}

function postUrl(username: string, slug: string): string {
  return `${SITE_ORIGIN}/${encodeURIComponent(username)}/${encodeURIComponent(slug)}`;
}

// ---- Firestore REST value decoding -------------------------------------------------

/** A Firestore REST `Value`. Only the shapes we read are typed. */
type FsValue =
  | { stringValue: string }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { referenceValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FsValue[] } }
  | { mapValue: { fields?: Record<string, FsValue> } };

export interface FsDocument {
  name: string;
  fields?: Record<string, FsValue>;
  createTime?: string;
}

/** A runQuery result row; rows without a document (readTime, done) carry nothing we read. */
export interface FsRunQueryRow {
  document?: FsDocument;
}

function str(v: FsValue | undefined): string {
  if (v && 'stringValue' in v && typeof v.stringValue === 'string') return v.stringValue;
  return '';
}

export function bool(v: FsValue | undefined): boolean {
  return !!(v && 'booleanValue' in v && v.booleanValue === true);
}

export function ts(v: FsValue | undefined): string {
  if (v && 'timestampValue' in v && typeof v.timestampValue === 'string') return v.timestampValue;
  return '';
}

/** Firestore integers arrive as strings; anything else (or missing) is undefined. */
function int(v: FsValue | undefined): number | undefined {
  if (v && 'integerValue' in v) {
    const n = Number(v.integerValue);
    return Number.isFinite(n) ? n : undefined;
  }
  if (v && 'doubleValue' in v && Number.isFinite(v.doubleValue)) return Math.round(v.doubleValue);
  return undefined;
}

function docId(name: string): string {
  const i = name.lastIndexOf('/');
  return i >= 0 ? name.slice(i + 1) : name;
}

function mapFields(v: FsValue | undefined): Record<string, FsValue> | null {
  if (v && 'mapValue' in v) return v.mapValue.fields ?? {};
  return null;
}

function arrayValues(v: FsValue | undefined): FsValue[] {
  if (v && 'arrayValue' in v) return v.arrayValue.values ?? [];
  return [];
}

/**
 * A post the site hides from everyone: by a banned or shadow-banned author. The public
 * query filters these out on the server; the members query doesn't, so we do.
 */
export function isHiddenDoc(doc: FsDocument): boolean {
  const f = doc.fields ?? {};
  return bool(f.isBanned) || bool(f.isShadowBanned);
}

/** Members-only: isPublic is present and false (public-query rows never have it false). */
export function isMembersOnlyDoc(doc: FsDocument): boolean {
  const v = doc.fields?.isPublic;
  return !!v && 'booleanValue' in v && v.booleanValue === false;
}

/** Turn one post document into zero or more Tracks (one per playable audio attachment: YouTube or a latex.gg MP3). */
export function tracksFromDocument(doc: FsDocument): Track[] {
  if (isHiddenDoc(doc)) return [];
  const f = doc.fields ?? {};
  const membersOnly = isMembersOnlyDoc(doc);
  const id = docId(doc.name);
  const by = tidy(str(f.authorUsername));
  const slug = str(f.slug);
  const createdAt = ts(f.createdAt) || doc.createTime || '';
  const nsfw = bool(f.isNSFW);
  const postTitle = tidy(str(f.title));
  const url = by && slug ? postUrl(by, slug) : SITE_ORIGIN + '/jukebox';
  const saves = int(f.bookmarksCount);
  const replies = int(f.repliesCount);

  const audio: { index: number; fields: Record<string, FsValue> }[] = [];
  arrayValues(f.attachments).forEach((a, index) => {
    const fields = mapFields(a);
    if (!fields) return;
    if (str(fields.type) !== 'audio') return;
    audio.push({ index, fields });
  });

  const out: Track[] = [];
  for (const { index, fields } of audio) {
    const source = audioOf(fields);
    if (!source) continue;
    out.push({
      id: audio.length > 1 ? `${id}-${index}` : id,
      ...source,
      title: tidy(str(fields.title)) || UNTITLED,
      artist: tidy(str(fields.artist)) || UNKNOWN_ARTIST,
      genre: tidy(str(fields.genre) || str(f.audioAttachmentGenre)),
      by,
      postTitle,
      postUrl: url,
      createdAt,
      nsfw,
      ...(saves !== undefined && { saves }),
      ...(replies !== undefined && { replies }),
      ...(membersOnly && { membersOnly: true }),
    });
  }
  return out;
}

/**
 * What an audio attachment plays: a YouTube video (origin `youtube`, or none in older
 * posts) or a latex.gg MP3 (origin `latex`, with its own cover). Null for anything else.
 */
function audioOf(fields: Record<string, FsValue>): Pick<Track, 'ytId' | 'mp3' | 'artworkUrl'> | null {
  const origin = str(fields.origin);
  const src = str(fields.src).trim();
  if (origin === 'latex') {
    if (!MP3_URL_RE.test(src)) return null;
    const cover = str(fields.cover).trim();
    return { ytId: '', mp3: src, artworkUrl: isCoverUrl(cover) ? cover : '' };
  }
  if (origin && origin !== 'youtube') return null;
  const ytId = parseYouTubeId(src);
  return ytId ? { ytId, artworkUrl: artworkUrl(ytId) } : null;
}

export function tracksFromRows(rows: FsRunQueryRow[]): Track[] {
  const out: Track[] = [];
  for (const r of rows) if (r.document) out.push(...tracksFromDocument(r.document));
  return out;
}
