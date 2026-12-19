import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { motionDriver, type MotionTransformComposer } from './motionDriver';
import { SPRING_FLUID, type SpringConfig } from './spring';
import { useReducedMotion } from './useReducedMotion';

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

    motionDriver.register(id, el, hasEnteredRef.current ? undefined : enterPose, {
      spring,
      composeTransform,
    });

    if (present) {
      el.style.pointerEvents = '';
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
  }, [mounted, present, id, spring, reducedMotion, composeTransform]);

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
