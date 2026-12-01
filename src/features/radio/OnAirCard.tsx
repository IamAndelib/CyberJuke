import { useRef, useState } from 'preact/hooks';
import { online } from '../../core/network';
import { currentPlaysOffline, currentTrack, isPlaying } from '../../player';
import { scanPick, stationFreq } from '../../player/radio';
import { radioBand } from '../../stores/prefs';
import { Icon } from '../../ui/icons';
import { tuneStation } from '../../ui/playAll';
import { onAir, tapOnAir } from './onAir';

/** A second Scan this soon is the tail of a double tap (as a track row's, M9). */
const SCAN_DOUBLE_TAP_MS = 500;

/**
 * The top of the Radio tab, in Home's hero look: the station on air and what it plays, or with
 * none "Feeling lucky?". The round button scans: a random station of the band in view, never the
 * one on air, tuned in as its row does. The text, on air, does what that station's row does;
 * with none, it scans too.
 */
export function OnAirCard() {
  const [busy, setBusy] = useState(false);
  const lastScan = useRef(-Infinity);
  const on = onAir.value;
  const t = on && currentTrack.value;
  // Offline, as a station row: Scan always needs the network; the station on air only while its track still plays.
  const scanOff = !online.value;
  const textOff = !online.value && !(on && currentPlaysOffline.value);
  const scan = async () => {
    const now = performance.now();
    if (busy || now - lastScan.current < SCAN_DOUBLE_TAP_MS) return;
    lastScan.current = now;
    setBusy(true);
    try {
      // Offline it is refused ("No carrier"), as a station row's tap.
      await tuneStation(scanPick(radioBand.peek(), onAir.peek()));
    } finally {
      setBusy(false);
    }
  };
  const text = (
    <>
      <span class="hero-kicker">{on ? `On air · ${stationFreq(on)}` : 'Feeling lucky?'}</span>
      <span class="hero-title">{on ? on.callsign : 'Scan the dial'}</span>
      <span class="hero-sub">{t ? `${t.title} · ${t.artist}` : 'Tunes to a random station'}</span>
    </>
  );
  return (
    <div class="dos">
      <div class={'hero dos-frame radio-card' + (on ? ' is-on' : '')} data-testid="radio-card">
        {on ? (
          <button
            class={'hero-text' + (textOff ? ' off' : '')}
            onClick={tapOnAir}
            aria-disabled={textOff || undefined}
            aria-label={`${on.callsign}, ${stationFreq(on)}, on air${t ? `, ${t.title} by ${t.artist}` : ''}${isPlaying.value ? ': open Now Playing' : ', paused: tap to play'}`}
            data-testid="radio-onair"
          >
            {text}
          </button>
        ) : (
          // Pointer only: Scan is the button that says so to a screen reader.
          <span class={'hero-text' + (textOff ? ' off' : '')} onClick={() => void scan()} data-testid="radio-onair">
            {text}
          </span>
        )}
        <button
          class={'hero-btn' + (scanOff ? ' off' : '')}
          onClick={() => void scan()}
          aria-label="Scan: tune to a random station"
          aria-busy={busy}
          aria-disabled={scanOff || undefined}
          data-testid="radio-scan"
        >
          {busy ? <span class="spinner big" /> : <Icon name="refresh" size={32} />}
        </button>
      </div>
      <div class="dos-shadow" aria-hidden="true" />
    </div>
  );
}
