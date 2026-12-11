/** An Off/On switch, in sentence case as every label (Crossfade's Off too); [describedBy] names the row's description, so a screen reader reads it with the switch. */
export function Toggle({
  on,
  onChange,
  label,
  describedBy,
  testid,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  describedBy?: string;
  testid: string;
}) {
  return (
    <button
      class={'toggle' + (on ? ' on' : '')}
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-describedby={describedBy}
      onClick={() => onChange(!on)}
      data-testid={testid}
    >
      <span class="toggle-opt off">Off</span>
      <span class="toggle-opt on">On</span>
    </button>
  );
}
