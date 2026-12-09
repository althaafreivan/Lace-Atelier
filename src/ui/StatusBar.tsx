import type { ActiveTool } from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';

const TOOL_HINTS: Record<ActiveTool, string> = {
  select: 'Click/Marquee: Select | Drag: Move (Snap) | Dbl-Click: Node Edit | Space/Mid: Pan',
  'node-edit': 'Drag Anchor/Handle | Drag Curve: Direct Reshape | Dbl-Click Curve: Insert | Del: Heal',
  pen: 'Click: Corner | Drag: Smooth | Alt: Break Handle | Space: Move Anchor | Shift: 15° | Enter: Finish',
  curvature: 'Click: Smooth Catmull-Rom Point | Click Start: Close | Enter/Dbl-Click: Finish',
  brush: 'Drag: Stabilized Freehand Stroke -> Auto Cubic Bezier Fit on Release',
  stamp: 'Click any Path or Scallop Arch to attach Picot / Pearl / Eyelet stamps',
};

interface StatusBarProps {
  fps: number;
  floatFboActive: boolean;
}

export function StatusBar({ fps, floatFboActive }: StatusBarProps) {
  const activeTool = useAppStore((s) => s.viewport.activeTool);
  const zoom = useAppStore((s) => s.viewport.camera2D.zoom);
  const cursorTilePos = useAppStore((s) => s.ephemeral.cursorTilePos);
  const nodeCount = useAppStore((s) => Object.keys(s.doc.nodes).length);
  const previewRes = useAppStore((s) => s.doc.pbr.previewResolution);

  return (
    <footer className="flex h-7 shrink-0 items-center justify-between border-t border-zinc-800 bg-zinc-900/95 px-3 text-[11px] text-zinc-400">
      <div className="flex min-w-0 items-center gap-2.5 truncate">
        <span className="rounded bg-violet-950/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-violet-300 border border-violet-700/50">
          {activeTool}
        </span>
        <span className="truncate text-zinc-300">{TOOL_HINTS[activeTool]}</span>
      </div>

      <div className="ml-4 flex shrink-0 items-center gap-3 tabular-nums">
        {cursorTilePos && (
          <span>
            X: <span className="text-zinc-200">{Math.round(cursorTilePos.x)}</span> Y:{' '}
            <span className="text-zinc-200">{Math.round(cursorTilePos.y)}</span>
          </span>
        )}
        <span>Zoom: {Math.round(zoom * 100)}%</span>
        <span>Nodes: {nodeCount}</span>
        <span>
          PBR: {previewRes}px ({floatFboActive ? 'RGBA16F' : 'RGBA8'})
        </span>
        <span>{fps > 0 ? `${fps} FPS` : '60 FPS'}</span>
      </div>
    </footer>
  );
}
