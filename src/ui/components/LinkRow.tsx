import type { ComponentChildren } from 'preact';
import { Icon, type IconName } from '../icons';
import { afterPress } from '../press';
import type { longPressTo } from './TrackRow';

/** A list's mark: an outlined square with its icon, a label, not a missing picture. */
export const ListTile = ({ icon }: { icon: IconName }) => (
  <div class="lib-tile" aria-hidden="true">
    <Icon name={icon} size={24} />
  </div>
);

/** A row that opens a page: its picture, name and a line under it, a chevron. */
export function LinkRow({
  art,
  title,
  sub,
  onOpen,
  held,
  testid,
  nameTestid,
}: {
  art: ComponentChildren;
  title: string;
  sub: ComponentChildren;
  onOpen: () => void;
  /** What holding it does. */
  held?: ReturnType<typeof longPressTo> | undefined;
  testid: string;
  nameTestid?: string | undefined;
}) {
  return (
    <li class="row lib-row">
      <button class="row-main" {...held} onClick={(e) => afterPress(e.currentTarget, onOpen)} data-testid={testid}>
        <div class="row-art">{art}</div>
        <div class="row-text">
          <div class="row-title" data-testid={nameTestid}>
            {title}
          </div>
          <div class="row-artist">{sub}</div>
        </div>
        <Icon name="chevron" size={16} class="lib-chev" />
      </button>
    </li>
  );
}
