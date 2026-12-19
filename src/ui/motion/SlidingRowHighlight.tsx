import {
  memo,
  useId,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type RefObject,
} from 'react';
import { motionDriver } from './motionDriver';
import { SPRING_SNAPPY, type SpringConfig } from './spring';
import { useReducedMotion } from './useReducedMotion';

const BASE_HEIGHT_PX = 28;

export function computeRowHighlightTarget(
  rowTop: number,
  rowHeight: number,
  containerTop: number,
  containerScrollTop: number,
  baseHeight = BASE_HEIGHT_PX,
): { y: number; scaleY: number } {
  const safeBase = Math.max(1, Number.isFinite(baseHeight) ? baseHeight : BASE_HEIGHT_PX);
  const safeRowH = Number.isFinite(rowHeight) && rowHeight > 0 ? rowHeight : safeBase;
  const safeRowTop = Number.isFinite(rowTop) ? rowTop : 0;
  const safeContainerTop = Number.isFinite(containerTop) ? containerTop : 0;
  const safeScroll = Number.isFinite(containerScrollTop) ? containerScrollTop : 0;
  return {
    y: safeRowTop - safeContainerTop + safeScroll,
    scaleY: Math.max(0.25, safeRowH / safeBase),
  };
}

export interface SlidingRowHighlightProps {
  activeKey: string | number | null;
  containerRef: RefObject<HTMLElement | null>;
  getActiveRow: () => HTMLElement | null;
  spring?: SpringConfig;
  insetX?: number;
  borderRadius?: string;
  backgroundColor?: string;
  dataTestId?: string;
  style?: CSSProperties;
}

/**
 * Single GPU-composited sliding hover bar for menus, layers, and history lists.
 * Animates exclusively via translate3d(0, y, 0) scaleY(sy) and opacity.
 */
export const SlidingRowHighlight = memo(function SlidingRowHighlight({
  activeKey,
  containerRef,
  getActiveRow,
  spring = SPRING_SNAPPY,
  insetX = 0,
  borderRadius = '8px',
  backgroundColor = 'rgba(255, 255, 255, 0.075)',
  dataTestId,
  style,
}: SlidingRowHighlightProps) {
  const id = useId();
  const barRef = useRef<HTMLDivElement | null>(null);
  const wasVisibleRef = useRef(false);
  const reducedMotion = useReducedMotion();
  const getActiveRowRef = useRef(getActiveRow);
  getActiveRowRef.current = getActiveRow;

  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return;
    motionDriver.register(
      id,
      el,
      { x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0, opacity: 0 },
      {
        spring,
        composeTransform: (v) =>
          `translate3d(0, ${v.y.toFixed(2)}px, 0) scaleY(${v.scaleY.toFixed(5)})`,
      },
    );
    return () => {
      motionDriver.unregister(id);
    };
  }, [id, spring]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const row = activeKey === null ? null : getActiveRowRef.current();

    if (!container || !row || activeKey === null) {
      wasVisibleRef.current = false;
      motionDriver.animateTo(id, { opacity: 0 }, { spring, reducedMotion });
      return;
    }

    const rowRect = row.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const target = computeRowHighlightTarget(
      rowRect.top,
      rowRect.height,
      containerRect.top,
      container.scrollTop,
      BASE_HEIGHT_PX,
    );

    if (!wasVisibleRef.current || reducedMotion) {
      motionDriver.snapTo(id, { y: target.y, scaleY: target.scaleY });
      motionDriver.animateTo(id, { opacity: 1 }, { spring, reducedMotion });
    } else {
      motionDriver.animateTo(
        id,
        { y: target.y, scaleY: target.scaleY, opacity: 1 },
        { spring, reducedMotion },
      );
    }
    wasVisibleRef.current = true;
  }, [activeKey, containerRef, id, reducedMotion, spring]);

  return (
    <div
      ref={barRef}
      aria-hidden="true"
      data-testid={dataTestId}
      style={{
        position: 'absolute',
        top: 0,
        left: `${insetX}px`,
        right: `${insetX}px`,
        height: `${BASE_HEIGHT_PX}px`,
        borderRadius,
        backgroundColor,
        transformOrigin: '0 0',
        pointerEvents: 'none',
        zIndex: 0,
        opacity: 0,
        ...style,
      }}
    />
  );
});
