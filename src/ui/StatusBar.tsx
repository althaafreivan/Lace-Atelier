import { memo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { ActiveTool } from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';

interface ShortcutHint {
  key?: string;
  desc: string;
}

const TOOL_HINTS: Record<ActiveTool, ShortcutHint[]> = {
  select: [
    { desc: 'Click/Marquee Select' },
    { key: 'Shift', desc: 'Axis Lock' },
    { key: 'Alt', desc: 'Duplicate' },
    { key: 'Ctrl', desc: 'Bypass Snap' },
    { key: 'Esc', desc: 'Clear' },
  ],
  'node-edit': [
    { desc: 'Drag Anchor/Curve' },
    { key: 'Dbl-Click', desc: 'Insert/Toggle' },
    { key: 'Del', desc: 'Heal Delete' },
  ],
  pen: [
    { desc: 'Click Corner / Drag Curve' },
    { key: 'Shift', desc: '45°' },
    { key: 'Alt', desc: 'Break' },
    { key: 'Space', desc: 'Move' },
    { key: 'Esc', desc: 'Finish' },
  ],
  curvature: [
    { desc: 'Smooth Spline' },
    { key: 'Alt', desc: 'Sharp' },
    { key: 'Shift', desc: '45°' },
    { key: 'Esc', desc: 'Finish' },
  ],
  line: [
    { desc: 'Drag Line' },
    { key: 'Shift', desc: '45°' },
    { key: 'Alt', desc: 'Center' },
  ],
  ellipse: [
    { desc: 'Drag Ellipse' },
    { key: 'Shift', desc: 'Circle' },
    { key: 'Alt', desc: 'Center' },
  ],
  rect: [
    { desc: 'Drag Rectangle' },
    { key: 'Shift', desc: 'Square' },
    { key: 'Alt', desc: 'Center' },
  ],
  petal: [
    { desc: 'Drag Petal' },
    { key: 'Shift', desc: 'Symmetric' },
    { key: 'Alt', desc: 'Center' },
  ],
  brush: [
    { desc: 'Freehand Stroke' },
    { key: 'Shift', desc: 'Straight Line' },
  ],
  'shape-builder': [
    { desc: 'Drag Regions: Union' },
    { key: 'Alt', desc: 'Punch Hole' },
  ],
  width: [{ desc: 'Drag Path Perpendicular to Taper Width' }],
  stamp: [{ desc: 'Click Path to Attach Picot / Pearl / Eyelet' }],
};

interface StatusBarProps {
  fps: number;
  floatFboActive: boolean;
}

function CursorCoordsReadout() {
  const cursorTilePos = useAppStore((s) => s.ephemeral.cursorTilePos);
  if (!cursorTilePos) return null;
  return (
    <span style={{ fontFamily: 'var(--font-mono)' }} className="text-[11px]">
      X: <span style={{ color: 'var(--text-primary)' }}>{cursorTilePos.x.toFixed(1)}</span>{' '}
      Y: <span style={{ color: 'var(--text-primary)' }}>{cursorTilePos.y.toFixed(1)}</span>
    </span>
  );
}

export const StatusBar = memo(function StatusBar({ fps, floatFboActive }: StatusBarProps) {
  const { workspaceMode, activeTool, isToolDrafting, tileWidth, tileHeight, nodeCount } =
    useAppStore(
      useShallow((s) => ({
        workspaceMode: s.viewport.workspaceMode,
        activeTool: s.viewport.activeTool,
        isToolDrafting: s.ephemeral.isToolDrafting ?? false,
        tileWidth: s.doc.tileWidth,
        tileHeight: s.doc.tileHeight,
        nodeCount: Object.keys(s.doc.nodes).length,
      })),
    );

  const hints: ShortcutHint[] =
    workspaceMode === '3d-lookdev'
      ? [
          { desc: 'Drag Orbit' },
          { key: 'Right-Drag', desc: 'Pan' },
          { key: 'Wheel', desc: 'Zoom' },
          { desc: 'Drop .glb/.obj' },
        ]
      : isToolDrafting
        ? [
            { key: 'Ctrl+Z', desc: 'Undo Titik Terakhir' },
            { key: 'Enter/Esc', desc: 'Selesai' },
            ...TOOL_HINTS[activeTool],
          ]
        : TOOL_HINTS[activeTool];

  return (
    <footer
      style={{
        height: '24px',
        backgroundColor: 'var(--surface-solid-1)',
        boxShadow: 'inset 0 1px 0 var(--menu-divider)',
        color: 'var(--text-secondary)',
        zIndex: 'var(--z-panels)',
      }}
      className="flex shrink-0 items-center justify-between px-3 text-[11px]"
    >
      <div className="flex min-w-0 items-center gap-2 truncate">
        <span
          style={{
            backgroundColor: 'var(--bg-control)',
            borderRadius: '3px',
            color: 'var(--text-primary)',
          }}
          className="px-1.5 py-0.2 text-[10px] font-medium capitalize"
        >
          {workspaceMode === '3d-lookdev' ? '3D LookDev' : activeTool}
        </span>

        <div className="flex min-w-0 items-center gap-2.5 truncate">
          {hints.map((h, idx) => (
            <span key={idx} className="inline-flex shrink-0 items-center gap-1">
              {h.key && (
                <kbd
                  style={{
                    backgroundColor: 'var(--bg-control)',
                    boxShadow: 'var(--specular-hairline-subtle)',
                    borderRadius: '3px',
                    color: 'var(--text-primary)',
                    fontFamily: 'var(--font-mono)',
                  }}
                  className="px-1 text-[10px]"
                >
                  {h.key}
                </kbd>
              )}
              <span>{h.desc}</span>
            </span>
          ))}
        </div>
      </div>

      <div className="tabular-nums ml-4 flex shrink-0 items-center gap-3">
        <CursorCoordsReadout />
        <span>
          {tileWidth}×{tileHeight}
        </span>
        <span>Nodes: {nodeCount}</span>
        <span title={floatFboActive ? 'RGBA16F Pipeline' : 'RGBA8 Fallback Pipeline'}>
          {fps > 0 ? `${fps} FPS` : '60 FPS'}
        </span>
      </div>
    </footer>
  );
});
