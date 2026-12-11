/**
 * The Global albums and playlists opened lately, by their feed key: "Playing from" reopens one as it was opened
 * (its Single or EP label, its year, its artist), after a restart too. The play context keeps only the key and name.
 */
import { signal } from '@preact/signals';
import { kv, readJson, writeJson, type KV } from '../core/storage';
import { isObj } from '../core/guards';
import type { AlbumRef } from './nav';

const K_ALBUM_REFS = 'albumRefs';
/** Most kept (the oldest opened goes first). */
const ALBUM_REFS_MAX = 50;

/** An album's or playlist's feed key: its page, its list (a played track's PlayContext key) and its scroll place share it. */
export const albumFeedKey = (album: AlbumRef) => `album:${album.kind}:${album.url}`;

export const albumRefs = signal<Record<string, AlbumRef>>({});

const isRef = (x: unknown): x is AlbumRef =>
  isObj(x) && typeof x.url === 'string' && typeof x.title === 'string' && typeof x.subtitle === 'string' && (x.kind === 'album' || x.kind === 'playlist');

/** An album or playlist page opened: kept, newest last. */
export function rememberAlbum(album: AlbumRef): void {
  const key = albumFeedKey(album);
  const { [key]: _, ...rest } = albumRefs.value;
  albumRefs.value = Object.fromEntries([...Object.entries(rest).slice(1 - ALBUM_REFS_MAX), [key, album]]);
  writeJson(kv, K_ALBUM_REFS, albumRefs.value);
}

/** At startup: the ones kept on disk, under any opened since. */
export async function loadAlbumRefs(store: KV = kv): Promise<void> {
  const o = await readJson<unknown>(store, K_ALBUM_REFS, {});
  const kept = isObj(o) ? Object.entries(o).flatMap(([k, v]): [string, AlbumRef][] => (isRef(v) && k === albumFeedKey(v) ? [[k, v]] : [])) : [];
  albumRefs.value = { ...Object.fromEntries(kept), ...albumRefs.value };
}
