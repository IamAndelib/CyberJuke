/**
 * Local music (Settings → Local music, Library → Local): the chosen folders, their songs and the
 * look through them, as the JukeLocal plugin reports them (data/local). Native owns the files and
 * the grants; this keeps what the screens show, and turns the person's taps into plugin calls.
 */
import { computed, signal } from '@preact/signals';
import { isLocal, type Track } from '../data/model';
import {
  addLocalFolder,
  disableLocal,
  localAvailable,
  localFolders as readFolders,
  localSongs as readSongs,
  onLocalChanged,
  removeLocalFolder,
  scanLocal,
  songToTrack,
  type LocalFolder,
  type LocalSong,
} from '../data/local';
import { logError } from '../core/log';
import { stillPlays } from '../core/offlineText';
import { savedLiked } from './savedOffline';
import { localHere, settings, updateSettings } from './library';
import { byName, groupLocal, UNKNOWN_ALBUM_KEY } from '../data/localGroups';
import { jsonFile } from '../core/storage';
import { dismissToast, toast } from './toast';

const folders = signal<LocalFolder[]>([]);
const songs = signal<LocalSong[]>([]);
/**
 * Folders removed while their Undo shows, each with its toast: hidden now, given back once the toast goes. Kept on the
 * phone too: the app closed meanwhile, the next start gives them back. In a file, never backed up: an id is the folder's address.
 */
const removing = signal<ReadonlyMap<string, number>>(new Map());
const removingFile = jsonFile('data', 'local-removing', (ids) => (Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : null));
function setRemoving(next: ReadonlyMap<string, number>): void {
  removing.value = next;
  void removingFile.save([...next.keys()]);
}
/** The folder being looked through, and the songs found in it so far. */
export const localScan = signal<{ folder: string; found: number } | null>(null);
/** The first read of the list (after start-up or turning on) hasn't come back yet. */
export const localLoading = signal(false);

/** The folders Settings shows. */
export const localFolderList = computed(() => folders.value.filter((f) => !removing.value.has(f.id)));
/** The folders that can't be read right now (no access any more, card out). */
export const unreachableFolders = computed(() => localFolderList.value.filter((f) => f.state === 'gone'));

/** The songs Local shows: those of folders still chosen and in reach. */
const shownSongs = computed(() => {
  const ok = new Set(localFolderList.value.filter((f) => f.state !== 'gone').map((f) => f.id));
  return songs.value.filter((s) => ok.has(s.folder));
});
export const localTracks = computed<Track[]>(() => shownSongs.value.map(songToTrack));
/** What still plays offline, as the offline line and toast name it: Jukebox liked songs saved on the phone, local songs, both, or null. */
export const offlinePlays = computed(() =>
  stillPlays(
    savedLiked.value.some((t) => !isLocal(t)),
    localTracks.value.length > 0,
  ),
);
/** Which folder each local song is in, by name, for Now Playing ("On this phone · Music"). */
const folderNames = computed(() => {
  const names = new Map(folders.value.map((f) => [f.id, f.name]));
  return new Map(songs.value.map((s) => [s.id, names.get(s.folder) ?? '']));
});
export const localFolderOf = (id: string): string => folderNames.value.get(id) ?? '';
/** The name of the folder being looked through. */
export const scanningName = computed(() => {
  const s = localScan.value;
  return s ? (folders.value.find((f) => f.id === s.folder)?.name ?? '') : '';
});

/** Local's songs, the newest files first (then by title). */
export const newestLocal = computed(() => tracksOf([...shownSongs.value].sort((a, b) => b.modified - a.modified || byName(a.title, b.title))));

/** Local's albums and artists (data/localGroups). */
export const localGroups = computed(() => groupLocal(shownSongs.value));

/** Each local song's album (none for the Unknown album) and artist, by the song's id: a song's ⋯ goes there. */
const placeById = computed(() => {
  const places = new Map<string, { album?: string; artist: string }>();
  const { albums, artists } = localGroups.value;
  for (const a of artists) for (const s of a.songs) places.set(s.id, { artist: a.key });
  for (const a of albums) if (a.key !== UNKNOWN_ALBUM_KEY) for (const s of a.songs) places.get(s.id)!.album = a.key;
  return places;
});
export const localPlaceOf = (id: string): { album?: string; artist: string } | undefined => placeById.value.get(id);

