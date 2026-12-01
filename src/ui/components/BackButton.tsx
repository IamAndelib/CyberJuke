import { Icon } from '../icons';
import { pageBack } from '../nav';
import { afterPress } from '../press';

/** A page's Back arrow, "Back" everywhere: shows its press, then leaves (`onBack`, by default as Back: the page on top, or back from a jump that landed on it). */
export function BackButton({ testid, onBack = pageBack }: { testid: string; onBack?: () => void }) {
  return (
    <button class="icon-btn" aria-label="Back" onClick={(e) => afterPress(e.currentTarget, () => void onBack())} data-testid={testid}>
      <Icon name="back" />
    </button>
  );
}
