import { Icon } from '../icons';
import { popPage } from '../nav';
import { afterPress } from '../press';

/** A page's Back arrow, "Back" everywhere: shows its press, then leaves (`onBack`, by default the page on top). */
export function BackButton({ testid, onBack = popPage }: { testid: string; onBack?: () => void }) {
  return (
    <button class="icon-btn" aria-label="Back" onClick={(e) => afterPress(e.currentTarget, () => void onBack())} data-testid={testid}>
      <Icon name="back" />
    </button>
  );
}
