import { memo, useEffect, useRef, type RefObject } from 'react';
import { useReducedMotion } from './useReducedMotion';

export const MAX_SPECULAR_OPACITY = 0.07;
export const DEFAULT_SPECULAR_OPACITY = 0.055;

export interface SpecularSurfaceProps {
  hostRef: RefObject<HTMLElement | null>;
  radius?: number;
  opacity?: number;
  borderRadius?: string;
  dataTestId?: string;
}

/**
 * Cursor-tracked micro-specular gleam for primary floating capsules.
 * Rendered inside an internal clipped wrapper so outer popovers/tooltips are never clipped.
 * Strictly GPU-only (translate3d + opacity), <= 0.07 opacity, and disabled on reduced motion.
 */
export const SpecularSurface = memo(function SpecularSurface({
  hostRef,
  radius = 96,
  opacity = DEFAULT_SPECULAR_OPACITY,
  borderRadius = 'inherit',
  dataTestId,
}: SpecularSurfaceProps) {
  const reducedMotion = useReducedMotion();
  const gleamRef = useRef<HTMLDivElement | null>(null);
  const hostRectRef = useRef<{ left: number; top: number }>({ left: 0, top: 0 });
  const clampedOpacity = Math.max(0, Math.min(MAX_SPECULAR_OPACITY, opacity));
  const safeRadius = Math.max(24, radius);
  const diameter = safeRadius * 2;

  useEffect(() => {
    if (reducedMotion) return;
    const host = hostRef.current;
    const gleam = gleamRef.current;
    if (!host || !gleam) return;

    const updateRect = () => {
      const r = host.getBoundingClientRect();
      hostRectRef.current = { left: r.left, top: r.top };
    };

    const moveTo = (clientX: number, clientY: number) => {
      const x = clientX - hostRectRef.current.left - safeRadius;
      const y = clientY - hostRectRef.current.top - safeRadius;
      gleam.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    };

    const onEnter = (e: PointerEvent) => {
      updateRect();
      moveTo(e.clientX, e.clientY);
      gleam.style.opacity = '1';
    };

    const onMove = (e: PointerEvent) => {
      moveTo(e.clientX, e.clientY);
    };

    const onLeave = () => {
      gleam.style.opacity = '0';
    };

    updateRect();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateRect);
      ro.observe(host);
    }

    host.addEventListener('pointerenter', onEnter);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerleave', onLeave);
    window.addEventListener('resize', updateRect);

    return () => {
      ro?.disconnect();
      host.removeEventListener('pointerenter', onEnter);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', updateRect);
    };
  }, [hostRef, reducedMotion, safeRadius]);

  if (reducedMotion || clampedOpacity <= 0) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      data-testid={dataTestId}
      style={{
        position: 'absolute',
        inset: 0,
        borderRadius,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: 0,
      }}
    >
      <div
        ref={gleamRef}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: `${diameter}px`,
          height: `${diameter}px`,
          borderRadius: '999px',
          background: `radial-gradient(circle, rgba(255, 255, 255, ${clampedOpacity.toFixed(4)}) 0%, rgba(255, 255, 255, 0) 72%)`,
          transform: 'translate3d(-999px, -999px, 0)',
          opacity: 0,
          transition: 'opacity 160ms ease-out',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
});
