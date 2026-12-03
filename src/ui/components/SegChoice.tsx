import type { ComponentChildren } from 'preact';
import { arrowChoice } from '../arrowChoice';

/**
 * A segmented radio group (Settings): one stop for Tab, the arrows choose.
 * `three` is the three-column grid; `wide` marks an option that spans the row.
 */
export function SegChoice<T extends string | number>({
  options,
  value,
  onChange,
  text,
  testid,
  wide,
  three,
  groupTestid,
  label,
  labelledBy,
  describedBy,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  text: (v: T) => ComponentChildren;
  /** Each option's test id is `${testid}-${value}`. */
  testid: string;
  wide?: (v: T) => boolean;
  three?: boolean;
  groupTestid?: string;
  label?: string;
  labelledBy?: string;
  describedBy?: string;
}) {
  return (
    <div
      class={'seg-grid' + (three ? ' three' : '')}
      role="radiogroup"
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      onKeyDown={arrowChoice(options, value, onChange)}
      data-testid={groupTestid}
    >
      {options.map((v) => (
        <button
          key={v}
          role="radio"
          aria-checked={value === v}
          tabIndex={value === v ? 0 : -1}
          class={(value === v ? 'on' : '') + (wide?.(v) ? ' wide' : '')}
          onClick={() => onChange(v)}
          data-value={v}
          data-testid={`${testid}-${v}`}
        >
          {text(v)}
        </button>
      ))}
    </div>
  );
}