/** The local songs as tracks, by id (for an album's or an artist's list). */
const trackById = computed(() => new Map(localTracks.value.map((t) => [t.id, t])));
export const tracksOf = (songs: readonly LocalSong[]): Track[] => songs.map((s) => trackById.value.get(s.id)).filter((t): t is Track => !!t);

/** Reads the folders and songs again from the plugin. */
async function refresh(): Promise<void> {
  try {
    const [f, s] = await Promise.all([readFolders(), readSongs()]);
    if (!settings.peek().localMusic) return;
    folders.value = f;
    songs.value = s;
  } catch (e) {
    logError('localRefresh', e);
  } finally {
    localLoading.value = false;
  }
}

/** Looks through every folder again (Local's pull down, start-up). */
export async function lookAgain(): Promise<void> {
  try {
    await scanLocal();
  } catch (e) {
    logError('localScan', e);
  }
}

/**
 * Asks Android's picker for a folder (at [again], one that can't be reached, to choose it
 * again). A folder inside one already chosen isn't added: "Already in Music".
 */
export async function addFolder(again?: string): Promise<void> {
  // Undo is over: what was removed goes first, so that it, or one inside it, can be chosen anew.
  for (const undo of removing.peek().values()) dismissToast(undo);
  try {
    const r = await addLocalFolder(again);
    if (r.result === 'inside') toast(`Already in ${r.name}`);
    if (r.result === 'added') await refresh();
  } catch (e) {
    logError('localAddFolder', e);
    toast("Couldn't add that folder");
  }
}

/** The folder isn't on its way out any more, nor its toast. */
function settle(id: string, undo: number): void {
  const next = new Map(removing.peek());
  next.delete(id);
  setRemoving(next);
  dismissToast(undo);
}

/** ✕ on a folder: it and its songs go at once, with Undo; its access is given back once the toast goes. */
export function removeFolder(f: LocalFolder): void {
  const undo = toast(`Removed ${f.name}`, undefined, {
    label: 'Undo',
    run: () => settle(f.id, undo),
    done: () => {
      if (removing.peek().get(f.id) !== undo) return;
      removeLocalFolder(f.id)
        .catch((e) => logError('localRemoveFolder', e))
        .finally(() => {
          folders.value = folders.peek().filter((x) => x.id !== f.id);
          songs.value = songs.peek().filter((s) => s.folder !== f.id);
          settle(f.id, undo);
        });
    },
  });
  setRemoving(new Map([...removing.peek(), [f.id, undo]]));
}

/** The folders whose removal the last run didn't get to finish. */
async function finishRemovals(): Promise<void> {
  const ids = await removingFile.load();
  if (!ids?.length) return;
  for (const id of ids) await removeLocalFolder(id).catch((e) => logError('localRemoveFolder', e));
  setRemoving(removing.peek());
}

/** The toggle on: the picker opens at once (backing out leaves it on, with no folder). */
export async function turnOn(): Promise<void> {
  updateSettings({ localMusic: true });
  await addFolder();
}

/** The toggle off (after asking): every folder's access given back, the list and covers deleted. */
export async function turnOff(): Promise<void> {
  updateSettings({ localMusic: false });
  folders.value = [];
  songs.value = [];
  setRemoving(new Map());
  localScan.value = null;
  try {
    await disableLocal();
  } catch (e) {
    logError('localOff', e);
  }
}

let started = false;

/** Follows the plugin from start-up on; while on, reads the list and looks through the folders once. */
export function startLocal(): void {
  if (started || !localAvailable()) return;
  started = true;
  // Liked hides the liked local songs that aren't on the phone now.
  shownSongs.subscribe((s) => (localHere.value = new Set(s.map((x) => x.id))));
  void onLocalChanged((e) => {
    localScan.value = e.done || !e.scanning ? null : { folder: e.scanning, found: e.found };
    // A folder done (the next one starts at 0) or all of them: its songs show.
    if (e.done || e.found === 0) void refresh();
  });
  if (!settings.peek().localMusic) return;
  localLoading.value = true;
  void finishRemovals().then(refresh).then(lookAgain);
}
