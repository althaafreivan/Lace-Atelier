import { useState } from 'react';
import {
  Combine,
  Dices,
  FlipHorizontal2,
  FlipVertical2,
  Layers,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { getArchetypePreset } from '../engine/procedural/laceShui/presets';
import type {
  BooleanOp,
  HandleMode,
  SymmetryMode,
  TaperPresetId,
} from '../engine/document/schema';
import { getBBoxForNodes } from '../engine/geometry/spatialIndex';
import { isEmptyBBox } from '../engine/geometry/transform';
import { useAppStore } from '../store/useAppStore';
import { NodeInspector } from './NodeInspector';
import { PBRSkirtInspector } from './PBRSkirtInspector';

const HANDLE_MODES: Array<{ mode: HandleMode; label: string }> = [
  { mode: 'corner', label: 'Corner' },
  { mode: 'mirrored', label: 'Mirrored' },
  { mode: 'asymmetric', label: 'Asym' },
  { mode: 'auto-smooth', label: 'Smooth' },
];

const TAPER_PRESETS: Array<{ id: TaperPresetId; label: string }> = [
  { id: 'uniform', label: 'Uniform' },
  { id: 'leaf', label: 'Leaf' },
  { id: 'teardrop', label: 'Tear' },
  { id: 'ribbon', label: 'Ribbon' },
];

const BOOL_OPS: Array<{ op: BooleanOp; label: string }> = [
  { op: 'add', label: '+ Add' },
  { op: 'subtract', label: '− Hole' },
  { op: 'intersect', label: '∩ Clip' },
  { op: 'exclude', label: '⊕ XOR' },
];

const TILE_PRESETS: Array<{ label: string; w: number; h: number }> = [
  { label: 'Trim 2:1', w: 1024, h: 512 },
  { label: 'Wide 3:1', w: 1536, h: 512 },
  { label: 'Square 1:1', w: 1024, h: 1024 },
];

const SYM_MODES: Array<{ mode: SymmetryMode; label: string }> = [
  { mode: 'frieze-p1m1', label: 'Frieze Mirror (p1m1)' },
  { mode: 'frieze-p1', label: 'Frieze Repeat (p1)' },
  { mode: 'frieze-p11g', label: 'Frieze Glide (p11g)' },
  { mode: 'wall-p1', label: 'Wallpaper Grid (p1)' },
  { mode: 'wall-p2mm', label: 'Wallpaper Mirror (p2mm)' },
  { mode: 'wall-p4m', label: 'Kaleidoscope (p4m)' },
  { mode: 'wall-halfdrop', label: 'Half-Drop Brick' },
  { mode: 'none', label: 'None' },
];

/**
 * Strict Context-Sensitive Right Inspector (SPEC_V2_OVERHAUL §B.2.4).
 * - In 2D Design: zero PBR synthesis or 3D garment clutter; max 8-10 active controls
 *   tailored to the active selection state (0 nodes / 1+ path / anchor / procedural).
 * - In 3D LookDev: exclusive 3D Garment, Skirt Geometry, & PBR Synthesis controls.
 * - In Split: clean tab toggle between Selection and 3D & PBR.
 */
export function ContextInspector() {
  const workspaceMode = useAppStore((s) => s.viewport.workspaceMode);
  const activeTool = useAppStore((s) => s.viewport.activeTool);
  const selectedIds = useAppStore((s) => s.ephemeral.selectedIds);
  const selectedAnchorIds = useAppStore((s) => s.ephemeral.selectedAnchorIds);
  const doc = useAppStore((s) => s.doc);
  const showGrid = useAppStore((s) => s.viewport.showGrid);
  const snapEnabled = useAppStore((s) => s.viewport.snapConfig.enabled);

  const [splitTab, setSplitTab] = useState<'selection' | 'lookdev'>('selection');

  const setTileSize = useAppStore((s) => s.setTileSize);
  const setSymmetryMode = useAppStore((s) => s.setSymmetryMode);
  const updateSymmetry = useAppStore((s) => s.updateSymmetry);
  const setShowGrid = useAppStore((s) => s.setShowGrid);
  const updateSnapConfig = useAppStore((s) => s.updateSnapConfig);
  const updateSelectedStyle = useAppStore((s) => s.updateSelectedStyle);
  const updateSelectedTransform = useAppStore((s) => s.updateSelectedTransform);
  const updateSelectedAnchorHandleMode = useAppStore((s) => s.updateSelectedAnchorHandleMode);
  const healDeleteSelectedAnchors = useAppStore((s) => s.healDeleteSelectedAnchors);
  const setNodeBooleanOp = useAppStore((s) => s.setNodeBooleanOp);
  const offsetSelectedPath = useAppStore((s) => s.offsetSelectedPath);
  const setSelectedTaperPreset = useAppStore((s) => s.setSelectedTaperPreset);
  const setSelectedCornerRadius = useAppStore((s) => s.setSelectedCornerRadius);
  const flattenSelectedBoolean = useAppStore((s) => s.flattenSelectedBoolean);
  const flipSelectedNodes = useAppStore((s) => s.flipSelectedNodes);

  if (workspaceMode === '3d-lookdev') {
    return (
      <aside className="flex h-full w-[264px] shrink-0 flex-col overflow-y-auto border-l border-zinc-800 bg-zinc-900/95 p-3">
        <PBRSkirtInspector />
      </aside>
    );
  }

  const showLookDevInSplit = workspaceMode === 'split' && splitTab === 'lookdev';

  const render2DContext = () => {
    if (selectedIds.length === 0) {
      return (
        <div className="flex flex-col gap-3 text-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
            Master Tile & Canvas
          </div>

          <div className="grid grid-cols-3 gap-1">
            {TILE_PRESETS.map((p) => {
              const active = doc.tileWidth === p.w && doc.tileHeight === p.h;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setTileSize(p.w, p.h)}
                  className={`rounded border py-1 text-[10px] font-medium ${
                    active
                      ? 'border-cyan-400 bg-cyan-600/25 text-cyan-100'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <label className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-950 px-2 py-1">
              <span className="text-zinc-400">W</span>
              <input
                type="number"
                min={256}
                max={2048}
                step={64}
                value={doc.tileWidth}
                onChange={(e) => setTileSize(Number(e.target.value) || 1024, doc.tileHeight)}
                className="w-14 bg-transparent text-right text-zinc-100 outline-none"
              />
            </label>
            <label className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-950 px-2 py-1">
              <span className="text-zinc-400">H</span>
              <input
                type="number"
                min={256}
                max={2048}
                step={64}
                value={doc.tileHeight}
                onChange={(e) => setTileSize(doc.tileWidth, Number(e.target.value) || 512)}
                className="w-14 bg-transparent text-right text-zinc-100 outline-none"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1 text-[11px]">
            <span className="text-zinc-400">Symmetry Mode</span>
            <select
              value={doc.symmetry.mode}
              onChange={(e) => setSymmetryMode(e.target.value as SymmetryMode)}
              className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100"
            >
              {SYM_MODES.map((s) => (
                <option key={s.mode} value={s.mode}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          <div className="text-[11px]">
            <div className="mb-0.5 flex justify-between text-zinc-400">
              <span>Ghost Tile Opacity</span>
              <span className="tabular-nums">{Math.round(doc.symmetry.ghostOpacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={doc.symmetry.ghostOpacity}
              onChange={(e) => updateSymmetry({ ghostOpacity: Number(e.target.value) })}
              className="w-full accent-violet-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-1.5 border-t border-zinc-800 pt-2.5 text-[11px]">
            <button
              type="button"
              onClick={() => updateSnapConfig({ enabled: !snapEnabled })}
              className={`rounded border py-1.5 font-medium ${
                snapEnabled
                  ? 'border-cyan-500/70 bg-cyan-950/40 text-cyan-200'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400'
              }`}
            >
              Snap: {snapEnabled ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setShowGrid(!showGrid)}
              className={`rounded border py-1.5 font-medium ${
                showGrid
                  ? 'border-zinc-600 bg-zinc-800 text-zinc-100'
                  : 'border-zinc-800 bg-zinc-950 text-zinc-400'
              }`}
            >
              Grid: {showGrid ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      );
    }

    const primary = doc.nodes[selectedIds[0]];
    if (!primary) return null;

    // Context 3: Anchor Selected in Node Edit mode
    if (
      activeTool === 'node-edit' &&
      selectedAnchorIds.length > 0 &&
      primary.type === 'path'
    ) {
      const selAnc = primary.anchors.find((a) => selectedAnchorIds.includes(a.id));
      return (
        <div className="flex flex-col gap-3 text-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">
            Anchor Node ({selectedAnchorIds.length})
          </div>

          <div className="grid grid-cols-4 gap-1">
            {HANDLE_MODES.map(({ mode, label }) => (
              <button
                key={mode}
                type="button"
                onClick={() => updateSelectedAnchorHandleMode(mode)}
                className={`rounded border py-1 text-[10px] ${
                  selAnc?.mode === mode
                    ? 'border-sky-400 bg-sky-600/30 text-sky-100'
                    : 'border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {selAnc && (
            <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
              <div className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-zinc-300">
                X: <span className="text-zinc-100">{selAnc.pos.x.toFixed(1)}</span>
              </div>
              <div className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-zinc-300">
                Y: <span className="text-zinc-100">{selAnc.pos.y.toFixed(1)}</span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={healDeleteSelectedAnchors}
            className="flex items-center justify-center gap-1.5 rounded border border-rose-500/60 bg-rose-950/40 py-1.5 text-[11px] font-medium text-rose-200 hover:bg-rose-900/50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Heal Delete Anchor</span>
          </button>
        </div>
      );
    }

    // Context 4a: Live Procedural Lace-Shui Node selected
    if (primary.type === 'procedural-laceshui') {
      const preset = getArchetypePreset(primary.params.archetype);
      const setLaceShuiOpen = useAppStore.getState().setLaceShuiOpen;
      const rollLaceShuiSeed = useAppStore.getState().rollLaceShuiSeed;
      const bakeLaceShuiToLayers = useAppStore.getState().bakeLaceShuiToLayers;
      return (
        <div className="flex flex-col gap-3 text-xs">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Live Lace-Shui</span>
          </div>
          <div className="rounded border border-zinc-800 bg-zinc-950/75 p-2.5 text-[11px]">
            <div className="font-semibold text-zinc-100">{preset.name}</div>
            <div className="mt-1 font-mono text-[10px] text-zinc-400">
              Seed #{primary.params.seed} · {primary.params.archCount} Arches · α{' '}
              {primary.params.archPointiness.toFixed(2)}
            </div>
          </div>
          <button
            type="button"
            onClick={rollLaceShuiSeed}
            className="flex items-center justify-center gap-1.5 rounded border border-violet-500/50 bg-violet-950/50 py-1.5 text-[11px] font-medium text-violet-200 hover:bg-violet-900/50"
          >
            <Dices className="h-3.5 w-3.5" />
            <span>Roll Seed</span>
          </button>
          <button
            type="button"
            onClick={() => setLaceShuiOpen(true)}
            className="flex items-center justify-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
          >
            <Sparkles className="h-3.5 w-3.5 text-violet-300" />
            <span>Open Lace-Shui Studio</span>
          </button>
          <button
            type="button"
            onClick={bakeLaceShuiToLayers}
            className="flex items-center justify-center gap-1.5 rounded bg-violet-600 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-500"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Bake to Editable Layers</span>
          </button>
        </div>
      );
    }

    // Context 4b: Procedural Node selected (legacy procedural-scallop / tulle / stamp)
    if (
      primary.type === 'procedural-scallop' ||
      primary.type === 'procedural-tulle' ||
      primary.type === 'procedural-stamp'
    ) {
      return <NodeInspector />;
    }

    // Context 2: 1+ Path / Group selected (<= 8-10 focused controls)
    const bbox = getBBoxForNodes(doc, selectedIds);
    const boxW = isEmptyBBox(bbox) ? 0 : bbox.maxX - bbox.minX;
    const boxH = isEmptyBBox(bbox) ? 0 : bbox.maxY - bbox.minY;

    return (
      <div className="flex flex-col gap-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-sky-300">
            {selectedIds.length > 1 ? `${selectedIds.length} Layers` : primary.name}
          </span>
        </div>

        {/* Quick Transform (X, Y, W, H, Rot) */}
        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          <label className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-950 px-2 py-1">
            <span className="text-zinc-500">X</span>
            <input
              type="number"
              value={Math.round(primary.transform.x)}
              onChange={(e) =>
                updateSelectedTransform({ x: Number(e.target.value) || 0 })
              }
              className="w-14 bg-transparent text-right text-zinc-100 outline-none"
            />
          </label>
          <label className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-950 px-2 py-1">
            <span className="text-zinc-500">Y</span>
            <input
              type="number"
              value={Math.round(primary.transform.y)}
              onChange={(e) =>
                updateSelectedTransform({ y: Number(e.target.value) || 0 })
              }
              className="w-14 bg-transparent text-right text-zinc-100 outline-none"
            />
          </label>
          <div className="rounded border border-zinc-800 bg-zinc-950/70 px-2 py-1 text-zinc-400">
            W <span className="float-right text-zinc-200">{Math.round(boxW)}</span>
          </div>
          <div className="rounded border border-zinc-800 bg-zinc-950/70 px-2 py-1 text-zinc-400">
            H <span className="float-right text-zinc-200">{Math.round(boxH)}</span>
          </div>
        </div>

        <label className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px]">
          <span className="text-zinc-400">Rotation</span>
          <div className="flex items-center gap-1">
            <input
              type="number"
              value={Math.round((primary.transform.rotation * 180) / Math.PI)}
              onChange={(e) =>
                updateSelectedTransform({
                  rotation: ((Number(e.target.value) || 0) * Math.PI) / 180,
                })
              }
              className="w-12 bg-transparent text-right text-zinc-100 outline-none"
            />
            <span className="text-zinc-500">°</span>
          </div>
        </label>

        {/* Fill, Stroke & Taper Preset */}
        <div className="flex flex-col gap-1.5 border-t border-zinc-800 pt-2 text-[11px]">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-1.5 text-zinc-300">
              <input
                type="checkbox"
                checked={primary.style.fillEnabled}
                onChange={(e) => updateSelectedStyle({ fillEnabled: e.target.checked })}
                className="accent-sky-500"
              />
              Fill
            </label>
            <input
              type="color"
              value={primary.style.fillColor}
              onChange={(e) => updateSelectedStyle({ fillColor: e.target.value })}
              className="h-5 w-8 cursor-pointer rounded border border-zinc-700 bg-transparent"
            />
          </div>

          <div className="flex items-center justify-between">
            <label className="flex items-center gap-1.5 text-zinc-300">
              <input
                type="checkbox"
                checked={primary.style.strokeEnabled}
                onChange={(e) => updateSelectedStyle({ strokeEnabled: e.target.checked })}
                className="accent-sky-500"
              />
              Stroke
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0.5}
                max={64}
                step={0.5}
                value={primary.style.strokeWidth}
                onChange={(e) =>
                  updateSelectedStyle({ strokeWidth: Math.max(0.5, Number(e.target.value) || 1) })
                }
                className="w-12 rounded border border-zinc-700 bg-zinc-950 px-1 py-0.5 text-right text-zinc-100"
              />
              <input
                type="color"
                value={primary.style.strokeColor}
                onChange={(e) => updateSelectedStyle({ strokeColor: e.target.value })}
                className="h-5 w-8 cursor-pointer rounded border border-zinc-700 bg-transparent"
              />
            </div>
          </div>

          {primary.type === 'path' && (
            <div className="grid grid-cols-4 gap-1 pt-0.5">
              {TAPER_PRESETS.map(({ id, label }) => {
                const active = (primary.taperPreset ?? 'uniform') === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSelectedTaperPreset(id)}
                    className={`rounded border py-1 text-[10px] ${
                      active
                        ? 'border-sky-400 bg-sky-600/25 text-sky-100'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {primary.type === 'path' && primary.cornerRadius !== undefined && (
            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Corner Radius</span>
                <span className="tabular-nums">{Math.round(primary.cornerRadius)}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={120}
                step={1}
                value={primary.cornerRadius}
                onChange={(e) => setSelectedCornerRadius(Number(e.target.value))}
                className="w-full accent-sky-400"
              />
            </div>
          )}
        </div>

        {/* Single Compact PBR Elevation + Boolean Op */}
        <div className="flex flex-col gap-2 border-t border-zinc-800 pt-2 text-[11px]">
          <div>
            <div className="mb-0.5 flex justify-between text-zinc-400">
              <span>Elevation (Relief)</span>
              <span className="tabular-nums">{primary.style.elevation.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={primary.style.elevation}
              onChange={(e) => updateSelectedStyle({ elevation: parseFloat(e.target.value) })}
              className="w-full accent-violet-500"
            />
          </div>

          <div className="grid grid-cols-4 gap-1">
            {BOOL_OPS.map(({ op, label }) => (
              <button
                key={op}
                type="button"
                onClick={() => setNodeBooleanOp(primary.id, op)}
                className={`rounded border py-1 text-[10px] font-medium ${
                  primary.booleanOp === op
                    ? op === 'subtract'
                      ? 'border-rose-400 bg-rose-600/40 text-white'
                      : 'border-violet-400 bg-violet-600/35 text-violet-100'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Quick Vector Actions */}
        <div className="grid grid-cols-2 gap-1.5 border-t border-zinc-800 pt-2 text-[10px]">
          <button
            type="button"
            onClick={() => offsetSelectedPath(10, 'round')}
            className="rounded border border-zinc-700 bg-zinc-950 py-1.5 text-zinc-200 hover:border-cyan-500"
          >
            Offset +10px
          </button>
          <button
            type="button"
            disabled={selectedIds.length < 2}
            onClick={flattenSelectedBoolean}
            className="flex items-center justify-center gap-1 rounded border border-zinc-700 bg-zinc-950 py-1.5 text-amber-200 hover:border-amber-500 disabled:opacity-40"
          >
            <Combine className="h-3 w-3" />
            <span>Flatten</span>
          </button>
          <button
            type="button"
            onClick={() => flipSelectedNodes('h')}
            className="flex items-center justify-center gap-1 rounded border border-zinc-700 bg-zinc-950 py-1.5 text-zinc-200 hover:border-zinc-600"
          >
            <FlipHorizontal2 className="h-3 w-3" />
            <span>Flip H</span>
          </button>
          <button
            type="button"
            onClick={() => flipSelectedNodes('v')}
            className="flex items-center justify-center gap-1 rounded border border-zinc-700 bg-zinc-950 py-1.5 text-zinc-200 hover:border-zinc-600"
          >
            <FlipVertical2 className="h-3 w-3" />
            <span>Flip V</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <aside className="flex h-full w-[264px] shrink-0 flex-col overflow-y-auto border-l border-zinc-800 bg-zinc-900/95 p-3">
      {workspaceMode === 'split' && (
        <div className="mb-3 grid grid-cols-2 rounded border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setSplitTab('selection')}
            className={`rounded py-1 font-medium ${
              splitTab === 'selection'
                ? 'bg-sky-600/80 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Selection
          </button>
          <button
            type="button"
            onClick={() => setSplitTab('lookdev')}
            className={`rounded py-1 font-medium ${
              splitTab === 'lookdev'
                ? 'bg-violet-600/80 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            3D & PBR
          </button>
        </div>
      )}

      {showLookDevInSplit ? <PBRSkirtInspector /> : render2DContext()}
    </aside>
  );
}
