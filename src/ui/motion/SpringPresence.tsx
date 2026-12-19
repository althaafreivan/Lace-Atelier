import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  defaultComposeTransform,
  motionDriver,
  type MotionTransformComposer,
} from './motionDriver';
import { SPRING_FLUID, SPRING_SNAPPY, type SpringConfig } from './spring';
import { useReducedMotion } from './useReducedMotion';

export interface OriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface OriginPoint {
  x: number;
  y: number;
}

export function computeTransformOrigin(
  elementRect: OriginRect,
  originRect?: OriginRect | null,
  originPoint?: OriginPoint | null,
  fallback = '50% 50%',
): string {
  if (
    !Number.isFinite(elementRect.width) ||
    !Number.isFinite(elementRect.height) ||
    elementRect.width <= 0 ||
    elementRect.height <= 0
  ) {
    return fallback;
  }

  let targetX: number;
  let targetY: number;
  if (originPoint && Number.isFinite(originPoint.x) && Number.isFinite(originPoint.y)) {
    targetX = originPoint.x;
    targetY = originPoint.y;
  } else if (
    originRect &&
    Number.isFinite(originRect.left) &&
    Number.isFinite(originRect.top)
  ) {
    targetX = originRect.left + originRect.width * 0.5;
    targetY = originRect.top + originRect.height * 0.5;
  } else {
    return fallback;
  }

  const ox = Math.max(-48, Math.min(elementRect.width + 48, targetX - elementRect.left));
  const oy = Math.max(-48, Math.min(elementRect.height + 48, targetY - elementRect.top));
  return `${ox.toFixed(1)}px ${oy.toFixed(1)}px`;
}

export interface SpringPose {
  x?: number;
  y?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  rotate?: number;
  opacity?: number;
}

export interface SpringPresenceProps {
  present: boolean;
  spring?: SpringConfig;
  from?: SpringPose;
  exit?: SpringPose;
  originRect?: OriginRect | null;
  originPoint?: OriginPoint | null;
  fallbackOrigin?: string;
  composeTransform?: MotionTransformComposer;
  className?: string;
  style?: CSSProperties;
  dataTestId?: string;
  role?: string;
  ariaLive?: 'off' | 'polite' | 'assertive';
  onExitComplete?: () => void;
  children: ReactNode;
}

const DEFAULT_FROM: Required<Pick<SpringPose, 'x' | 'y' | 'scale' | 'opacity'>> = {
  x: 0,
  y: 6,
  scale: 0.96,
  opacity: 0,
};

function normalizePose(pose?: SpringPose) {
  const baseScale = pose?.scale ?? DEFAULT_FROM.scale;
  return {
    x: pose?.x ?? DEFAULT_FROM.x,
    y: pose?.y ?? DEFAULT_FROM.y,
    scaleX: pose?.scaleX ?? baseScale,
    scaleY: pose?.scaleY ?? baseScale,
    rotate: pose?.rotate ?? 0,
    opacity: pose?.opacity ?? DEFAULT_FROM.opacity,
  };
}

