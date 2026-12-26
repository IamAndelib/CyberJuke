import { useRef } from 'preact/hooks';
import { useModal, useSheetContent } from '../useModal';
import { confirmRequest } from '../nav';

/**
 * M3: a confirm sheet (same look as the track menu) for actions that can't easily be
 * taken back: the confirming button names what happens ("Clear 12 tracks"). Focus starts on
 * [Cancel], the safe choice (WAI-ARIA's alert dialog), except for information ([ConfirmRequest.info]).
 */
export function ConfirmSheet() {
  const req = confirmRequest.value;
  const sheet = useRef<HTMLDivElement>(null);
  const r = useSheetContent(req, sheet);
  const close = () => (confirmRequest.value = null);
  useModal(req != null, sheet);
  return (
    <div class={'sheet-wrap' + (req ? ' open' : '')} aria-hidden={!req} inert={!req}>
      <div class="scrim" onClick={close} />
      <div
        class="sheet confirm-sheet"
        ref={sheet}
        role={r?.info ? 'dialog' : 'alertdialog'}
        aria-modal="true"
        aria-label={r?.title ?? 'Confirm'}
        aria-describedby={r?.body ? 'confirm-body' : undefined}
        data-testid="confirm-sheet"
      >
        {r && (
          <>
            <div class="sheet-head confirm-head">
              <div class="row-text">
                <div class="row-title">{r.title}</div>
                {r.body && (
                  <div class="row-artist confirm-body" id="confirm-body">
                    {r.body}
                  </div>
                )}
              </div>
            </div>
            <button
              class="sheet-item confirm-ok"
              onClick={() => {
                close();
                void r.run();
              }}
              data-testid="confirm-ok"
            >
              <span class="sheet-text">{r.confirm}</span>
            </button>
            <SheetCancel onClose={close} testid="confirm-cancel" first={!r.info} label={r.info ? 'Close' : 'Cancel'} />
          </>
        )}
      </div>
    </div>
  );
}

/**
 * A sheet's [Cancel] (an information sheet's [Close]): only the word is the button (its press, its tap); the strip it sits in isn't.
 * [first]: focus starts on it when the sheet opens (useModal).
 */
export function SheetCancel({ onClose, testid, first, label = 'Cancel' }: { onClose: () => void; testid?: string; first?: boolean; label?: string }) {
  return (
    <div class="sheet-cancel">
      <button type="button" class="link-btn" onClick={onClose} data-testid={testid} data-autofocus={first || undefined}>
        [{label}]
      </button>
    </div>
  );
}
