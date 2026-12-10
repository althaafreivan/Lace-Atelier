import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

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
  const [coords, setCoords] = useState<{ top: number; left: number; transform: string }>({
    top: 0,
    left: 0,
    transform: 'translate(-50%, 0)',
  });
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  useLayoutEffect(() => {
    if (!visible || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const pad = 8;
    if (side === 'right') {
      setCoords({
        top: Math.max(16, Math.min(window.innerHeight - 16, rect.top + rect.height * 0.5)),
        left: Math.min(window.innerWidth - 180, rect.right + pad),
        transform: 'translate(0, -50%)',
      });
    } else if (side === 'left') {
      setCoords({
        top: Math.max(16, Math.min(window.innerHeight - 16, rect.top + rect.height * 0.5)),
        left: Math.max(180, rect.left - pad),
        transform: 'translate(-100%, -50%)',
      });
    } else if (side === 'top') {
      setCoords({
        top: Math.max(28, rect.top - pad),
        left: Math.max(60, Math.min(window.innerWidth - 60, rect.left + rect.width * 0.5)),
        transform: 'translate(-50%, -100%)',
      });
    } else {
      setCoords({
        top: Math.min(window.innerHeight - 28, rect.bottom + pad),
        left: Math.max(60, Math.min(window.innerWidth - 60, rect.left + rect.width * 0.5)),
        transform: 'translate(-50%, 0)',
      });
    }
  }, [visible, side]);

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

  return (
    <div
      ref={triggerRef}
      className="relative inline-flex"
      onMouseEnter={show}
      onMouseLeave={hide}
      onPointerDown={hide}
    >
      {children}
      {visible &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              transform: coords.transform,
              zIndex: 'var(--z-tooltip)',
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-default)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
            }}
            className="ui-popover pointer-events-none flex items-center gap-1.5 whitespace-nowrap px-2 py-1 text-[11px] font-medium"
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
          </div>,
          document.body,
        )}
    </div>
  );
}
