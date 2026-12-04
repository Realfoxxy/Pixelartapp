import { useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Popover } from './Popover';
import { MinusIcon, PlusIcon } from './icons';

/* Controls of the tool options bar: every one is a 44 px touch target, no keyboard needed. */

export function Group({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="opt-group" role="group" aria-label={label}>
      {label && <span className="panel-label">{label}</span>}
      {children}
    </div>
  );
}

/** A two-state (or n-state) segmented control: one pressed button per value. */
export function Segmented<T extends string | number | boolean>({
  value,
  items,
  onChange,
}: {
  value: T;
  /** With an icon the button shows only the icon; the label is its tooltip and name. */
  items: { value: T; label: string; icon?: ComponentType }[];
  onChange: (v: T) => void;
}) {
  return (
    <span className="segmented">
      {items.map((it) => (
        <button
          key={String(it.value)}
          type="button"
          className={`btn${it.icon ? ' icon' : ''}${value === it.value ? ' active' : ''}`}
          aria-pressed={value === it.value}
          aria-label={it.icon ? it.label : undefined}
          title={it.label}
          onClick={() => onChange(it.value)}
        >
          {it.icon ? <it.icon /> : it.label}
        </button>
      ))}
    </span>
  );
}

export function Toggle({
  on,
  label,
  onChange,
  title,
}: {
  on: boolean;
  label: string;
  onChange: (on: boolean) => void;
  /** Tooltip (default: the label). */
  title?: string;
}) {
  return (
    <button
      type="button"
      className={`btn opt-toggle${on ? ' active' : ''}`}
      aria-pressed={on}
      title={title ?? label}
      onClick={() => onChange(!on)}
    >
      {label}
    </button>
  );
}

/**
 * A number without the on-screen keyboard: - value + ; tapping the value opens presets and a
 * slider. Values are clamped and whole.
 */
export function NumberPicker({
  label,
  value,
  min,
  max,
  presets,
  onChange,
  showLabel = true,
  unit = '',
  name,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  presets: readonly number[];
  onChange: (v: number) => void;
  showLabel?: boolean;
  unit?: string;
  /** data-opt attribute for tests. */
  name?: string;
}) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const set = (v: number) => {
    if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, Math.round(v))));
  };
  return (
    <div className="opt-group" role="group" aria-label={label} data-opt={name}>
      {showLabel && <span className="panel-label">{label}</span>}
      <button
        type="button"
        className="btn icon"
        aria-label={`${label} −`}
        title={`${label} −`}
        disabled={value <= min}
        onClick={() => set(value - 1)}
      >
        <MinusIcon />
      </button>
      <button
        ref={btn}
        type="button"
        className={`btn opt-value mono${open ? ' active' : ''}`}
        aria-label={`${label}: ${value}${unit}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={label}
        onClick={() => setOpen(!open)}
      >
        {value}
        {unit}
      </button>
      <button
        type="button"
        className="btn icon"
        aria-label={`${label} +`}
        title={`${label} +`}
        disabled={value >= max}
        onClick={() => set(value + 1)}
      >
        <PlusIcon />
      </button>
      {open && (
        <Popover anchor={btn} label={label} onClose={() => setOpen(false)}>
          <div className="preset-chips">
            {presets
              .filter((p) => p >= min && p <= max)
              .map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`btn mono${p === value ? ' active' : ''}`}
                  aria-pressed={p === value}
                  onClick={() => {
                    set(p);
                    setOpen(false);
                  }}
                >
                  {p}
                  {unit}
                </button>
              ))}
          </div>
          <input
            type="range"
            className="opt-range wide"
            min={min}
            max={max}
            value={value}
            aria-label={label}
            onChange={(e) => set(Number(e.target.value))}
          />
        </Popover>
      )}
    </div>
  );
}
