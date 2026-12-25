/** A track's ⋯ menu and the credited-artist chooser, as sheets over any screen. */
import { useEffect, useRef } from 'preact/hooks';
import { playWanted, queueView, shuffleOn, type UpItem } from '../../player';
import { block } from '../../stores/block';
import { settings } from '../../stores/library';
import { removeFromPlaylistWithUndo, removeRecentWithUndo, toggleLikeWithToast } from '../../stores/undo';
import { moveInPlaylist, playlistHas, playlistShown } from '../../stores/playlists';
import { Icon } from '../../ui/icons';
import {
  RECENTLY_PLAYED,
  artistChoice,
  sleepSheetOpen,
  focusCurrentPage,
  menuFromGrip,
  menuPlaylist,
  menuRow,
  menuTrack,
  nowPlayingOpen,
  openArtistPage,
  openLocalPage,
  playlistEditing,
} from '../../ui/nav';
import { openExternal, openPost, youtubeUrl } from '../../ui/links';
import { isSignedIn } from '../../data/auth';
import { creditedArtists, type CreditedArtist } from '../../data/artists';
import { artistChannels } from '../../stores/artistChannels';
import { isGlobal, isLocal, type Track } from '../../data/model';
import { localPlaceOf } from '../../stores/local';
import { addToPlaylist } from '../../ui/components/AddToPlaylistSheet';
import { addToQueue } from '../../ui/addToQueue';
import { closePlayer } from '../../ui/playerShown';
import { hasAudio } from '../../core/guards';
import { Art } from '../../ui/components/Art';
import { SheetCancel } from '../../ui/components/ConfirmSheet';
import { Marquee } from './Marquee';
import { moveRow, movesOf, refocusAfterMenu, removeWithUndo } from './UpNext';
import { refocusNextRow, useModal, useSheetContent } from '../../ui/useModal';
import { useLiked } from '../../ui/useFavs';
import { shareTrack } from '../../ui/share';
import { startRadio } from '../../ui/playAll';
import { stationOfTrackId } from '../../player/radio';
import { useSleepCountdown } from './SleepTimer';

/** A credited artist's page; with their channel known, it opens by that channel, not by a name search. */
export function openCredited(a: CreditedArtist): void {
  if (a.channelId) artistChannels.remember(a.name, a.channelId);
  openArtistPage(a.name);
}

/** Small sheet listing a track's credited artists (from Now Playing). */
export function ArtistChooser() {
  const open = artistChoice.value;
  const sheet = useRef<HTMLDivElement>(null);
  const artists = useSheetContent(open, sheet);
  useModal(open != null, sheet);
  const close = () => (artistChoice.value = null);
  return (
    <div class={'sheet-wrap' + (open ? ' open' : '')} aria-hidden={!open} inert={!open}>
      <div class="scrim" onClick={close} />
      <div class="sheet" ref={sheet} role="dialog" aria-modal="true" aria-label="Choose an artist" data-testid="artist-chooser">
        {artists && (
          <>
            <div class="sheet-head">
              <span class="section-title">Artists</span>
            </div>
            {artists.map((a) => (
              <button key={a.name} class="sheet-item" onClick={() => openCredited(a)} data-testid="chooser-artist">
                <Icon name="artists" size={20} /> <span class="sheet-text">{a.name}</span>
              </button>
            ))}
            <SheetCancel onClose={close} />
          </>
        )}
      </div>
    </div>
  );
}

// ---- Track ⋯ menu ------------------------------------------------------------------

