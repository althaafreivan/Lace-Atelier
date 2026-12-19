import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { clampValue, evaluateNumericExpression, roundToStep } from './mathEval';

export interface ScrubInputProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  precision?: number;
  unit?: string;
  defaultValue?: number;
  ariaLabel?: string;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
  onScrubCancel?: () => void;
}

export function ScrubInput({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  precision,
  unit = '',
  defaultValue,
  ariaLabel,
  onScrubStart,
  onScrubEnd,
  onScrubCancel,
}: ScrubInputProps) {
  const [editing, setEditing] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [draft, setDraft] = useState('');

  const inputRef = useRef<HTMLInputElement | null>(null);
  const onChangeRef = useRef(onChange);
  const onScrubStartRef = useRef(onScrubStart);
  const onScrubEndRef = useRef(onScrubEnd);
  const onScrubCancelRef = useRef(onScrubCancel);

  onChangeRef.current = onChange;
  onScrubStartRef.current = onScrubStart;
  onScrubEndRef.current = onScrubEnd;
  onScrubCancelRef.current = onScrubCancel;

  const places = precision ?? (step < 1 ? Math.max(1, Math.ceil(-Math.log10(step))) : 0);
  const formatted = roundToStep(value, step, places).toFixed(places);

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
      // Synthetic pointer events in unit/headless tests may omit capture
    }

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
        // Ignore capture cleanup failure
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
      const nextRaw = startVal + dx * step * mult;
      const next = roundToStep(clampValue(nextRaw, min, max), step, places);
      onChangeRef.current(next);
    };

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && activeScrub) {
        ev.preventDefault();
        ev.stopPropagation();
        cancelled = true;
        setScrubbing(false);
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
        onScrubEndRef.current?.();
        return;
      }

      // Click (< 3px)
      if (ev.altKey && defaultValue !== undefined) {
        const resetVal = roundToStep(clampValue(defaultValue, min, max), step, places);
        onScrubStartRef.current?.();
        onChangeRef.current(resetVal);
        onScrubEndRef.current?.();
        return;
      }

      setDraft(formatted);
      setEditing(true);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    window.addEventListener('keydown', handleKeyDown);
  };

  return (
    <div
      role="spinbutton"
      aria-label={ariaLabel ?? label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      data-testid={`scrub-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
      onPointerDown={handlePointerDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        height: 'var(--control-h)',
        backgroundColor: scrubbing ? 'var(--bg-control-hover)' : 'var(--bg-control)',
        borderRadius: 'var(--radius-sm)',
        boxShadow: editing
          ? 'inset 0 0 0 1px var(--accent)'
          : hovered || scrubbing
            ? 'var(--specular-hairline), inset 0 0 0 1px rgba(255, 255, 255, 0.08)'
            : 'var(--specular-hairline-subtle)',
        padding: '0 6px',
      }}
      className={`ui-control flex items-center justify-between gap-1 select-none ${
        editing ? 'cursor-text' : 'cursor-ew-resize'
      }`}
    >
      <span
        style={{ color: 'var(--text-muted)' }}
        className="shrink-0 text-[11px] font-medium"
      >
        {label}
      </span>

      {editing ? (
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
          className="tabular-nums min-w-0 flex-1 bg-transparent text-right text-[11px] outline-none"
        />
      ) : (
        <span
          style={{ color: 'var(--text-primary)' }}
          className="tabular-nums truncate text-right text-[11px]"
        >
          {formatted}
          {unit ? (
            <span style={{ color: 'var(--text-secondary)' }} className="ml-0.5 text-[10px]">
              {unit}
            </span>
          ) : null}
        </span>
      )}
    </div>
  );
}
