import { useEffect } from 'preact/hooks';
import { online } from '../../core/network';
import { canStartPlayback, currentPlaysOffline, isPlaying, player } from '../../player';
import { BAND_NAMES, STATIONS, stationById, stationFreq, stationLabel, stationOfTrackId, stationQueue, stationTracks, type Band, type Station } from '../../player/radio';
import type { Track } from '../../data/model';
import { radioBand, type RadioBand } from '../../stores/prefs';
import { Icon } from '../../ui/icons';
import { Rail, type RailItem } from '../../ui/components/Rail';
import { Screen } from '../../ui/components/Screen';
import { askConfirm, nowPlayingOpen, stationToShow, useSearchContext } from '../../ui/nav';
import { playAll, radio, tuneStation } from '../../ui/playAll';
import { plural } from '../../core/text';
import { onAir } from './onAir';

const BANDS: readonly Band[] = ['ym', 'zm'];

const BAND_ITEMS: RailItem<RadioBand>[] = [
  { id: 'all', label: 'All', testid: 'radio-band-all' },
  { id: 'ym', label: 'YM', testid: 'radio-band-ym' },
  { id: 'zm', label: 'ZM', testid: 'radio-band-zm' },
];

/** Every station track, for Here on this tab: built the first time Search asks. */
let allStationTracks: Track[] | null = null;
const allTracks = () => (allStationTracks ??= STATIONS.flatMap((s) => stationTracks(s)));

/**
 * Tune in: a fresh round of the station, then the next ones (player/radio). The station that's
 * on already doesn't restart: playing, Now Playing opens; paused, it plays (as a track row does,
 * so offline a refused play opens nothing). Any other station needs the network.
 */
function tuneIn(s: Station): void {
  if (onAir.peek() === s) {
    if (isPlaying.peek()) nowPlayingOpen.value = true;
    else void player.play();
    return;
  }
  // Offline it is refused ("No carrier"), as its dimmed row says, even with a song of it saved.
  void tuneStation(s);
}

/**
 * A station song found with Here: its station, as tuning in plays it (a round, then the next
 * ones), the round starting with that song.
 */
function playStationTrack(t: Track): void {
  const s = stationOfTrackId(t.id);
  if (!s || !canStartPlayback()) return;
  void playAll([t, ...stationQueue(s, t.ytId).filter((x) => x.id !== t.id)], { shuffle: false, ctx: radio(stationLabel(s)) });
}

function showInfo(s: Station): void {
  askConfirm({
    title: `${s.callsign} · ${stationFreq(s)}`,
    body: `${plural(s.tracks.length, 'track')} · ${s.desc}`,
    // On air, a tap opens Now Playing, or paused plays it on (tuneIn).
    confirm: onAir.peek() !== s ? `Tune in to ${s.callsign}` : isPlaying.peek() ? 'Open Now Playing' : 'Play',
    run: () => tuneIn(s),
    info: true,
  });
}

function StationRow({ s, on }: { s: Station; on: boolean }) {
  const freq = stationFreq(s);
  // Offline, as a track row (TrackRow): a station needs the network, so it dims; only the one on
  // air stays bright while its track still plays. A tap on a dimmed one is refused with the
  // reason; ⓘ still opens.
  const off = !online.value && !(on && currentPlaysOffline.value);
  const playing = on && isPlaying.value;
  return (
    <li class={'row station' + (on ? ' is-current' : '') + (off ? ' off' : '')} data-testid="station" data-station={s.id} aria-current={on || undefined}>
      <button
        class="row-main"
        aria-disabled={off || undefined}
        onClick={() => tuneIn(s)}
        aria-label={on ? `${s.callsign}, ${freq}, on air${playing ? ': open Now Playing' : ', paused: tap to play'}` : `Tune in to ${s.callsign}, ${freq}`}
        data-testid="station-tune"
      >
        <span class="station-freq" aria-hidden="true">
          {freq}
        </span>
        <div class="row-text">
          <div class="row-title" data-testid="station-callsign">
            {s.callsign}
          </div>
          <div class="row-artist">{s.tagline}</div>
        </div>
        {on && (
          <span class="station-on" data-testid="station-on">
            <Icon name="radio" size={20} />
          </span>
        )}
      </button>
      <button class="icon-btn row-more" aria-label={`About ${s.callsign}`} aria-haspopup="dialog" onClick={() => showInfo(s)} data-testid="station-info">
        <Icon name="info" />
      </button>
    </li>
  );
}

/** Frames to wait for the closing Now Playing to let go of the tab (it stays inert a moment) before giving up. */
const SHOW_FRAMES = 60;

/**
 * Now Playing's "On Signal Radio" asked for a station (openStation): once its row can take focus,
 * it is scrolled to and focused. A band the filter hides is chosen first, and stays, as if tapped.
 */
function useStationToShow(): void {
  const id = stationToShow.value;
  useEffect(() => {
    if (!id) return;
    const band = stationById(id)?.band;
    if (band && radioBand.peek() !== 'all') radioBand.value = band;
    let frames = SHOW_FRAMES;
    let raf = 0;
    const show = () => {
      const b = document.querySelector<HTMLElement>(`[data-station="${CSS.escape(id)}"] [data-testid="station-tune"]`);
      if (b && !b.closest('[inert]')) {
        b.scrollIntoView({ block: 'center' });
        b.focus({ preventScroll: true });
      } else if (frames-- > 0) {
        raf = requestAnimationFrame(show);
        return;
      }
      stationToShow.value = null;
    };
    show();
    return () => cancelAnimationFrame(raf);
  }, [id]);
}

/** The Radio tab: Signal Radio's stations, by band and frequency. */
export function Radio() {
  useSearchContext({ label: 'Signal Radio', tracks: allTracks, play: playStationTrack });
  useStationToShow();
  const on = onAir.value;
  const band = radioBand.value;
  return (
    <Screen
      testid="screen-radio"
      title="Signal Radio"
      subtitle="by hyphen8d"
      scrollKey="radio"
      right={
        <div class="rail-slot">
          <Rail items={BAND_ITEMS} value={band} onChange={(v) => (radioBand.value = v)} kind="radio" label="Band" testid="radio-band" />
        </div>
      }
    >
      {(band === 'all' ? BANDS : [band]).map((b) => {
        const stations = STATIONS.filter((s) => s.band === b);
        return (
          <section key={b} data-testid={`band-${b}`} aria-labelledby={`band-${b}-title`}>
            <div class="section-head">
              <h2 class="section-title" id={`band-${b}-title`}>
                {BAND_NAMES[b]}
              </h2>
              <span class="dim small">{plural(stations.length, 'station')}</span>
            </div>
            <ul class="list">
              {stations.map((s) => (
                <StationRow key={s.id} s={s} on={s === on} />
              ))}
            </ul>
          </section>
        );
      })}
    </Screen>
  );
}
