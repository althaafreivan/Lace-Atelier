import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SPRING_SNAPPY, SpringPresence, type MotionValues } from '../motion';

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
  const [coords, setCoords] = useState<{ top: number; left: number; baseX: number; baseY: number }>({
    top: 0,
    left: 0,
    baseX: -50,
    baseY: 0,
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
        baseX: 0,
        baseY: -50,
      });
    } else if (side === 'left') {
      setCoords({
        top: Math.max(16, Math.min(window.innerHeight - 16, rect.top + rect.height * 0.5)),
        left: Math.max(180, rect.left - pad),
        baseX: -100,
        baseY: -50,
      });
    } else if (side === 'top') {
      setCoords({
        top: Math.max(28, rect.top - pad),
        left: Math.max(60, Math.min(window.innerWidth - 60, rect.left + rect.width * 0.5)),
        baseX: -50,
        baseY: -100,
      });
    } else {
      setCoords({
        top: Math.min(window.innerHeight - 28, rect.bottom + pad),
        left: Math.max(60, Math.min(window.innerWidth - 60, rect.left + rect.width * 0.5)),
        baseX: -50,
        baseY: 0,
      });
    }
  }, [visible, side]);

  const composeTransform = useCallback(
    (v: MotionValues) =>
      `translate3d(${coords.baseX}%, ${coords.baseY}%, 0) translate3d(${v.x.toFixed(2)}px, ${v.y.toFixed(2)}px, 0) scale3d(${v.scaleX.toFixed(4)}, ${v.scaleY.toFixed(4)}, 1)`,
    [coords.baseX, coords.baseY],
  );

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
      {typeof document !== 'undefined' &&
        createPortal(
          <SpringPresence
            present={visible}
            spring={SPRING_SNAPPY}
            from={{ x: 0, y: 2, scale: 0.96, opacity: 0 }}
            composeTransform={composeTransform}
            role="tooltip"
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              zIndex: 'var(--z-tooltip)',
              backgroundColor: 'var(--surface-solid-3)',
              boxShadow: 'var(--shadow-float-sm), var(--specular-hairline)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
              pointerEvents: 'none',
            }}
            className="flex items-center gap-1.5 whitespace-nowrap px-2 py-1 text-[11px] font-medium"
          >
            <span>{label}</span>
            {shortcut && (
              <kbd
                style={{
                  backgroundColor: 'var(--bg-control)',
                  borderRadius: '3px',
                  color: 'var(--text-secondary)',
                  fontFamily: 'var(--font-mono)',
                }}
                className="px-1 py-0.2 text-[10px]"
              >
                {shortcut}
              </kbd>
            )}
          </SpringPresence>,
          document.body,
        )}
    </div>
  );
}
