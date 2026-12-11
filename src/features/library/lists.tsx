/** Library's long lists, shared by Liked and Local: A–Z sections, songs A–Z, and the order row. */
import type { Signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useMemo } from 'preact/hooks';
import type { Track } from '../../data/model';
import type { PlayContext } from '../../player/types';
import { groupAZ } from '../../ui/azSections';
import { AZHead } from '../../ui/components/GridSort';
import { Rail } from '../../ui/components/Rail';
import { TrackRow } from '../../ui/components/TrackRow';
import { takeSections, useChunks } from '../../ui/useChunks';
import { useRowPlayer } from '../../ui/components/TrackList';
import { listKey } from '../../ui/playAll';

/** [items] under A–Z letter heads, as on Genres and Artists (the fast scroller reads them); an Unknown one under "?" at the end. */
export function AZSections<T>({
  items,
  name,
  unknown = () => false,
  children,
}: {
  items: readonly T[];
  name: (x: T) => string;
  unknown?: (x: T) => boolean;
  children: (xs: T[]) => ComponentChildren;
}) {
  const rest = items.filter(unknown);
  const sections = [
    ...groupAZ(
      items.filter((x) => !unknown(x)),
      name,
    ),
    ...(rest.length ? [{ letter: '?', items: rest }] : []),
  ];
  return (
    <>
      {sections.map((sec) => (
        <section class="az-section" key={sec.letter} data-letter={sec.letter}>
          <AZHead letter={sec.letter} />
          {children(sec.items)}
        </section>
      ))}
    </>
  );
}

/** Songs A–Z under letters; a tap plays them all in this order. Rendered in chunks, the rest in idle time (the scroller reaches all of them). */
export function SongsAZ({
  tracks,
  ctx,
  testid,
  inLocal,
  dimUnsaved,
  glow,
}: {
  tracks: Track[];
  ctx: PlayContext;
  testid: string;
  inLocal?: boolean;
  dimUnsaved?: boolean;
  glow?: string;
}) {
  const { shown, sentinel, more } = useChunks(tracks.length, `${testid}:az`, undefined, { fill: true });
  const play = useRowPlayer(tracks, ctx);
  // Grouped once per list (the tracks come sorted A–Z, so the rows keep their index), then cut
  // to what is shown: not sorted again as each chunk comes in.
  const sections = useMemo(() => groupAZ(tracks, (t) => t.title), [tracks]);
  let at = 0;
  return (
    <div data-testid={testid}>
      {takeSections(sections, shown).map((sec) => {
        const from = at;
        at += sec.items.length;
        return (
          <section class="az-section" key={sec.letter} data-letter={sec.letter}>
            <AZHead letter={sec.letter} />
            <ul class="list">
              {sec.items.map((t, i) => (
                <TrackRow key={t.id} track={t} index={from + i} inLocal={inLocal} dimUnsaved={dimUnsaved} glow={glow} list={listKey(ctx)} onPlay={play} />
              ))}
            </ul>
          </section>
        );
      })}
      {more ? <div ref={sentinel} class="list-foot" aria-hidden="true" /> : <div class="list-foot end">— end of tape —</div>}
    </div>
  );
}

/** Newest | A–Z (songs), or Most songs | A–Z (albums, artists): [prefix]-order-<id> test ids. */
const orders = <T extends string>(prefix: string, first: 'newest' | 'songs'): { id: T; label: string; testid: string }[] => [
  { id: first as T, label: first === 'newest' ? 'Newest' : 'Most tracks', testid: `${prefix}-order-${first}` },
  { id: 'az' as T, label: 'A–Z', testid: `${prefix}-order-az` },
];

/** A list's order on the right, and how many there are on the left (Liked's count is its subtitle already). */
export function OrderRow<T extends string>({ count, prefix, first, order }: { count?: string; prefix: string; first: 'newest' | 'songs'; order: Signal<T> }) {
  return (
    <div class="local-order">
      {count && (
        <span class="dim small" data-testid={`${prefix}-count`}>
          {count}
        </span>
      )}
      <Rail<T> items={orders<T>(prefix, first)} value={order.value} onChange={(v) => (order.value = v)} kind="radio" label="Order" testid={`${prefix}-order`} />
    </div>
  );
}
