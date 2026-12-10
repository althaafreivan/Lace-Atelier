import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
  fullWidth = false,
}: SegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [thumb, setThumb] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.id === value),
  );

  const measureThumb = () => {
    const btn = btnRefs.current[activeIdx];
    if (!btn) return;
    const nextLeft = btn.offsetLeft;
    const nextWidth = btn.offsetWidth;
    setThumb((prev) =>
      prev.ready && prev.left === nextLeft && prev.width === nextWidth
        ? prev
        : { left: nextLeft, width: nextWidth, ready: true },
    );
  };

  useLayoutEffect(() => {
    measureThumb();
  }, [activeIdx, options.length, size]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureThumb());
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeIdx, options.length]);

  const heightPx = size === 'sm' ? '24px' : '26px';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      style={{
        backgroundColor: 'var(--bg-well)',
        border: '1px solid var(--border-subtle)',
        padding: '2px',
        borderRadius: 'var(--radius-md)',
      }}
      className={`relative inline-flex items-center select-none ${
        fullWidth ? 'w-full' : ''
      }`}
    >
      {thumb.ready && thumb.width > 0 && (
        <div
          aria-hidden="true"
          style={{
            width: `${thumb.width}px`,
            height: `calc(${heightPx} - 4px)`,
            transform: `translate3d(${thumb.left - 2}px, 0, 0)`,
            backgroundColor: 'var(--bg-control-active)',
            borderRadius: 'var(--radius-sm)',
            transition:
              'transform var(--dur-spatial) var(--ease-crisp), width var(--dur-spatial) var(--ease-crisp)',
          }}
          className="pointer-events-none absolute top-[2px] left-[2px]"
        />
      )}

      {options.map((opt, idx) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            style={{
              height: `calc(${heightPx} - 4px)`,
              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              borderRadius: 'var(--radius-sm)',
            }}
            className={`ui-control relative z-10 flex items-center justify-center whitespace-nowrap px-2.5 text-[11px] font-medium ${
              fullWidth ? 'flex-1' : ''
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
