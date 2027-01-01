import { useRef } from 'preact/hooks';
import type { Track } from '../../data/model';
import { PLAYLISTS_MAX, PLAYLIST_MAX_SONGS, createPlaylist, playlistHasAll, playlistShown, playlists, playlistsShown } from '../../stores/playlists';
import { toast } from '../../stores/toast';
import { addToPlaylistWithToast } from '../../stores/undo';
import { Icon } from '../icons';
import { addToPlaylistFor, askName, menuTrack, openPlaylistInLibrary, type AddRequest } from '../nav';
import { useModal, useSheetContent } from '../useModal';
import { plural } from '../../core/text';
import { SheetCancel } from './ConfirmSheet';
import { Mosaic } from './Mosaic';

/**
 * A new playlist named [name] holding [tracks], made from a menu or Up next: you stay where you are, and "Created
 * Night drive" offers [Open], its page on the Library tab. Songs past the limit stay out, and it says so. (Library's
 * own New playlist opens the page at once.)
 */
export function createPlaylistWith(name: string, tracks: readonly Track[]): void {
  const r = createPlaylist(name, tracks);
  if (r.result === 'full') toast(`Couldn't create a playlist: ${PLAYLISTS_MAX} is the most`);
  if (r.result !== 'created') return;
  // Each song once, however often the list has it.
  const total = new Set(tracks.map((t) => t.id)).size;
  const cut = total > PLAYLIST_MAX_SONGS ? ` with ${PLAYLIST_MAX_SONGS.toLocaleString('en')} of ${total.toLocaleString('en')} tracks: it's full` : '';
  toast(`Created ${playlistShown(r.id)?.name ?? name}${cut}`, undefined, { label: 'Open', run: () => openPlaylistInLibrary(r.id) });
}

/** New playlist with the request's songs in it. */
function newPlaylistWith(r: AddRequest): void {
  askName({ title: 'New playlist', note: `With ${r.label}`, confirm: 'Create', run: (name) => createPlaylistWith(name, r.tracks) });
}

/** Add to playlist for `r`: the sheet, or with no playlists yet, New playlist at once. */
function ask(r: AddRequest): void {
  menuTrack.value = null;
  if (!playlists.peek().length) newPlaylistWith(r);
  else addToPlaylistFor.value = r;
}

/** Add to playlist for [track] (the song menu, Now Playing's ≡+). */
export function addToPlaylist(track: Track): void {
  ask({ tracks: [track], label: `${track.title} · ${track.artist}` });
}

/**
 * Add to playlist for a whole album or playlist (its ⋯); `from`, the playlist itself, isn't offered. One that couldn't
 * load whole says so ("Hits · the first 100 tracks"), as Add to queue does.
 */
export function addListToPlaylist(name: string, { tracks, complete }: { tracks: Track[]; complete: boolean }, from?: string): void {
  ask({ tracks, label: `${name} · ${complete ? '' : 'the first '}${plural(tracks.length, 'track')}`, from });
}

/**
 * "Add to playlist" / what it adds: New playlist first, then the playlists, most recently added-to first; one that
 * has it all, or the playlist it comes from, is off and says why.
 */
export function AddToPlaylistSheet() {
  const req = addToPlaylistFor.value;
  const sheet = useRef<HTMLDivElement>(null);
  const r = useSheetContent(req, sheet);
  const close = () => (addToPlaylistFor.value = null);
  useModal(req != null, sheet);
  const lists = [...playlistsShown.value].sort((a, b) => b.updated - a.updated);
  return (
    <div class={'sheet-wrap' + (req ? ' open' : '')} aria-hidden={!req} inert={!req}>
      <div class="scrim" onClick={close} />
      <div class="sheet" ref={sheet} role="dialog" aria-modal="true" aria-label="Add to playlist" data-testid="add-to-playlist">
        {r && (
          <>
            <div class="sheet-head confirm-head">
              <div class="row-text">
                <div class="row-title">Add to playlist</div>
                <div class="row-artist">{r.label}</div>
              </div>
            </div>
            <div>
              <button
                class="sheet-item"
                onClick={() => {
                  close();
                  newPlaylistWith(r);
                }}
                data-testid="pl-pick-new"
              >
                <Icon name="plus" size={20} /> New playlist
              </button>
              {lists.map((p) => {
                const itself = p.id === r.from;
                const has = !itself && playlistHasAll(p.id, r.tracks);
                const off = itself || has;
                return (
                  <button
                    key={p.id}
                    class={'sheet-item pl-pick' + (off ? ' has' : '')}
                    disabled={off}
                    onClick={() => {
                      close();
                      addToPlaylistWithToast(p.id, r.tracks);
                    }}
                    data-testid="pl-pick"
                  >
                    <Mosaic tracks={p.tracks} size="sm" />
                    <span class="sheet-text pl-pick-text">
                      <span class="pl-pick-name">{p.name}</span>
                      <span class="pl-pick-sub">{itself ? 'This playlist' : has ? 'Already in it' : plural(p.tracks.length, 'track')}</span>
                    </span>
                    {has && <Icon name="check" size={20} />}
                  </button>
                );
              })}
            </div>
            <SheetCancel onClose={close} />
          </>
        )}
      </div>
    </div>
  );
}