export function SpringPresence({
  present,
  spring = SPRING_FLUID,
  from,
  exit,
  originRect,
  originPoint,
  fallbackOrigin = '50% 50%',
  composeTransform,
  className,
  style,
  dataTestId,
  role,
  ariaLive,
  onExitComplete,
  children,
}: SpringPresenceProps) {
  const id = useId();
  const ref = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState<boolean>(present);
  const hasEnteredRef = useRef<boolean>(false);
  const presentRef = useRef<boolean>(present);
  presentRef.current = present;
  const transitionGenRef = useRef<number>(0);
  const onExitCompleteRef = useRef(onExitComplete);
  onExitCompleteRef.current = onExitComplete;
  const targetPointerEventsRef = useRef<string>(style?.pointerEvents ?? '');
  targetPointerEventsRef.current = style?.pointerEvents ?? '';

  useLayoutEffect(() => {
    if (present) {
      setMounted(true);
    } else if (reducedMotion) {
      transitionGenRef.current += 1;
      setMounted(false);
      hasEnteredRef.current = false;
      onExitCompleteRef.current?.();
    }
  }, [present, reducedMotion]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!mounted || !el) return;

    const gen = ++transitionGenRef.current;
    const enterPose = normalizePose(from);
    const exitPose = normalizePose(exit ?? from);

    if (originRect || originPoint) {
      const neutralComposer = composeTransform ?? defaultComposeTransform;
      const zeroVel = { x: 0, y: 0, scaleX: 0, scaleY: 0, rotate: 0, opacity: 0 };
      const neutralPos = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0, opacity: 1 };
      el.style.transform = neutralComposer(neutralPos, zeroVel);
      const rect = el.getBoundingClientRect();
      el.style.transformOrigin = computeTransformOrigin(
        rect,
        originRect,
        originPoint,
        fallbackOrigin,
      );
    }

    motionDriver.register(id, el, hasEnteredRef.current ? undefined : enterPose, {
      spring,
      composeTransform,
    });

    if (present) {
      el.style.pointerEvents = targetPointerEventsRef.current;
      hasEnteredRef.current = true;
      motionDriver.animateTo(
        id,
        { x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0, opacity: 1 },
        { spring, reducedMotion },
      );
    } else {
      motionDriver.animateTo(id, exitPose, {
        spring,
        reducedMotion,
        onSettle: () => {
          if (gen !== transitionGenRef.current || presentRef.current) return;
          hasEnteredRef.current = false;
          setMounted(false);
          onExitCompleteRef.current?.();
        },
      });
    }
  }, [
    mounted,
    present,
    id,
    spring,
    reducedMotion,
    composeTransform,
    originRect?.left,
    originRect?.top,
    originRect?.width,
    originRect?.height,
    originPoint?.x,
    originPoint?.y,
    fallbackOrigin,
  ]);

  useEffect(() => {
    return () => {
      motionDriver.unregister(id);
    };
  }, [id]);

  if (!mounted) {
    return null;
  }

  const isExiting = !present;

  return (
    <div
      ref={ref}
      role={role}
      aria-live={ariaLive}
      aria-hidden={isExiting ? true : undefined}
      data-testid={dataTestId}
      data-presence-state={isExiting ? 'exiting' : 'entered'}
      style={{
        ...style,
        ...(isExiting ? { pointerEvents: 'none' } : undefined),
      }}
      className={className}
    >
      {children}
    </div>
  );
}

export interface SpringContentSlideProps {
  contentKey: string;
  offsetY?: number;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

export function SpringContentSlide({
  contentKey,
  offsetY = 6,
  className,
  style,
  children,
}: SpringContentSlideProps) {
  const id = useId();
  const ref = useRef<HTMLDivElement | null>(null);
  const reducedMotion = useReducedMotion();
  const hasMountedRef = useRef(false);
  const prevKeyRef = useRef(contentKey);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    motionDriver.register(
      id,
      el,
      { x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0, opacity: 1 },
      { spring: SPRING_SNAPPY },
    );
    return () => {
      motionDriver.unregister(id);
    };
  }, [id]);

  useLayoutEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      prevKeyRef.current = contentKey;
      motionDriver.snapTo(id, { y: 0, opacity: 1 });
      return;
    }
    if (prevKeyRef.current === contentKey) return;
    prevKeyRef.current = contentKey;

    if (reducedMotion) {
      motionDriver.snapTo(id, { y: 0, opacity: 1 });
      return;
    }

    motionDriver.animateTo(
      id,
      { y: 0, opacity: 1 },
      {
        spring: SPRING_SNAPPY,
        from: { y: offsetY, opacity: 0.01 },
        reducedMotion,
      },
    );
  }, [contentKey, id, offsetY, reducedMotion]);

  return (
    <div ref={ref} style={style} className={className}>
      {children}
    </div>
  );
}
