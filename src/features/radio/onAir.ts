import type { Track } from '../../data/model';
import { stationFreq, type Station } from '../../player/radio';

/** The screen-reader label of the station on air (its row, the card): what a tap does, and with `t` the song it plays. */
export const onAirLabel = (s: Station, t: Track | null | undefined, playing: boolean): string =>
  `${s.callsign}, ${stationFreq(s)}, on air${t ? `, ${t.title} by ${t.artist}` : ''}${playing ? ': open Now Playing' : ', paused: tap to play'}`;
