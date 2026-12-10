import type { ActiveTool } from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';

const TOOL_HINTS: Record<ActiveTool, string> = {
  select:
    'Click/Marquee: Select | Shift+Drag: 45° Axis Lock | Alt+Drag: Duplicate | Ctrl: Bypass Snap | Esc: Clear',
  'node-edit':
    'Click/Marquee: Select Nodes | Drag Curve: Reshape | Dbl-Click Curve: Insert | Dbl-Click Node: Smooth/Corner | Del: Heal',
  pen: 'Click: Corner | Drag: Curve | Click Last Node: Retract Handle | Shift: Lock 45° | Alt: Break | Space: Move | Enter/Esc: Finish',
  curvature:
    'Click: Smooth Spline | Alt+Click: Sharp Corner | Shift: Lock 45° | Click Start: Close | Enter/Esc: Finish',
  line: 'Drag: Straight Line | Shift: Lock 45° | Alt: Draw from Center | Ctrl: Bypass Snap',
  ellipse: 'Drag: Ellipse | Shift: Perfect Circle | Alt: Draw from Center',
  rect: 'Drag: Rectangle | Shift: Perfect Square | Alt: Draw from Center',
  petal: 'Drag: Lace Petal / Teardrop | Shift: Symmetric Square Proportions | Alt: Draw from Center',
  brush: 'Drag: Stabilized Freehand Stroke | Shift: Straight Line Stroke',
  'shape-builder':
    'Drag Across Overlapping Regions: Union Merge | Alt+Click / Alt+Drag Region: Punch / Subtract Hole',
  width: 'Click & Drag Perpendicular on Any Path: Taper / Vary Stroke Width Live',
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
