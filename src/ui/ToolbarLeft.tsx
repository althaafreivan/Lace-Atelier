import { useRef, type ChangeEvent } from 'react';
import {
  Brush,
  Circle,
  Combine,
  Eraser,
  Eye,
  FileUp,
  Flower2,
  Grid3x3,
  Minus,
  MousePointer2,
  MoveHorizontal,
  PenTool,
  Pointer,
  Spline,
  Square,
  Stamp,
  Trash2,
  Waves,
} from 'lucide-react';
import type { ActiveTool } from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';

const TOOL_BUTTONS: Array<{
  id: ActiveTool;
  label: string;
  shortcut: string;
  Icon: typeof MousePointer2;
}> = [
  { id: 'select', label: 'Select & Transform', shortcut: 'V', Icon: MousePointer2 },
  { id: 'node-edit', label: 'Direct Node Edit', shortcut: 'A', Icon: Pointer },
  { id: 'pen', label: 'Bezier Pen', shortcut: 'P', Icon: PenTool },
  { id: 'curvature', label: 'Curvature Spline', shortcut: 'C', Icon: Spline },
  { id: 'line', label: 'Line Segment', shortcut: 'L', Icon: Minus },
  { id: 'ellipse', label: 'Ellipse / Eyelet', shortcut: 'O', Icon: Circle },
  { id: 'rect', label: 'Rectangle', shortcut: 'R', Icon: Square },
  { id: 'petal', label: 'Petal / Teardrop', shortcut: 'S', Icon: Flower2 },
  { id: 'brush', label: 'Lazy Mouse Brush', shortcut: 'B', Icon: Brush },
  { id: 'shape-builder', label: 'Shape Builder (Union / Alt-Punch)', shortcut: 'M', Icon: Combine },
  { id: 'width', label: 'Variable Stroke Width / Taper', shortcut: 'W', Icon: MoveHorizontal },
  { id: 'stamp', label: 'Picot Stamp', shortcut: 'G', Icon: Stamp },
];

export function ToolbarLeft() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeTool = useAppStore((s) => s.viewport.activeTool);
  const selectedCount = useAppStore((s) => s.ephemeral.selectedIds.length);
  const showGrid = useAppStore((s) => s.viewport.showGrid);
  const snapEnabled = useAppStore((s) => s.viewport.snapConfig.enabled);

  const setActiveTool = useAppStore((s) => s.setActiveTool);
  const setShowGrid = useAppStore((s) => s.setShowGrid);
  const updateSnapConfig = useAppStore((s) => s.updateSnapConfig);
  const addScallopLayer = useAppStore((s) => s.addScallopLayer);
  const addTulleLayer = useAppStore((s) => s.addTulleLayer);
  const importSvgText = useAppStore((s) => s.importSvgText);
  const clearCanvasToEmpty = useAppStore((s) => s.clearCanvasToEmpty);
  const deleteSelectedNodes = useAppStore((s) => s.deleteSelectedNodes);

  const handleSvgFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    importSvgText(text, file.name.replace(/\.svg$/i, ''));
    e.target.value = '';
  };

  return (
    <aside className="flex w-13 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-zinc-800 bg-zinc-900/95 py-2">
      {TOOL_BUTTONS.map(({ id, label, shortcut, Icon }) => {
        const active = activeTool === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTool(id)}
            title={`${label} (${shortcut})`}
            aria-label={`${label} (${shortcut})`}
            className={`relative flex h-8 w-9 items-center justify-center rounded border transition ${
              active
                ? 'border-sky-400 bg-sky-600/35 text-sky-100 shadow-xs'
                : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span className="absolute right-0.5 bottom-0 text-[8px] font-bold text-zinc-500">
              {shortcut}
            </span>
          </button>
        );
      })}

      <div className="my-1 h-px w-8 bg-zinc-800" />

      <button
        type="button"
        onClick={addScallopLayer}
        title="Add Procedural Scallop Arch"
        className="flex h-8 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-amber-300 hover:border-amber-500/60"
      >
        <Waves className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={addTulleLayer}
        title="Add Procedural Tulle Netting"
        className="flex h-8 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-sky-300 hover:border-sky-500/60"
      >
        <Grid3x3 className="h-3.5 w-3.5" />
      </button>

      <input
        ref={fileInputRef}
        type="file"
        accept=".svg,image/svg+xml"
        onChange={handleSvgFileChange}
        className="hidden"
      />
      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        title="Import SVG File (or drag & drop .svg)"
        className="flex h-8 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-cyan-300 hover:border-cyan-500/60"
      >
        <FileUp className="h-3.5 w-3.5" />
      </button>

      <div className="my-1 h-px w-8 bg-zinc-800" />

      <button
        type="button"
        onClick={() => updateSnapConfig({ enabled: !snapEnabled })}
        title={`Magnetic Snap: ${snapEnabled ? 'ON' : 'OFF'}`}
        className={`flex h-7 w-9 items-center justify-center rounded border text-[9px] font-semibold ${
          snapEnabled
            ? 'border-cyan-500/60 bg-cyan-950/40 text-cyan-300'
            : 'border-zinc-800 bg-zinc-950 text-zinc-500'
        }`}
      >
        SNAP
      </button>
      <button
        type="button"
        onClick={() => setShowGrid(!showGrid)}
        title={`Grid Overlay: ${showGrid ? 'ON' : 'OFF'}`}
        className={`flex h-7 w-9 items-center justify-center rounded border ${
          showGrid
            ? 'border-zinc-600 bg-zinc-800 text-zinc-200'
            : 'border-zinc-800 bg-zinc-950 text-zinc-500'
        }`}
      >
        <Eye className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={clearCanvasToEmpty}
        title="Clear Canvas (Start Blank Drawing)"
        className="flex h-8 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-amber-500/60 hover:text-amber-300"
      >
        <Eraser className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        disabled={selectedCount === 0}
        onClick={deleteSelectedNodes}
        title="Delete Selected (Del)"
        className="flex h-8 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-rose-500/70 hover:text-rose-300 disabled:opacity-35"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </aside>
  );
}
