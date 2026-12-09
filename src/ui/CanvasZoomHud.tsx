import { Maximize2, Minus, Plus } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

interface CanvasZoomHudProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoom100: () => void;
  onFitView: () => void;
}

export function CanvasZoomHud({
  onZoomIn,
  onZoomOut,
  onZoom100,
  onFitView,
}: CanvasZoomHudProps) {
  const zoom = useAppStore((s) => s.viewport.camera2D.zoom);

  return (
    <div className="absolute bottom-2.5 left-2.5 z-10 flex items-center gap-0.5 rounded border border-zinc-700/80 bg-zinc-900/90 p-0.5 text-[10px] text-zinc-200 backdrop-blur">
      <button
        type="button"
        onClick={onZoomOut}
        title="Zoom Out"
        className="rounded p-1 hover:bg-zinc-800"
      >
        <Minus className="h-3 w-3" />
      </button>
      <button
        type="button"
        onClick={onZoom100}
        title="Reset to 100%"
        className="min-w-[38px] rounded px-1.5 py-0.5 text-center font-mono tabular-nums hover:bg-zinc-800"
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        type="button"
        onClick={onZoomIn}
        title="Zoom In"
        className="rounded p-1 hover:bg-zinc-800"
      >
        <Plus className="h-3 w-3" />
      </button>
      <div className="mx-0.5 h-3 w-px bg-zinc-700" />
      <button
        type="button"
        onClick={onFitView}
        title="Fit Master Tile to Viewport (F or Ctrl+0)"
        className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-zinc-800"
      >
        <Maximize2 className="h-3 w-3" />
        <span>Fit</span>
      </button>
    </div>
  );
}
