import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { SPRING_DETENT, motionDriver, useReducedMotion } from '../motion';
import { clampValue, evaluateNumericExpression, roundToStep } from './mathEval';

export function computeSliderRubberBand(
  rawValue: number,
  min: number,
  max: number,
  reducedMotion = false,
): { scaleX: number; x: number; origin: string } {
  if (reducedMotion || !Number.isFinite(rawValue)) {
    return { scaleX: 1, x: 0, origin: '50% 50%' };
  }
  const span = Math.max(1e-6, max - min);
  if (rawValue < min) {
    const t = Math.min(1, (min - rawValue) / (span * 0.25));
    return { scaleX: 1 + 0.02 * t, x: -1.5 * t, origin: '100% 50%' };
  }
  if (rawValue > max) {
    const t = Math.min(1, (rawValue - max) / (span * 0.25));
    return { scaleX: 1 + 0.02 * t, x: 1.5 * t, origin: '0% 50%' };
  }
  return { scaleX: 1, x: 0, origin: '50% 50%' };
}

export interface FillSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  precision?: number;
  unit?: string;
  defaultValue?: number;
  formatValue?: (val: number) => string;
  onChange: (value: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
  onScrubCancel?: () => void;
}

export function FillSlider({
  label,
  value,
  min,
  max,
  step = 0.01,
  precision,
  unit = '',
  defaultValue,
  formatValue,
  onChange,
  onScrubStart,
  onScrubEnd,
  onScrubCancel,
}: FillSliderProps) {
  const [editing, setEditing] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [draft, setDraft] = useState('');

  const reducedMotion = useReducedMotion();
  const trackSpringId = useId();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const onChangeRef = useRef(onChange);
  const onScrubStartRef = useRef(onScrubStart);
  const onScrubEndRef = useRef(onScrubEnd);
  const onScrubCancelRef = useRef(onScrubCancel);

  onChangeRef.current = onChange;
  onScrubStartRef.current = onScrubStart;
  onScrubEndRef.current = onScrubEnd;
  onScrubCancelRef.current = onScrubCancel;

  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    motionDriver.register(
      trackSpringId,
      el,
      { x: 0, y: 0, scaleX: 1, scaleY: 1, rotate: 0 },
      { spring: SPRING_DETENT },
    );
    return () => {
      motionDriver.unregister(trackSpringId);
    };
  }, [trackSpringId]);

  const places = precision ?? (step < 1 ? Math.max(1, Math.ceil(-Math.log10(step))) : 0);
  const span = Math.max(1e-6, max - min);
  const pct = Math.max(0, Math.min(100, ((value - min) / span) * 100));
  const formatted = formatValue
    ? formatValue(value)
    : `${roundToStep(value, step, places).toFixed(places)}${unit}`;

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const commitText = () => {
    const evaluated = evaluateNumericExpression(draft, value);
    const clamped = roundToStep(clampValue(evaluated, min, max), step, places);
    setEditing(false);
    if (clamped !== value) {
      onChangeRef.current(clamped);
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (editing || e.button !== 0) return;
    e.preventDefault();

    const target = e.currentTarget;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // Headless / synthetic dispatch fallback
    }

    const rect = trackRef.current?.getBoundingClientRect();
    const trackW = Math.max(60, rect?.width ?? 180);
    const startX = e.clientX;
    const startVal = value;
    let activeScrub = false;
    let cancelled = false;

    const cleanup = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      window.removeEventListener('keydown', handleKeyDown);
      try {
        if (target.hasPointerCapture(e.pointerId)) {
          target.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    };

    const handleMove = (ev: PointerEvent) => {
      if (cancelled) return;
      const dx = ev.clientX - startX;
      if (!activeScrub && Math.abs(dx) >= 3) {
        activeScrub = true;
        setScrubbing(true);
        onScrubStartRef.current?.();
      }
      if (!activeScrub) return;

      const mult = ev.shiftKey ? 0.1 : 1.0;
      const deltaValue = (dx / trackW) * span * mult;
      const rawValue = startVal + deltaValue;
      const rubber = computeSliderRubberBand(rawValue, min, max, reducedMotion);
      if (trackRef.current) {
        trackRef.current.style.transformOrigin = rubber.origin;
      }
      motionDriver.animateTo(
        trackSpringId,
        { scaleX: rubber.scaleX, x: rubber.x },
        { spring: SPRING_DETENT, reducedMotion },
      );
      const snapped = roundToStep(
        clampValue(Math.round(rawValue / step) * step, min, max),
        step,
        places,
      );
      onChangeRef.current(snapped);
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && activeScrub) {
        ev.preventDefault();
        ev.stopPropagation();
        cancelled = true;
        setScrubbing(false);
        motionDriver.animateTo(
          trackSpringId,
          { scaleX: 1, x: 0 },
          { spring: SPRING_DETENT, reducedMotion },
        );
        onChangeRef.current(startVal);
        onScrubCancelRef.current?.();
        cleanup();
      }
    };

    const handleUp = (ev: PointerEvent) => {
      cleanup();
      if (cancelled) return;
      if (activeScrub) {
        setScrubbing(false);
        motionDriver.animateTo(
          trackSpringId,
          { scaleX: 1, x: 0 },
          { spring: SPRING_DETENT, reducedMotion },
        );
        onScrubEndRef.current?.();
        return;
      }

      if (ev.altKey && defaultValue !== undefined) {
        const resetVal = roundToStep(clampValue(defaultValue, min, max), step, places);
        onScrubStartRef.current?.();
        onChangeRef.current(resetVal);
        onScrubEndRef.current?.();
        return;
      }

      setDraft(roundToStep(value, step, places).toFixed(places));
      setEditing(true);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    window.addEventListener('keydown', handleKeyDown);
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      data-testid={`fill-slider-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
      onPointerDown={handlePointerDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onKeyDown={(e) => {
        if (editing) return;
        const delta = e.shiftKey ? step * 10 : step;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          onChange(roundToStep(clampValue(value + delta, min, max), step, places));
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          onChange(roundToStep(clampValue(value - delta, min, max), step, places));
        }
      }}
      style={{
        height: 'var(--control-h)',
        backgroundColor: 'var(--bg-control)',
        borderRadius: 'var(--radius-sm)',
        boxShadow: editing
          ? 'inset 0 0 0 1px var(--accent)'
          : hovered || scrubbing
            ? 'var(--specular-hairline), inset 0 0 0 1px rgba(255, 255, 255, 0.08)'
            : 'var(--specular-hairline-subtle)',
      }}
      className={`ui-control relative flex items-center justify-between overflow-hidden px-2 select-none ${
        editing ? 'cursor-text' : 'cursor-ew-resize'
      }`}
    >
      {/* Flat Blender-style Fill Bar (Zero transition during drag) */}
      <div
        aria-hidden="true"
        style={{
          width: `${pct}%`,
          backgroundColor: scrubbing ? 'var(--accent-subtle)' : 'rgba(255, 255, 255, 0.08)',
        }}
        className="pointer-events-none absolute inset-y-0 left-0"
      />

      {editing ? (
        <div className="relative z-10 flex w-full items-center justify-between gap-2">
          <span
            style={{ color: 'var(--text-secondary)' }}
            className="truncate text-[11px] font-medium"
          >
            {label}
          </span>
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitText}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitText();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setEditing(false);
                onChangeRef.current(value);
              }
            }}
            style={{
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-mono)',
            }}
            className="tabular-nums w-16 bg-transparent text-right text-[11px] outline-none"
          />
        </div>
      ) : (
        <>
          <span
            style={{ color: 'var(--text-secondary)' }}
            className="relative z-10 truncate text-[11px] font-medium"
          >
            {label}
          </span>
          <span
            style={{ color: 'var(--text-primary)' }}
            className="tabular-nums relative z-10 ml-2 shrink-0 text-[11px]"
          >
            {formatted}
          </span>
        </>
      )}
    </div>
  );
}
