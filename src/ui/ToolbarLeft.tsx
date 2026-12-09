import { useRef, type ChangeEvent } from 'react';
import {
  Brush,
  Circle,
  Eye,
  FileUp,
  Flower2,
  Grid3x3,
  Maximize2,
  MinusCircle,
  MousePointer2,
  PenTool,
  Pointer,
  Spline,
  Stamp,
  Trash2,
  Waves,
} from 'lucide-react';
import type { ActiveTool } from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';

interface ToolbarLeftProps {
  onFitView: () => void;
}

const TOOL_BUTTONS: Array<{
  id: ActiveTool;
  label: string;
  shortcut: string;
  Icon: typeof MousePointer2;
}> = [
  { id: 'select', label: 'Select', shortcut: 'V', Icon: MousePointer2 },
  { id: 'node-edit', label: 'Node Edit', shortcut: 'A', Icon: Pointer },
  { id: 'pen', label: 'Bezier Pen', shortcut: 'P', Icon: PenTool },
  { id: 'curvature', label: 'Curvature', shortcut: 'C', Icon: Spline },
  { id: 'brush', label: 'Lazy Brush', shortcut: 'B', Icon: Brush },
  { id: 'stamp', label: 'Picot Stamp', shortcut: 'S', Icon: Stamp },
];

export function ToolbarLeft({ onFitView }: ToolbarLeftProps) {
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
  const addStampLayer = useAppStore((s) => s.addStampLayer);
  const addSampleMotif = useAppStore((s) => s.addSampleMotif);
  const importSvgText = useAppStore((s) => s.importSvgText);
  const deleteSelectedNodes = useAppStore((s) => s.deleteSelectedNodes);

  const handleSvgFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    importSvgText(text, file.name.replace(/\.svg$/i, ''));
    e.target.value = '';
  };

  return (
    <aside className="flex w-13 shrink-0 flex-col items-center gap-1.5 overflow-y-auto border-r border-zinc-800 bg-zinc-900/95 py-2.5">
      {TOOL_BUTTONS.map(({ id, label, shortcut, Icon }) => {
        const active = activeTool === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTool(id)}
            title={`${label} (${shortcut})`}
            className={`flex h-9 w-9 items-center justify-center rounded border transition ${
              active
                ? 'border-violet-400 bg-violet-600/30 text-violet-100'
                : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
            }`}
          >
            <Icon className="h-4 w-4" />
          </button>
        );
      })}

      <div className="my-1 h-px w-8 bg-zinc-800" />

      <button
        type="button"
        onClick={addScallopLayer}
        title="Add Procedural Scallop Arch"
        className="flex h-9 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-amber-300 hover:border-amber-500/60"
      >
        <Waves className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={addTulleLayer}
        title="Add Procedural Tulle Netting"
        className="flex h-9 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-sky-300 hover:border-sky-500/60"
      >
        <Grid3x3 className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={addStampLayer}
        title="Attach Picot Stamp to Selected Curve"
        className="flex h-9 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-emerald-300 hover:border-emerald-500/60"
      >
        <Stamp className="h-4 w-4" />
      </button>

      <div className="my-1 h-px w-8 bg-zinc-800" />

      <button
        type="button"
        onClick={() => addSampleMotif('petal')}
        title="Add Sample Petal Motif"
        className="flex h-9 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-violet-500/60"
      >
        <Flower2 className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => addSampleMotif('oval')}
        title="Add Sample Medallion"
        className="flex h-9 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-zinc-200 hover:border-violet-500/60"
      >
        <Circle className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => addSampleMotif('eyelet')}
        title="Add Subtract Eyelet Hole"
        className="flex h-9 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-rose-300 hover:border-rose-500/60"
      >
        <MinusCircle className="h-4 w-4" />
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
        title="Import SVG File"
        className="flex h-9 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-cyan-300 hover:border-cyan-500/60"
      >
        <FileUp className="h-4 w-4" />
      </button>

      <div className="my-1 h-px w-8 bg-zinc-800" />

      <button
        type="button"
        onClick={() => updateSnapConfig({ enabled: !snapEnabled })}
        title={`Magnetic Snap: ${snapEnabled ? 'ON' : 'OFF'}`}
        className={`flex h-8 w-9 items-center justify-center rounded border text-[10px] font-semibold ${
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
        className={`flex h-8 w-9 items-center justify-center rounded border ${
          showGrid
            ? 'border-zinc-600 bg-zinc-800 text-zinc-200'
            : 'border-zinc-800 bg-zinc-950 text-zinc-500'
        }`}
      >
        <Eye className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={onFitView}
        title="Fit Master Tile (Ctrl+0)"
        className="flex h-9 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-600"
      >
        <Maximize2 className="h-4 w-4" />
      </button>
      <button
        type="button"
        disabled={selectedCount === 0}
        onClick={deleteSelectedNodes}
        title="Delete Selected (Del)"
        className="flex h-9 w-9 items-center justify-center rounded border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-rose-500/70 hover:text-rose-300 disabled:opacity-35"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </aside>
  );
}
