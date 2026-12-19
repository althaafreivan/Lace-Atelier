import {
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type RefObject,
} from 'react';
import { motionDriver } from './motionDriver';
import { SPRING_SNAPPY, type SpringConfig } from './spring';
import { useReducedMotion } from './useReducedMotion';

export interface PillRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FlipTransitionResult {
  startX: number;
  startY: number;
  startScaleX: number;
  startScaleY: number;
  targetX: number;
  targetY: number;
  width: number;
  height: number;
}

export function computeFlipTransition(
  prev: PillRect | null,
  next: PillRect,
): FlipTransitionResult {
  const safeW = Number.isFinite(next.width) && next.width > 0 ? next.width : 1;
  const safeH = Number.isFinite(next.height) && next.height > 0 ? next.height : 1;
  const safeNextX = Number.isFinite(next.x) ? next.x : 0;
  const safeNextY = Number.isFinite(next.y) ? next.y : 0;

  if (!prev) {
    return {
      startX: safeNextX,
      startY: safeNextY,
      startScaleX: 1,
      startScaleY: 1,
      targetX: safeNextX,
      targetY: safeNextY,
      width: safeW,
      height: safeH,
    };
  }

  const prevW = Number.isFinite(prev.width) && prev.width > 0 ? prev.width : safeW;
  const prevH = Number.isFinite(prev.height) && prev.height > 0 ? prev.height : safeH;
  const prevX = Number.isFinite(prev.x) ? prev.x : safeNextX;
  const prevY = Number.isFinite(prev.y) ? prev.y : safeNextY;

  return {
    startX: prevX,
    startY: prevY,
    startScaleX: prevW / safeW,
    startScaleY: prevH / safeH,
    targetX: safeNextX,
    targetY: safeNextY,
    width: safeW,
    height: safeH,
  };
}

export interface SharedPillIndicatorProps {
  activeKey: string | number;
  containerRef: RefObject<HTMLElement | null>;
  getActiveElement: () => HTMLElement | null;
  spring?: SpringConfig;
  className?: string;
  style?: CSSProperties;
}

export const SharedPillIndicator = memo(function SharedPillIndicator({
  activeKey,
  containerRef,
  getActiveElement,
  spring = SPRING_SNAPPY,
  className = '',
  style,
}: SharedPillIndicatorProps) {
  const id = useId();
  const pillRef = useRef<HTMLDivElement | null>(null);
  const lastRectRef = useRef<PillRect | null>(null);
  const hasMountedRef = useRef(false);
  const reducedMotion = useReducedMotion();
  const getActiveRef = useRef(getActiveElement);
  getActiveRef.current = getActiveElement;

  const measureActiveRect = (): PillRect | null => {
    const target = getActiveRef.current();
    const container = containerRef.current;
    if (!target || !container) return null;
    const width = target.offsetWidth;
    const height = target.offsetHeight;
    if (width <= 0 || height <= 0) return null;
    return {
      x: target.offsetLeft,
      y: target.offsetTop,
      width,
      height,
    };
  };

  useLayoutEffect(() => {
    const el = pillRef.current;
    if (!el) return;
    motionDriver.register(id, el, { x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0 }, { spring });
    return () => {
      motionDriver.unregister(id);
    };
  }, [id, spring]);

  useLayoutEffect(() => {
    const el = pillRef.current;
    const next = measureActiveRect();
    if (!el || !next) return;

    let visualPrev = lastRectRef.current;
    if (hasMountedRef.current && visualPrev) {
      const liveValues = motionDriver.getTrackValues(id);
      if (liveValues) {
        visualPrev = {
          x: liveValues.x,
          y: liveValues.y,
          width: visualPrev.width * liveValues.scaleX,
          height: visualPrev.height * liveValues.scaleY,
        };
      }
    }

    const flip = computeFlipTransition(hasMountedRef.current ? visualPrev : null, next);

    el.style.width = `${flip.width}px`;
    el.style.height = `${flip.height}px`;
    el.style.opacity = '1';

    if (!hasMountedRef.current || reducedMotion) {
      motionDriver.snapTo(id, {
        x: flip.targetX,
        y: flip.targetY,
        scaleX: 1,
        scaleY: 1,
      });
    } else {
      motionDriver.animateTo(
        id,
        {
          x: flip.targetX,
          y: flip.targetY,
          scaleX: 1,
          scaleY: 1,
        },
        {
          spring,
          from: {
            x: flip.startX,
            y: flip.startY,
            scaleX: flip.startScaleX,
            scaleY: flip.startScaleY,
          },
          reducedMotion,
        },
      );
    }

    lastRectRef.current = next;
    hasMountedRef.current = true;
  }, [activeKey, id, reducedMotion, spring]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const el = pillRef.current;
      const next = measureActiveRect();
      if (!el || !next) return;
      el.style.width = `${next.width}px`;
      el.style.height = `${next.height}px`;
      motionDriver.snapTo(id, {
        x: next.x,
        y: next.y,
        scaleX: 1,
        scaleY: 1,
      });
      lastRectRef.current = next;
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [containerRef, id]);

  return (
    <div
      ref={pillRef}
      aria-hidden="true"
      data-shared-pill="true"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        opacity: 0,
        transformOrigin: '0 0',
        pointerEvents: 'none',
        ...style,
      }}
      className={className}
    />
  );
});
