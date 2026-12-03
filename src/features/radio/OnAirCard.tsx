import { useRef, useState } from 'preact/hooks';
import { online } from '../../core/network';
import { currentPlaysOffline, currentTrack, isPlaying, onAir } from '../../player';
import { scanPick, stationFreq } from '../../player/radio';
import { radioBand } from '../../stores/prefs';
import { OFFLINE_REASON_ID } from '../../ui/components/OfflineLine';
import { Icon } from '../../ui/icons';
import { openOrPlay, tuneStation } from '../../ui/playAll';
import { onAirLabel } from './onAir';

/** A second Scan this soon is the tail of a double tap (as a track row's, M9). */
const SCAN_DOUBLE_TAP_MS = 500;

/**
 * The top of the Radio tab, in Home's hero look: the station on air and what it plays, or with
 * none "Feeling lucky?". Scan tunes in a random station of the band in view, never the one on air,
 * as its row does. With none on air the whole card is Scan, as Home's is Shuffle; on air it holds
 * two buttons: the text, which does what that station's row does, and Scan, the round one.
 */
export function OnAirCard() {
  const [busy, setBusy] = useState(false);
  const lastScan = useRef(-Infinity);
  const on = onAir.value;
  const t = on && currentTrack.value;
  // Offline, as a station row: Scan always needs the network; the station on air only while its track still plays.
  const scanOff = !online.value;
  const textOff = !online.value && !currentPlaysOffline.value;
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
      {/* A no-break space before the ·, so a wrapped line never starts with it (as OFFLINE.banner). */}
      <span class="hero-sub">{t ? `${t.title}\u00a0· ${t.artist}` : 'Tunes to a random station'}</span>
    </>
  );
  const icon = busy ? <span class="spinner big" /> : <Icon name="refresh" size={32} />;
  const scanProps = {
    onClick: () => void scan(),
    'aria-label': 'Scan: tune to a random station',
    'aria-busy': busy,
    'aria-disabled': scanOff || undefined,
    'aria-describedby': scanOff ? OFFLINE_REASON_ID : undefined,
    'data-testid': 'radio-scan',
  };
  return (
    <div class="dos" data-testid="radio-card">
      {on ? (
        <div class="hero dos-frame radio-card">
          <button
            class={'hero-text' + (textOff ? ' off' : '')}
            onClick={openOrPlay}
            aria-disabled={textOff || undefined}
            aria-label={onAirLabel(on, t || null, isPlaying.value)}
            data-testid="radio-onair"
          >
            {text}
          </button>
          <button class={'hero-btn' + (scanOff ? ' off' : '')} {...scanProps}>
            {icon}
          </button>
        </div>
      ) : (
        <button class={'hero dos-frame' + (scanOff ? ' off' : '')} {...scanProps}>
          <span class="hero-text">{text}</span>
          <span class="hero-btn" aria-hidden="true">
            {icon}
          </span>
        </button>
      )}
      <div class="dos-shadow" aria-hidden="true" />
    </div>
  );
}
