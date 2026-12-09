import type { ActiveTool } from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';

const TOOL_HINTS: Record<ActiveTool, string> = {
  select:
    'Click/Marquee: Select | Shift+Drag: Axis Lock | Alt+Drag: Duplicate | Arrow: Nudge | Dbl-Click: Edit Nodes',
  'node-edit':
    'Click/Marquee: Select Nodes | Drag Curve: Direct Reshape | Dbl-Click Curve: Insert | Dbl-Click Node: Smooth/Corner | Del: Heal',
  pen: 'Click: Straight Line | Shift: Lock 45/90° | Drag: Curve | Click Last Node: Straight | Alt: Break | Space: Move | Enter/Esc: Finish',
  line: 'Drag: Straight Line | Shift: Lock 15°/45°/90° | Alt: Draw from Center',
  rect: 'Drag: Rectangle | Shift: Perfect Square | Alt: Draw from Center',
  ellipse: 'Drag: Ellipse | Shift: Perfect Circle | Alt: Draw from Center',
  curvature: 'Click: Smooth Point | Alt+Click: Sharp Corner | Shift: Lock 45° | Click Start: Close | Enter/Esc: Finish',
  brush: 'Drag: Stabilized Freehand Stroke | Hold Shift: Straight Line Stroke',
  stamp: 'Click any Path or Scallop Arch to attach Picot / Pearl / Eyelet stamps',
};

interface StatusBarProps {
  fps: number;
  floatFboActive: boolean;
}

export function StatusBar({ fps, floatFboActive }: StatusBarProps) {
  const appMode = useAppStore((s) => s.viewport.appMode);
  const activeTool = useAppStore((s) => s.viewport.activeTool);
  const zoom = useAppStore((s) => s.viewport.camera2D.zoom);
  const cursorTilePos = useAppStore((s) => s.ephemeral.cursorTilePos);
  const nodeCount = useAppStore((s) => Object.keys(s.doc.nodes).length);
  const previewRes = useAppStore((s) => s.doc.pbr.previewResolution);

  const hintText =
    appMode === 'procedural'
      ? 'Procedural Studio: Choose Preset, Lock Layers, Randomize (R), or Bake to Vector Editor · Right/Mid-Drag: Pan · Wheel: Zoom'
      : TOOL_HINTS[activeTool];

  return (
    <footer className="flex h-7 shrink-0 items-center justify-between border-t border-zinc-800 bg-zinc-900/95 px-3 text-[11px] text-zinc-400">
      <div className="flex min-w-0 items-center gap-2.5 truncate">
        <span className="rounded border border-violet-700/50 bg-violet-950/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-violet-300">
          {appMode === 'procedural' ? 'PROCEDURAL' : activeTool}
        </span>
        <span className="truncate text-zinc-300">{hintText}</span>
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
