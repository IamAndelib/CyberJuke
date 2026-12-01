import { computed } from '@preact/signals';
import { isPlaying, player, playContext } from '../../player';
import { stationPlaying, type Station } from '../../player/radio';
import { nowPlayingOpen } from '../../ui/nav';

/** The station playing now (its list, started on the Radio tab, with its seed one of its tracks), or null. */
export const onAir = computed<Station | null>(() => stationPlaying(playContext.value, player.state.value.seed?.id));

/** A tap on the station on air (its row, the card): playing, Now Playing opens; paused, it plays on (as a track row does). */
export function tapOnAir(): void {
  if (isPlaying.peek()) nowPlayingOpen.value = true;
  else void player.play();
}
