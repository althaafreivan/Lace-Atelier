import { useRef } from 'react';
import { SPRING_SNAPPY, SharedPillIndicator } from '../motion';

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

  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.id === value),
  );

  const heightPx = size === 'sm' ? '24px' : '26px';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      style={{
        backgroundColor: 'var(--bg-well)',
        boxShadow: 'inset 0 1px 2px rgba(0, 0, 0, 0.32), var(--specular-hairline-subtle)',
        padding: '2px',
        borderRadius: 'var(--radius-md)',
      }}
      className={`relative inline-flex items-center select-none ${
        fullWidth ? 'w-full' : ''
      }`}
    >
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

      <SharedPillIndicator
        activeKey={value}
        containerRef={containerRef}
        getActiveElement={() => btnRefs.current[activeIdx]}
        spring={SPRING_SNAPPY}
        style={{
          backgroundColor: 'var(--bg-control-active)',
          boxShadow: 'var(--specular-hairline)',
          borderRadius: 'var(--radius-sm)',
        }}
      />
    </div>
  );
}
