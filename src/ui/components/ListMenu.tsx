import { useRef } from 'preact/hooks';
import type { Track } from '../../data/model';
import { plural } from '../../core/text';
import { online } from '../../core/network';
import { loadThis } from '../../core/offlineText';
import { addToQueue } from '../addToQueue';
import { Icon } from '../icons';
import { afterNaming, listMenuFor, type ListMenuRequest } from '../nav';
import { toast } from '../../stores/toast';
import { useModal, useSheetContent } from '../useModal';
import { addListToPlaylist } from './AddToPlaylistSheet';
import { SheetCancel } from './ConfirmSheet';
import { Cover } from './Music';

/**
 * A whole list's ⋯ items (an album, a playlist): Add to queue, its tracks in order at the bottom of Queued by you,
 * and Add to playlist (`from`, the playlist itself, isn't offered). `close` closes the sheet first.
 */
export function ListActions({
  name,
  tracks,
  from,
  all,
  close,
}: {
  name: string;
  tracks: Track[];
  from?: string;
  all?: ListMenuRequest['all'];
  close: () => void;
}) {
  // The whole list: with pages still to come (a Global album or playlist), loaded first.
  const whole = async () => {
    close();
    if (!all) return { tracks, complete: true };
    const w = await all();
    // Held on a cover, nothing had loaded, and none could (an error, or the connection dropped meanwhile).
    if (!w.tracks.length) toast(`Couldn't load “${name}”`);
    return w;
  };
  return (
    <>
      <button
        class="sheet-item"
        disabled={!tracks.length && !all}
        onClick={async () => {
          const w = await whole();
          if (w.tracks.length) addToQueue(w.tracks, { count: true, loaded: !w.complete });
        }}
        data-testid="list-add-queue"
      >
        <Icon name="addQueue" size={20} /> Add to queue
      </button>
      <button
        class="sheet-item"
        disabled={!tracks.length && !all}
        onClick={async () => {
          const w = await whole();
          if (w.tracks.length) afterNaming(() => addListToPlaylist(name, w, from));
        }}
        data-testid="list-add-playlist"
      >
        <Icon name="playlistAdd" size={20} /> Add to playlist
      </button>
    </>
  );
}

/** An album's ⋯: its cover and name, Add to queue and Add to playlist. */
export function ListMenu() {
  const req = listMenuFor.value;
  const sheet = useRef<HTMLDivElement>(null);
  const r = useSheetContent(req, sheet);
  const close = () => (listMenuFor.value = null);
  useModal(req != null, sheet);
  // Offline with nothing loaded, nothing can be added: the actions are off from the start.
  const unloadable = !!r && !r.tracks.length && !online.value;
  return (
    <div class={'sheet-wrap' + (req ? ' open' : '')} aria-hidden={!req} inert={!req}>
      <div class="scrim" onClick={close} />
      <div
        class="sheet"
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-label={r?.kind === 'playlist' ? 'Playlist options' : r?.kind === 'artist' ? 'Artist options' : 'Album options'}
        data-testid="list-menu"
      >
        {r && (
          <>
            <div class="sheet-head">
              <Cover url={r.cover} size="sm" />
              <div class="row-text">
                <div class="row-title">{r.title}</div>
                {/* Held on a cover, its tracks may not have loaded yet: what it is, or offline, that they can't load now. */}
                <div class="row-artist">{r.tracks.length || !r.all ? plural(r.tracks.length, 'track') : unloadable ? loadThis(r.kind) : r.label}</div>
              </div>
            </div>
            <ListActions name={r.title} tracks={r.tracks} all={unloadable ? undefined : r.all} close={close} />
            <SheetCancel onClose={close} />
          </>
        )}
      </div>
    </div>
  );
}
