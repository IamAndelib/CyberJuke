import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { Track } from '../../data/model';
import { deletePlaylist, moveInPlaylist, playlistShown, renamePlaylist, restorePlaylist } from '../../stores/playlists';
import { glow } from '../../stores/glow';
import { toast } from '../../stores/toast';
import { removeFromPlaylistWithUndo } from '../../stores/undo';
import { Art } from '../../ui/components/Art';
import { BackButton } from '../../ui/components/BackButton';
import { SheetCancel } from '../../ui/components/ConfirmSheet';
import { Mosaic } from '../../ui/components/Mosaic';
import { Screen } from '../../ui/components/Screen';
import { EmptyState, PlayShuffle, Tracks } from '../../ui/components/TrackList';
import { ListActions } from '../../ui/components/ListMenu';
import { Icon } from '../../ui/icons';
import { askConfirm, askName, openMenu, openUserPlaylist, playlistEditing as editing, playlistMenuFor, popPage, useSearchContext } from '../../ui/nav';
import { dragRow, holdStill } from '../../ui/rowDrag';
import { haptic } from '../../ui/haptics';
import { list } from '../../ui/playAll';
import { BrowseJukebox } from './Library';
import { useModal, useSheetContent } from '../../ui/useModal';
import { plural } from '../../core/text';

/**
 * A song's row while editing: its art and names, then ✕ and the handle (⋮⋮, Up next's): held, then dragged, it moves
 * the song (ui/rowDrag); focused, ↑ ↓ move it; a tap opens the song's menu, with Move up and Move down (TalkBack).
 */
function EditRow({ id, name, track, at, cancelDrag }: { id: string; name: string; track: Track; at: number; cancelDrag: { current: () => void } }) {
  const g = glow.value;
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    // The arrow keys move the song, never the page.
    e.preventDefault();
    moveInPlaylist(id, track.id, e.key === 'ArrowUp' ? -1 : 1);
  };
  return (
    <li
      class={'row pl-edit-row' + (g?.scope === `playlist:${id}` && g.ids.has(track.id) ? ' moved' : '')}
      data-testid="pl-edit-row"
      data-track-id={track.id}
      data-section="playlist"
    >
      <div class="row-main">
        <div class="row-art">
          <Art track={track} size="sm" />
        </div>
        <div class="row-text">
          <div class="row-title" data-testid="track-title">
            {track.title}
          </div>
          <div class="row-artist">{track.artist}</div>
        </div>
      </div>
      <div class="pl-edit-actions">
        <button
          class="icon-btn"
          onClick={() => removeFromPlaylistWithUndo(id, track.id)}
          aria-label={`Remove ${track.title} from ${name}`}
          data-testid="pl-remove"
        >
          <Icon name="close" size={20} />
        </button>
        <button
          class="icon-btn grip"
          aria-label={`Move ${track.title}`}
          aria-haspopup="dialog"
          onPointerDown={(e) => (cancelDrag.current = dragRow(e, (to) => moveInPlaylist(id, track.id, to - at), haptic))}
          onTouchMove={holdStill}
          onKeyDown={onKey}
          onClick={() => openMenu(track, null, id, true)}
          data-role="grip"
          data-testid="pl-drag"
        >
          <Icon name="grip" size={20} />
        </button>
      </div>
    </li>
  );
}

