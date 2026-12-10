import { useEffect, useRef, useState, type ReactNode } from 'react';

let lastTooltipHideTimestamp = 0;
const WARMUP_DELAY_MS = 350;
const WARM_CHAIN_WINDOW_MS = 500;

export interface ProTooltipProps {
  label: string;
  shortcut?: string;
  side?: 'top' | 'bottom' | 'right' | 'left';
  children: ReactNode;
}

export function ProTooltip({
  label,
  shortcut,
  side = 'bottom',
  children,
}: ProTooltipProps) {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  const show = () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    const elapsedSinceLastHide = Date.now() - lastTooltipHideTimestamp;
    const delay = elapsedSinceLastHide <= WARM_CHAIN_WINDOW_MS ? 0 : WARMUP_DELAY_MS;
    if (delay === 0) {
      setVisible(true);
      return;
    }
    timerRef.current = setTimeout(() => {
      setVisible(true);
      timerRef.current = null;
    }, delay);
  };

  const hide = () => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (visible) {
      lastTooltipHideTimestamp = Date.now();
    }
    setVisible(false);
  };

  const posClass =
    side === 'right'
      ? 'left-full top-1/2 ml-2 -translate-y-1/2'
      : side === 'left'
        ? 'right-full top-1/2 mr-2 -translate-y-1/2'
        : side === 'top'
          ? 'bottom-full left-1/2 mb-1.5 -translate-x-1/2'
          : 'top-full left-1/2 mt-1.5 -translate-x-1/2';

  return (
    <div
      className="relative inline-flex"
      onMouseEnter={show}
      onMouseLeave={hide}
      onPointerDown={hide}
    >
      {children}
      {visible && (
        <div
          role="tooltip"
          style={{
            zIndex: 'var(--z-tooltip)',
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-default)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--text-primary)',
          }}
          className={`ui-popover pointer-events-none absolute flex items-center gap-1.5 whitespace-nowrap px-2 py-1 text-[11px] font-medium ${posClass}`}
        >
          <span>{label}</span>
          {shortcut && (
            <kbd
              style={{
                backgroundColor: 'var(--bg-control)',
                border: '1px solid var(--border-subtle)',
                borderRadius: '3px',
                color: 'var(--text-secondary)',
                fontFamily: 'var(--font-mono)',
              }}
              className="px-1 py-0.2 text-[10px]"
            >
              {shortcut}
            </kbd>
          )}
        </div>
      )}
    </div>
  );
}
