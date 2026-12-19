import { memo } from 'react';
import { Maximize2, Scissors, SplitSquareHorizontal } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  resolvePatternDomain,
  type PatternDomain,
  type SymmetryMode,
} from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';
import { useGlassSurface } from './motion';
import { SegmentedControl } from './primitives';

const DOMAIN_OPTIONS: ReadonlyArray<{ id: PatternDomain; label: string }> = [
  { id: 'trim-1d', label: '1D Trim' },
  { id: 'pattern-2d', label: '2D Pattern' },
];

const SYMMETRY_OPTIONS: Array<{ mode: SymmetryMode; label: string }> = [
  { mode: 'frieze-p1', label: 'Frieze Repeat (p1)' },
  { mode: 'frieze-p1m1', label: 'Frieze Mirror (p1m1)' },
  { mode: 'frieze-p11g', label: 'Frieze Glide (p11g)' },
  { mode: 'wall-p1', label: 'Wallpaper Grid (p1)' },
  { mode: 'wall-p2mm', label: 'Wallpaper Mirror (p2mm)' },
  { mode: 'wall-p4m', label: 'Kaleidoscope (p4m)' },
  { mode: 'wall-halfdrop', label: 'Half-Drop (Brick)' },
  { mode: 'none', label: 'None (Single)' },
];

interface CanvasMiniBarProps {
  onZoom100: () => void;
  onFitView: () => void;
}

export const CanvasMiniBar = memo(function CanvasMiniBar({ onFitView }: CanvasMiniBarProps) {
  const useBarGlass = useGlassSurface('canvas-minibar', true);
  const {
    mode,
    patternDomainRaw,
    seamOffset50,
    showHemLine,
    zoomPct,
    setPatternDomain,
    setSymmetryMode,
    setSeamOffset50,
    setShowHemLine,
  } = useAppStore(
    useShallow((s) => ({
      mode: s.doc.symmetry.mode,
      patternDomainRaw: s.doc.patternDomain,
      seamOffset50: s.viewport.seamOffset50,
      showHemLine: s.viewport.showHemLine,
      zoomPct: Math.round(s.viewport.camera2D.zoom * 100),
      setPatternDomain: s.setPatternDomain,
      setSymmetryMode: s.setSymmetryMode,
      setSeamOffset50: s.setSeamOffset50,
      setShowHemLine: s.setShowHemLine,
    })),
  );
  const domain = resolvePatternDomain({
    patternDomain: patternDomainRaw,
    symmetry: {
      mode,
      showAxes: true,
      previewTilesX: 1,
      previewTilesY: 1,
      ghostOpacity: 0.65,
    },
  });

  return (
    <div
      style={{
        top: '10px',
        height: '30px',
        zIndex: 'var(--z-floating)',
        backgroundColor: useBarGlass ? undefined : 'var(--surface-solid-2)',
        boxShadow: useBarGlass ? undefined : 'var(--shadow-float-sm), var(--specular-hairline)',
        borderRadius: '10px',
      }}
      className={`${useBarGlass ? 'glass-surface ' : ''}pointer-events-auto absolute left-1/2 flex -translate-x-1/2 items-center gap-1.5 px-2 text-[11px]`}
    >
      <div data-testid="domain-switcher-minibar" className="shrink-0">
        <SegmentedControl
          ariaLabel="Pattern Domain Mode"
          options={DOMAIN_OPTIONS}
          value={domain}
          onChange={setPatternDomain}
          size="sm"
        />
      </div>

      <div className="h-3.5 w-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <select
        aria-label="Symmetry Mode Quick Select"
        value={mode}
        onChange={(e) => setSymmetryMode(e.target.value as SymmetryMode)}
        style={{
          height: '22px',
          backgroundColor: 'var(--bg-control)',
          boxShadow: 'var(--specular-hairline-subtle)',
          borderRadius: 'var(--radius-sm)',
          color: 'var(--text-primary)',
        }}
        className="px-1.5 text-[11px] outline-none"
      >
        {SYMMETRY_OPTIONS.map((opt) => (
          <option key={opt.mode} value={opt.mode}>
            {opt.label}
          </option>
        ))}
      </select>

      <div className="h-3.5 w-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <button
        type="button"
        data-testid="seam-offset-50-btn"
        onClick={() => setSeamOffset50(!seamOffset50)}
        title={
          domain === 'pattern-2d'
            ? 'Shift 4 corners (+W/2, +H/2) to viewport center for seamless 2D inspection'
            : 'Shift seam to center of viewport for seamless edge editing'
        }
        style={{
          height: '22px',
          backgroundColor: seamOffset50 ? 'var(--accent-subtle)' : 'var(--bg-control)',
          boxShadow: seamOffset50
            ? 'inset 0 0 0 1px var(--accent-border)'
            : 'var(--specular-hairline-subtle)',
          borderRadius: 'var(--radius-sm)',
          color: seamOffset50 ? 'var(--semantic-seam)' : 'var(--text-secondary)',
        }}
        className="ui-control flex items-center gap-1 whitespace-nowrap px-2 text-[11px] font-medium hover:text-[var(--text-primary)]"
      >
        <SplitSquareHorizontal size={12} strokeWidth={1.5} />
        <span>Offset 50%</span>
      </button>

      {domain === 'trim-1d' && (
        <button
          type="button"
          data-testid="hem-guide-btn"
          onClick={() => setShowHemLine(!showHemLine)}
          title="Toggle 3D Skirt Hem Line Guide"
          style={{
            height: '22px',
            backgroundColor: showHemLine ? 'rgba(245, 158, 11, 0.14)' : 'var(--bg-control)',
            boxShadow: showHemLine
              ? 'inset 0 0 0 1px rgba(245, 158, 11, 0.45)'
              : 'var(--specular-hairline-subtle)',
            borderRadius: 'var(--radius-sm)',
            color: showHemLine ? 'var(--semantic-hem)' : 'var(--text-secondary)',
          }}
          className="ui-control flex items-center gap-1 whitespace-nowrap px-2 text-[11px] font-medium hover:text-[var(--text-primary)]"
        >
          <Scissors size={12} strokeWidth={1.5} />
          <span>Hem Guide</span>
        </button>
      )}

      <div className="h-3.5 w-px" style={{ backgroundColor: 'var(--border-subtle)' }} />

      <button
        type="button"
        onClick={onFitView}
        title="Click to Fit Master Tile to View (F / Ctrl+0)"
        style={{
          height: '22px',
          borderRadius: 'var(--radius-sm)',
          color: 'var(--text-primary)',
        }}
        className="ui-control tabular-nums flex items-center gap-1 px-1.5 text-[11px] font-medium hover:bg-[var(--bg-control-hover)]"
      >
        <Maximize2 size={11} strokeWidth={1.5} style={{ color: 'var(--text-secondary)' }} />
        <span>{zoomPct}%</span>
      </button>
    </div>
  );
});
