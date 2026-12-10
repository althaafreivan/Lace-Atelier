import { useState } from 'react';
import {
  Brush,
  ChevronRight,
  Circle,
  Combine,
  Eye,
  Flower2,
  Grid3x3,
  Magnet,
  Minus,
  MousePointer2,
  MoveHorizontal,
  PenTool,
  Pointer,
  Sparkles,
  Spline,
  Square,
  Stamp,
  Waves,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

type FlyoutGroup = 'pen' | 'shapes' | 'generators' | null;

export function ToolbarLeft() {
  const activeTool = useAppStore((s) => s.viewport.activeTool);
  const showGrid = useAppStore((s) => s.viewport.showGrid);
  const snapEnabled = useAppStore((s) => s.viewport.snapConfig.enabled);

  const setActiveTool = useAppStore((s) => s.setActiveTool);
  const setShowGrid = useAppStore((s) => s.setShowGrid);
  const updateSnapConfig = useAppStore((s) => s.updateSnapConfig);
  const addScallopLayer = useAppStore((s) => s.addScallopLayer);
  const addTulleLayer = useAppStore((s) => s.addTulleLayer);
  const setLaceShuiOpen = useAppStore((s) => s.setLaceShuiOpen);

  const [openFlyout, setOpenFlyout] = useState<FlyoutGroup>(null);
  const [lastPenTool, setLastPenTool] = useState<'pen' | 'curvature'>('pen');
  const [lastShapeTool, setLastShapeTool] = useState<'line' | 'ellipse' | 'rect' | 'petal'>(
    'line',
  );

  const selectPenVariant = (tool: 'pen' | 'curvature') => {
    setLastPenTool(tool);
    setActiveTool(tool);
    setOpenFlyout(null);
  };

  const selectShapeVariant = (tool: 'line' | 'ellipse' | 'rect' | 'petal') => {
    setLastShapeTool(tool);
    setActiveTool(tool);
    setOpenFlyout(null);
  };

  const PenIcon = lastPenTool === 'curvature' ? Spline : PenTool;
  const ShapeIcon =
    lastShapeTool === 'ellipse'
      ? Circle
      : lastShapeTool === 'rect'
        ? Square
        : lastShapeTool === 'petal'
          ? Flower2
          : Minus;

  const isPenActive = activeTool === 'pen' || activeTool === 'curvature';
  const isShapeActive =
    activeTool === 'line' ||
    activeTool === 'ellipse' ||
    activeTool === 'rect' ||
    activeTool === 'petal';

  const slotBtn = (
    active: boolean,
    label: string,
    shortcut: string,
    onClick: () => void,
    Icon: typeof MousePointer2,
    flyout?: FlyoutGroup,
  ) => (
    <div className="relative">
      <button
        type="button"
        onClick={onClick}
        onContextMenu={(e) => {
          if (flyout) {
            e.preventDefault();
            setOpenFlyout((cur) => (cur === flyout ? null : flyout));
          }
        }}
        title={`${label} (${shortcut})`}
        aria-label={`${label} (${shortcut})`}
        className={`relative flex h-8 w-8 items-center justify-center rounded border transition ${
          active
            ? 'border-sky-400 bg-sky-600/35 text-sky-100 shadow-xs'
            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
        }`}
      >
        <Icon className="h-3.5 w-3.5" />
        <span className="absolute right-0.5 bottom-0 text-[8px] font-bold text-zinc-500">
          {shortcut}
        </span>
        {flyout && (
          <ChevronRight
            onClick={(e) => {
              e.stopPropagation();
              setOpenFlyout((cur) => (cur === flyout ? null : flyout));
            }}
            className="absolute right-0 top-0.5 h-2.5 w-2.5 text-zinc-500 hover:text-zinc-200"
          />
        )}
      </button>
    </div>
  );

  return (
    <aside className="relative z-20 flex w-12 shrink-0 flex-col items-center gap-1.5 border-r border-zinc-800 bg-zinc-900/95 py-2">
      {/* Slot 1: Select & Transform (V) */}
      {slotBtn(activeTool === 'select', 'Select & Transform', 'V', () => {
        setActiveTool('select');
        setOpenFlyout(null);
      }, MousePointer2)}

      {/* Slot 2: Direct Node & Segment Edit (A) */}
      {slotBtn(activeTool === 'node-edit', 'Direct Node & Segment Edit', 'A', () => {
        setActiveTool('node-edit');
        setOpenFlyout(null);
      }, Pointer)}

      {/* Slot 3: Pen / Curvature Flyout */}
      <div className="relative">
        {slotBtn(
          isPenActive,
          lastPenTool === 'curvature' ? 'Curvature Spline' : 'Bezier Pen',
          lastPenTool === 'curvature' ? 'C' : 'P',
          () => selectPenVariant(lastPenTool),
          PenIcon,
          'pen',
        )}
        {openFlyout === 'pen' && (
          <div className="absolute top-0 left-10 z-40 flex w-44 flex-col rounded-md border border-zinc-700 bg-zinc-900 p-1 text-[11px] shadow-xl">
            <button
              type="button"
              onClick={() => selectPenVariant('pen')}
              className={`flex items-center justify-between rounded px-2 py-1.5 text-left ${
                activeTool === 'pen' ? 'bg-sky-600/30 text-sky-100' : 'text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <PenTool className="h-3.5 w-3.5" /> Classic Pen
              </span>
              <span className="text-[10px] text-zinc-500">P</span>
            </button>
            <button
              type="button"
              onClick={() => selectPenVariant('curvature')}
              className={`flex items-center justify-between rounded px-2 py-1.5 text-left ${
                activeTool === 'curvature'
                  ? 'bg-sky-600/30 text-sky-100'
                  : 'text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <Spline className="h-3.5 w-3.5" /> Curvature
              </span>
              <span className="text-[10px] text-zinc-500">C</span>
            </button>
          </div>
        )}
      </div>

      {/* Slot 4: Shapes Flyout (Line L, Ellipse O, Rect R, Petal S) */}
      <div className="relative">
        {slotBtn(
          isShapeActive,
          lastShapeTool === 'line'
            ? 'Line Segment'
            : lastShapeTool === 'ellipse'
              ? 'Ellipse / Eyelet'
              : lastShapeTool === 'rect'
                ? 'Rectangle'
                : 'Petal / Teardrop',
          lastShapeTool === 'line'
            ? 'L'
            : lastShapeTool === 'ellipse'
              ? 'O'
              : lastShapeTool === 'rect'
                ? 'R'
                : 'S',
          () => selectShapeVariant(lastShapeTool),
          ShapeIcon,
          'shapes',
        )}
        {openFlyout === 'shapes' && (
          <div className="absolute top-0 left-10 z-40 flex w-44 flex-col rounded-md border border-zinc-700 bg-zinc-900 p-1 text-[11px] shadow-xl">
            {(
              [
                { id: 'line', label: 'Line Segment', key: 'L', Icon: Minus },
                { id: 'ellipse', label: 'Ellipse / Eyelet', key: 'O', Icon: Circle },
                { id: 'rect', label: 'Rectangle', key: 'R', Icon: Square },
                { id: 'petal', label: 'Petal / Teardrop', key: 'S', Icon: Flower2 },
              ] as const
            ).map(({ id, label, key, Icon: SubIcon }) => (
              <button
                key={id}
                type="button"
                onClick={() => selectShapeVariant(id)}
                className={`flex items-center justify-between rounded px-2 py-1.5 text-left ${
                  activeTool === id
                    ? 'bg-sky-600/30 text-sky-100'
                    : 'text-zinc-200 hover:bg-zinc-800'
                }`}
              >
                <span className="flex items-center gap-2">
                  <SubIcon className="h-3.5 w-3.5" /> {label}
                </span>
                <span className="text-[10px] text-zinc-500">{key}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Slot 5: Stabilized Brush (B) */}
      {slotBtn(activeTool === 'brush', 'Stabilized Brush', 'B', () => {
        setActiveTool('brush');
        setOpenFlyout(null);
      }, Brush)}

      {/* Slot 6: Shape Builder (M) */}
      {slotBtn(activeTool === 'shape-builder', 'Shape Builder (Union / Alt-Punch)', 'M', () => {
        setActiveTool('shape-builder');
        setOpenFlyout(null);
      }, Combine)}

      {/* Slot 7: Stroke Width / Taper (W) */}
      {slotBtn(activeTool === 'width', 'Stroke Width / Taper', 'W', () => {
        setActiveTool('width');
        setOpenFlyout(null);
      }, MoveHorizontal)}

      {/* Slot 8: Lace Generators Flyout (Scallop, Tulle, Stamp G) */}
      <div className="relative">
        {slotBtn(
          activeTool === 'stamp',
          'Lace Generators & Picot Stamp',
          'G',
          () => setOpenFlyout((cur) => (cur === 'generators' ? null : 'generators')),
          Sparkles,
          'generators',
        )}
        {openFlyout === 'generators' && (
          <div className="absolute top-0 left-10 z-40 flex w-48 flex-col rounded-md border border-zinc-700 bg-zinc-900 p-1 text-[11px] shadow-xl">
            <button
              type="button"
              onClick={() => {
                setLaceShuiOpen(true);
                setOpenFlyout(null);
              }}
              className="flex items-center gap-2 rounded px-2 py-1.5 text-left font-medium text-violet-200 hover:bg-zinc-800"
            >
              <Sparkles className="h-3.5 w-3.5 text-violet-400" />
              <span>Lace-Shui Studio...</span>
            </button>
            <div className="my-1 h-px bg-zinc-800" />
            <button
              type="button"
              onClick={() => {
                addScallopLayer();
                setOpenFlyout(null);
              }}
              className="flex items-center gap-2 rounded px-2 py-1.5 text-left text-amber-200 hover:bg-zinc-800"
            >
              <Waves className="h-3.5 w-3.5" />
              <span>Add Scallop Arch</span>
            </button>
            <button
              type="button"
              onClick={() => {
                addTulleLayer();
                setOpenFlyout(null);
              }}
              className="flex items-center gap-2 rounded px-2 py-1.5 text-left text-sky-200 hover:bg-zinc-800"
            >
              <Grid3x3 className="h-3.5 w-3.5" />
              <span>Add Tulle Netting</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTool('stamp');
                setOpenFlyout(null);
              }}
              className={`flex items-center justify-between rounded px-2 py-1.5 text-left ${
                activeTool === 'stamp'
                  ? 'bg-sky-600/30 text-sky-100'
                  : 'text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <Stamp className="h-3.5 w-3.5" /> Path Stamp / Picot
              </span>
              <span className="text-[10px] text-zinc-500">G</span>
            </button>
          </div>
        )}
      </div>

      {/* Snap & Grid toggles at bottom */}
      <div className="mt-auto flex flex-col items-center gap-1 border-t border-zinc-800 pt-2">
        <button
          type="button"
          onClick={() => updateSnapConfig({ enabled: !snapEnabled })}
          title={`Smart Snap: ${snapEnabled ? 'ON' : 'OFF'}`}
          className={`flex h-7 w-8 items-center justify-center rounded border ${
            snapEnabled
              ? 'border-cyan-500/60 bg-cyan-950/40 text-cyan-300'
              : 'border-zinc-800 bg-zinc-950 text-zinc-500'
          }`}
        >
          <Magnet className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setShowGrid(!showGrid)}
          title={`Grid Overlay: ${showGrid ? 'ON' : 'OFF'}`}
          className={`flex h-7 w-8 items-center justify-center rounded border ${
            showGrid
              ? 'border-zinc-600 bg-zinc-800 text-zinc-200'
              : 'border-zinc-800 bg-zinc-950 text-zinc-500'
          }`}
        >
          <Eye className="h-3.5 w-3.5" />
        </button>
      </div>
    </aside>
  );
}