/** One of your playlists: its mosaic, name and count, Play and Shuffle, the songs; ⋯ for Add to queue or a playlist, Edit tracks, Rename, Delete. */
export function PlaylistPage({ id }: { id: string }) {
  const p = playlistShown(id);
  const isEditing = editing.value === id;
  useSearchContext({ label: p?.name ?? 'Playlist', key: `playlist:${id}`, tracks: () => playlistShown(id)?.tracks ?? [] });
  // Leaving the page ends editing.
  useEffect(() => () => void (editing.value === id && (editing.value = null)), [id]);
  // Editing over ([Done], Android back): focus (TalkBack, a keyboard) goes to ⋯, where it began, not lost with the rows.
  const more = useRef<HTMLButtonElement>(null);
  // A drag under way ends where it started once the songs change under it (an Undo, a sign-out).
  const cancelDrag = useRef<() => void>(() => {});
  const shownTracks = p?.tracks;
  useLayoutEffect(() => cancelDrag.current(), [shownTracks]);
  const wasEditing = useRef(isEditing);
  useEffect(() => {
    if (wasEditing.current && !isEditing) more.current?.focus({ preventScroll: true });
    wasEditing.current = isEditing;
  }, [isEditing]);
  if (!p)
    return (
      <Screen testid="screen-playlist" title="Playlist" left={<BackButton testid="playlist-back" />}>
        <EmptyState title="This playlist is gone" />
      </Screen>
    );
  const tracks = p.tracks;
  const ctx = list(p.name, `playlist:${id}`);
  return (
    <Screen
      testid="screen-playlist"
      class="album-screen"
      title={p.name}
      subtitle="Playlist"
      left={<BackButton testid="playlist-back" />}
      right={
        isEditing ? (
          <button class="link-btn pl-done" onClick={() => (editing.value = null)} data-testid="pl-done">
            [Done]
          </button>
        ) : (
          <button
            ref={more}
            class="icon-btn"
            onClick={() => (playlistMenuFor.value = id)}
            aria-label={`More options for ${p.name}`}
            aria-haspopup="dialog"
            data-testid="pl-more"
          >
            <Icon name="more" />
          </button>
        )
      }
      scrollKey={`playlist:${id}`}
    >
      <div class="album-head">
        <div class="dos album-cover">
          <div class="dos-frame">
            <Mosaic tracks={tracks} size="lg" />
          </div>
          <div class="dos-shadow" aria-hidden="true" />
        </div>
        <div class="album-info">
          <h2 class="album-title" data-testid="pl-title">
            {p.name}
          </h2>
          <div class="dim small pl-count" data-testid="pl-count">
            <span>Playlist ·</span> <span>{plural(tracks.length, 'track')}</span>
          </div>
        </div>
      </div>
      {tracks.length === 0 ? (
        <EmptyState title="No tracks yet" testid="pl-empty">
          Add tracks with <Icon name="playlistAdd" size={16} /> on Now Playing or in a track's ⋯ menu.
          <BrowseJukebox />
        </EmptyState>
      ) : isEditing ? (
        <ul class="list" data-testid="pl-edit-list">
          {tracks.map((t, i) => (
            <EditRow key={t.id} id={id} name={p.name} track={t} at={i} cancelDrag={cancelDrag} />
          ))}
        </ul>
      ) : (
        <>
          <PlayShuffle tracks={tracks} ctx={ctx} testid="pl" />
          <div data-testid="pl-list">
            <Tracks tracks={tracks} ctx={ctx} glow={`playlist:${id}`} playlist={id} chunkKey={`playlist:${id}`} />
          </div>
          <div class="list-foot end">— end of tape —</div>
        </>
      )}
    </Screen>
  );
}

/** A playlist's ⋯: its mosaic and name, then Add to queue, Add to playlist, Edit tracks, Rename and Delete playlist. */
export function PlaylistMenu() {
  const id = playlistMenuFor.value;
  const p = id ? playlistShown(id) : null;
  const sheet = useRef<HTMLDivElement>(null);
  const r = useSheetContent(p, sheet);
  const close = () => (playlistMenuFor.value = null);
  useModal(p != null, sheet);
  return (
    <div class={'sheet-wrap' + (p ? ' open' : '')} aria-hidden={!p} inert={!p}>
      <div class="scrim" onClick={close} />
      <div class="sheet" ref={sheet} role="dialog" aria-modal="true" aria-label="Playlist options" data-testid="pl-menu">
        {r && (
          <>
            <div class="sheet-head">
              <Mosaic tracks={r.tracks} size="sm" />
              <div class="row-text">
                <div class="row-title">{r.name}</div>
                <div class="row-artist">{plural(r.tracks.length, 'track')}</div>
              </div>
            </div>
            <ListActions name={r.name} tracks={r.tracks} from={r.id} close={close} />
            {r.tracks.length > 0 && (
              <button
                class="sheet-item"
                onClick={() => {
                  close();
                  // Held in Library: its page first (on it already, nothing changes).
                  openUserPlaylist(r.id);
                  editing.value = r.id;
                }}
                data-testid="pl-edit"
              >
                <Icon name="reorder" size={20} /> Edit tracks
              </button>
            )}
            <button
              class="sheet-item"
              onClick={() => {
                close();
                askName({ title: 'Rename playlist', initial: r.name, confirm: 'Rename', run: (n) => void renamePlaylist(r.id, n) });
              }}
              data-testid="pl-rename"
            >
              <Icon name="pencil" size={20} /> Rename playlist
            </button>
            <button
              class="sheet-item"
              onClick={() => {
                close();
                // A big step: it asks first, and Undo can still bring it back.
                askConfirm({
                  title: `Delete ${r.name}?`,
                  ...(r.tracks.length > 0 && { body: `Only the playlist goes. Its ${plural(r.tracks.length, 'track')} stay everywhere else.` }),
                  confirm: 'Delete playlist',
                  run: () => {
                    const gone = deletePlaylist(r.id);
                    // From its page, back to Library (held in Library, at its root, nothing to pop).
                    popPage();
                    if (gone) toast(`Deleted ${r.name}`, undefined, { label: 'Undo', run: () => restorePlaylist(gone) });
                  },
                });
              }}
              data-testid="pl-delete"
            >
              <Icon name="bin" size={20} /> Delete playlist
            </button>
            <SheetCancel onClose={close} />
          </>
        )}
      </div>
    </div>
  );
}