export function TrackMenu() {
  const open = menuTrack.value;
  const sheet = useRef<HTMLDivElement>(null);
  const t = useSheetContent(open, sheet);
  useModal(open != null, sheet);
  const close = () => (menuTrack.value = null);
  const fav = useLiked(t?.id);
  const sleepLeft = useSleepCountdown(open != null);
  // A track still being looked up (nothing to play yet) can't be queued, shared or liked.
  const known = hasAudio(t);
  // A local song has nothing to share or open elsewhere: Add to queue, Add to playlist and Like.
  const local = isLocal(t);
  const place = local && t ? localPlaceOf(t.id) : undefined;
  // Start radio follows Autoplay as a tapped song does (D28): with it off, it would play one song and stop, so it's hidden.
  // A station's song keeps it: it tunes in to its station (playAll.startRadio), which plays on with Autoplay off too.
  // Similar Jukebox songs need the login.
  const radio = stationOfTrackId(t?.id) != null || (!local && settings.value.autoplay && (isSignedIn.value || (!!t && isGlobal(t))));
  // Now Playing's own ⋯ for the playing song: it plays already, so neither Add to queue nor a Remove (D29).
  const held = menuRow.value?.track === t ? menuRow.value : null;
  const playing = held?.playing === true;
  const view = queueView.value;
  const rows = view.runs.flatMap((r) => r.rows);
  // Held on a row of Now Playing's Up next (U3): a Remove too, for that row as the queue has it now. It
  // says "Remove from queue" for a row under Queued by you, else "Remove from Up next". Gone from there
  // (it started playing, or the queue moved), the menu closes rather than act on another song.
  const row = held && !playing ? rows.find((u) => !u.playing && u.index === held.index && u.track.id === held.track.id) : undefined;
  // A song waiting under Queued by you, by its id: only a Remove (from queue, or from Up next for a held
  // list row of the same song), never Add to queue, which would move the waiting copy to the bottom of the run (QB2).
  // It removes the row held, else the first waiting copy.
  const waiting = playing ? undefined : rows.find((u) => u.kind === 'q' && u.track.id === t?.id);
  const removable = row ?? waiting;
  // Opened by a tap on a row's drag handle (TalkBack, which can't drag), it moves the row one place, as a drag would,
  // the playing one too; focus then goes back to the handle. Held or from ⋯, the handle is enough: no Move up or Move down.
  const fromGrip = menuFromGrip.value;
  const gripRow = held && fromGrip ? rows.find((u) => u.index === held.index && u.track.id === held.track.id) : undefined;
  const moves = gripRow ? movesOf(view, shuffleOn.value, gripRow) : null;
  const up = moves?.items[moves.at - 1];
  const down = moves?.items[moves.at + 1];
  const move = (to: UpItem) => {
    if (gripRow && moves) moveRow(gripRow, to, moves.kind, 'grip');
    close();
  };
  // Whether the song waited when this menu opened: once it leaves (it starts playing), the menu
  // closes rather than turn Remove into Add under a finger, as a held row's menu does.
  const opened = useRef<{ t: Track | null; waiting: boolean }>({ t: null, waiting: false });
  if (opened.current.t !== open) opened.current = { t: open, waiting: !!waiting };
  useEffect(() => {
    // From a handle: so does a row that started or stopped playing, whose menu is another now (D29).
    if (open && ((held && !playing && !row) || (opened.current.waiting && !waiting) || (held && fromGrip && gripRow?.playing !== held.playing))) close();
  });
  // The held Up next row goes, or is queued (a suggestion moves, a list song's row shifts down): focus follows to the row next to it, as after ✕.
  const leaves = (it: UpItem) => {
    if (it === row) refocusAfterMenu(it);
  };
  const add = () => {
    if (row) leaves(row);
    if (t) addToQueue([t]);
    close();
  };
  // Opened on one of your playlists' pages (a row held, or its ⋯): Remove from it, with Undo, as Edit tracks' ✕.
  const pl = menuPlaylist.value && t && playlistHas(menuPlaylist.value, t.id) ? playlistShown(menuPlaylist.value) : null;
  // While its tracks are edited, a tap on the handle opens this menu (TalkBack): Move up and Move down move it there.
  const at = pl && fromGrip && playlistEditing.value === pl.id ? pl.tracks.findIndex((x) => x.id === t?.id) : -1;
  const moveBy = (by: -1 | 1) => {
    if (pl && t) moveInPlaylist(pl.id, t.id, by);
    close();
  };
  return (
    <div class={'sheet-wrap' + (open ? ' open' : '')} aria-hidden={!open} inert={!open}>
      <div class="scrim" onClick={close} />
      <div class="sheet" ref={sheet} role="dialog" aria-modal="true" aria-label="Track options" data-testid="track-menu">
        {t && (
          <>
            <div class="sheet-head">
              <Art track={t} size="sm" />
              <div class="row-text">
                {/* A long title scrolls, as Now Playing's does, while the menu shows. */}
                <div class="row-title">
                  <Marquee text={t.title} active={open != null} />
                </div>
                <div class="row-artist">{t.artist}</div>
              </div>
            </div>
            {radio && (
              <button
                class="sheet-item"
                onClick={() => {
                  if (t) void startRadio(t);
                  close();
                }}
                disabled={!known}
                data-testid="menu-start-radio"
              >
                <Icon name="radio" size={20} /> Start radio
              </button>
            )}
            {/* Now Playing's own ⋯: the sleep timer (P1), with what's left of it. */}
            {playing && (
              <button
                class="sheet-item"
                onClick={() => {
                  close();
                  sleepSheetOpen.value = true;
                }}
                data-testid="menu-sleep"
              >
                <Icon name="sleep" size={20} /> Sleep timer{sleepLeft && ` · ${sleepLeft}`}
              </button>
            )}
            {!waiting && !playing && (
              <button class="sheet-item" onClick={add} disabled={!known} data-testid="menu-add-queue">
                <Icon name="addQueue" size={20} /> Add to queue
              </button>
            )}
            {removable && (
              <button
                class="sheet-item"
                onClick={() => {
                  leaves(removable);
                  removeWithUndo(removable);
                  close();
                }}
                data-testid="menu-remove-queue"
              >
                <Icon name="close" size={20} /> {removable.kind === 'q' ? 'Remove from queue' : 'Remove from Up next'}
              </button>
            )}
            {(up || at > 0) && (
              <button class="sheet-item" onClick={() => (up ? move(up) : moveBy(-1))} data-testid="menu-move-up">
                <Icon name="up" size={20} /> Move up
              </button>
            )}
            {(down || (pl && at >= 0 && at < pl.tracks.length - 1)) && (
              <button class="sheet-item" onClick={() => (down ? move(down) : moveBy(1))} data-testid="menu-move-down">
                <Icon name="down" size={20} /> Move down
              </button>
            )}
            <button class="sheet-item" onClick={() => addToPlaylist(t)} disabled={!known} data-testid="menu-add-playlist">
              <Icon name="playlistAdd" size={20} /> Add to playlist
            </button>
            {pl && (
              <button
                class="sheet-item"
                onClick={() => {
                  refocusNextRow();
                  removeFromPlaylistWithUndo(pl.id, t.id);
                  close();
                }}
                data-testid="menu-remove-playlist"
              >
                <Icon name="close" size={20} /> <span class="sheet-text">Remove from {pl.name}</span>
              </button>
            )}
            {menuPlaylist.value === RECENTLY_PLAYED && (
              <button
                class="sheet-item"
                onClick={() => {
                  refocusNextRow();
                  removeRecentWithUndo(t);
                  close();
                }}
                data-testid="menu-remove-recent"
              >
                <Icon name="close" size={20} /> <span class="sheet-text">Remove from Recently played</span>
              </button>
            )}
            {!local && (
              <button
                class="sheet-item"
                onClick={() => {
                  close();
                  void shareTrack(t);
                }}
                disabled={!known}
                data-testid="menu-share"
              >
                <Icon name="share" size={20} /> Share
              </button>
            )}
            <button
              class="sheet-item"
              onClick={() => {
                toggleLikeWithToast(t);
                close();
              }}
              disabled={!known}
              data-testid="menu-like"
            >
              <Icon name={fav ? 'heart' : 'heartOutline'} size={20} /> {fav ? 'Unlike' : 'Like'}
            </button>
            {/* A local song: its album and artist here on the phone (as Gramophone's and Auxio's menus). */}
            {place?.album && (
              <button class="sheet-item" onClick={() => openLocalPage('localAlbum', place.album!)} data-testid="menu-go-album">
                <Icon name="grid" size={20} /> Go to album
              </button>
            )}
            {place && (
              <button class="sheet-item" onClick={() => openLocalPage('localArtist', place.artist)} data-testid="menu-go-artist">
                <Icon name="artists" size={20} /> Go to artist
              </button>
            )}
            {!local &&
              creditedArtists(t).map((a) => (
                <button key={a.name} class="sheet-item" onClick={() => openCredited(a)} data-testid="menu-more-by">
                  <Icon name="artists" size={20} /> <span class="sheet-text">More by {a.name}</span>
                </button>
              ))}
            {block.degraded.value && t.ytId && (
              <button
                class="sheet-item"
                onClick={() => {
                  openExternal(youtubeUrl(t.ytId));
                  close();
                }}
                data-testid="menu-open-youtube"
              >
                <Icon name="external" size={20} /> <span class="sheet-text">Open in YouTube</span>
              </button>
            )}
            {!isGlobal(t) && t.postUrl && (
              <button
                class="sheet-item"
                onClick={() => {
                  openPost(t.postUrl);
                  close();
                }}
                data-testid="menu-open-post"
              >
                <Icon name="external" size={20} /> <span class="sheet-text">Open post{t.by ? ` by @${t.by}` : ''}</span>
              </button>
            )}
            {/* Paused, the playing song's ⋯ closes the player too: the mini player's swipe, for TalkBack and keyboards. */}
            {held?.playing && !playWanted.value && (
              <button
                class="sheet-item"
                onClick={() => {
                  close();
                  nowPlayingOpen.value = false;
                  closePlayer();
                  // The menu's opener (in Now Playing) and the mini player are gone: the page's title, as a page closing does.
                  focusCurrentPage();
                }}
                data-testid="menu-close-player"
              >
                <Icon name="close" size={20} /> Close player
              </button>
            )}
            <SheetCancel onClose={close} />
          </>
        )}
      </div>
    </div>
  );
}
