import { computed } from '@preact/signals';
import { player, playContext } from '../../player';
import { stationPlaying, type Station } from '../../player/radio';

/** The station playing now (its list, started on the Radio tab, with its seed one of its tracks), or null. */
export const onAir = computed<Station | null>(() => stationPlaying(playContext.value, player.state.value.seed?.id));
