import { useRef } from 'preact/hooks';
import type { Track } from '../../data/model';
import { playlistHas, playlists, playlistsShown } from '../../stores/playlists';
import { addToPlaylistWithToast, createWithSongsWithUndo } from '../../stores/undo';
import { Icon } from '../icons';
import { addToPlaylistFor, askName, menuTrack, type AddRequest } from '../nav';
import { useModal, useSheetContent } from '../useModal';
import { plural } from '../../core/text';
import { SheetCancel } from './ConfirmSheet';
import { Mosaic } from './Mosaic';

/** New playlist with the request's songs in it: you stay where you are, and Undo takes them out (the playlist stays). */
function newPlaylistWith(r: AddRequest): void {
  askName({ title: 'New playlist', note: `With ${r.label}`, confirm: 'Create', run: (name) => void createWithSongsWithUndo(name, r.tracks) });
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

/** Add to playlist for a whole album or playlist (its ⋯); `from`, the playlist itself, isn't offered. */
export function addListToPlaylist(name: string, tracks: Track[], from?: string): void {
  ask({ tracks, label: `${name} · ${plural(tracks.length, 'track')}`, from });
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
                const has = !itself && r.tracks.every((t) => playlistHas(p.id, t.id));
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
