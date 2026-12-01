import { useRef, type CSSProperties, type KeyboardEvent } from 'react';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Pointer-draggable area returning normalised (x, y) in 0–1. Touch, pen and mouse. */
export function DragArea({
  className,
  style,
  onChange,
  onKey,
  label,
  children,
}: {
  className: string;
  style?: CSSProperties;
  onChange: (x: number, y: number) => void;
  onKey?: (e: KeyboardEvent<HTMLDivElement>) => void;
  label: string;
  children?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const report = (clientX: number, clientY: number) => {
    const r = ref.current!.getBoundingClientRect();
    onChange(clamp01((clientX - r.left) / r.width), clamp01((clientY - r.top) / r.height));
  };
  return (
    <div
      ref={ref}
      className={className}
      style={style}
      role="slider"
      aria-label={label}
      tabIndex={0}
      onKeyDown={onKey}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        report(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) report(e.clientX, e.clientY);
      }}
    >
      {children}
    </div>
  );
}
