import { Maximize2, Scissors, SplitSquareHorizontal } from 'lucide-react';
import type { SymmetryMode } from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';

const SYMMETRY_OPTIONS: Array<{ mode: SymmetryMode; label: string }> = [
  { mode: 'frieze-p1m1', label: 'Frieze Mirror (p1m1)' },
  { mode: 'frieze-p1', label: 'Frieze Repeat (p1)' },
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

/**
 * Floating top-center mini-bar inside 2D Canvas (SPEC_V2_OVERHAUL §B.2.5).
 */
export function CanvasMiniBar({ onZoom100, onFitView }: CanvasMiniBarProps) {
  const mode = useAppStore((s) => s.doc.symmetry.mode);
  const seamOffset50 = useAppStore((s) => s.viewport.seamOffset50);
  const showHemLine = useAppStore((s) => s.viewport.showHemLine);
  const zoom = useAppStore((s) => s.viewport.camera2D.zoom);

  const setSymmetryMode = useAppStore((s) => s.setSymmetryMode);
  const setSeamOffset50 = useAppStore((s) => s.setSeamOffset50);
  const setShowHemLine = useAppStore((s) => s.setShowHemLine);

  return (
    <div className="absolute top-2.5 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-md border border-zinc-700/80 bg-zinc-900/92 px-2 py-1 text-[11px] shadow-lg backdrop-blur">
      <select
        aria-label="Symmetry Mode Quick Select"
        value={mode}
        onChange={(e) => setSymmetryMode(e.target.value as SymmetryMode)}
        className="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-200 outline-none focus:border-cyan-500"
      >
        {SYMMETRY_OPTIONS.map((opt) => (
          <option key={opt.mode} value={opt.mode}>
            {opt.label}
          </option>
        ))}
      </select>

      <div className="h-3.5 w-px bg-zinc-700" />

      <button
        type="button"
        onClick={() => setSeamOffset50(!seamOffset50)}
        title="Shift seam to center of viewport for seamless edge editing"
        className={`flex items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 text-[10px] font-medium transition ${
          seamOffset50
            ? 'border-cyan-400 bg-cyan-600/30 text-cyan-100'
            : 'border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
        }`}
      >
        <SplitSquareHorizontal className="h-3 w-3" />
        <span>Offset 50%</span>
      </button>

      <button
        type="button"
        onClick={() => setShowHemLine(!showHemLine)}
        title="Toggle 3D Skirt Hem Line Guide"
        className={`flex items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 text-[10px] font-medium transition ${
          showHemLine
            ? 'border-amber-500/70 bg-amber-950/50 text-amber-200'
            : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:border-zinc-600'
        }`}
      >
        <Scissors className="h-3 w-3" />
        <span>Hem</span>
      </button>

      <div className="h-3.5 w-px bg-zinc-700" />

      <button
        type="button"
        onClick={onZoom100}
        title="Zoom 100%"
        className="rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-zinc-200 hover:bg-zinc-800"
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        onClick={onFitView}
        title="Fit Master Tile (F / Ctrl+0)"
        className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800"
      >
        <Maximize2 className="h-3 w-3" />
        <span>Fit</span>
      </button>
    </div>
  );
}
