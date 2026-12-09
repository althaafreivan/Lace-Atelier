import type { SymmetryMode } from '../engine/document/schema';
import { isFriezeMode } from '../engine/geometry/symmetry';
import { useAppStore } from '../store/useAppStore';

const SYMMETRY_OPTIONS: { value: SymmetryMode; label: string }[] = [
  { value: 'none', label: 'None (Single Tile)' },
  { value: 'frieze-p1', label: 'Frieze p1 (1D Repeat)' },
  { value: 'frieze-p1m1', label: 'Frieze p1m1 (Mirror Trim)' },
  { value: 'frieze-p11g', label: 'Frieze p11g (Glide Trim)' },
  { value: 'wall-p1', label: 'Wallpaper p1 (2D Grid)' },
  { value: 'wall-p2mm', label: 'Wallpaper p2mm (4-Quad)' },
  { value: 'wall-p4m', label: 'Wallpaper p4m (8-Way Square)' },
  { value: 'wall-halfdrop', label: 'Wallpaper Half-Drop' },
];

export function SymmetryInspector() {
  const symmetry = useAppStore((s) => s.doc.symmetry);
  const tileWidth = useAppStore((s) => s.doc.tileWidth);
  const tileHeight = useAppStore((s) => s.doc.tileHeight);
  const selectedIds = useAppStore((s) => s.ephemeral.selectedIds);
  const nodes = useAppStore((s) => s.doc.nodes);
  const rootIds = useAppStore((s) => s.doc.rootIds);
  const setSymmetryMode = useAppStore((s) => s.setSymmetryMode);
  const updateSymmetry = useAppStore((s) => s.updateSymmetry);
  const setTileSize = useAppStore((s) => s.setTileSize);
  const setSelectedIds = useAppStore((s) => s.setSelectedIds);

  const isOneD = symmetry.mode === 'none' || isFriezeMode(symmetry.mode);

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col gap-4 overflow-y-auto border-l border-zinc-800 bg-zinc-900/90 p-3 text-xs">
      <div>
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Symmetry & Tiling
        </h2>
        <label className="mb-1 block text-zinc-300" htmlFor="symmetry-mode-select">
          Mode
        </label>
        <select
          id="symmetry-mode-select"
          value={symmetry.mode}
          onChange={(e) => setSymmetryMode(e.target.value as SymmetryMode)}
          className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100 focus:border-violet-500 focus:outline-none"
        >
          {SYMMETRY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <div className="mt-3 flex items-center justify-between">
          <span className="text-zinc-300">Show Symmetry Axes</span>
          <input
            type="checkbox"
            checked={symmetry.showAxes}
            onChange={(e) => updateSymmetry({ showAxes: e.target.checked })}
            className="h-3.5 w-3.5 accent-violet-500"
          />
        </div>

        <div className="mt-3">
          <div className="mb-1 flex justify-between text-zinc-300">
            <span>Ghost Tile Opacity</span>
            <span className="tabular-nums text-zinc-400">
              {Math.round(symmetry.ghostOpacity * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.1}
            max={1}
            step={0.05}
            value={symmetry.ghostOpacity}
            onChange={(e) => updateSymmetry({ ghostOpacity: parseFloat(e.target.value) })}
            className="w-full accent-violet-500"
          />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-zinc-400">Preview X</label>
            <input
              type="number"
              min={1}
              max={9}
              step={2}
              value={symmetry.previewTilesX}
              onChange={(e) =>
                updateSymmetry({ previewTilesX: Math.max(1, Math.min(9, Number(e.target.value) || 1)) })
              }
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-zinc-400">Preview Y</label>
            <input
              type="number"
              min={1}
              max={9}
              step={2}
              disabled={isOneD}
              value={isOneD ? 1 : symmetry.previewTilesY}
              onChange={(e) =>
                updateSymmetry({ previewTilesY: Math.max(1, Math.min(9, Number(e.target.value) || 1)) })
              }
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100 disabled:opacity-40"
            />
          </div>
        </div>
      </div>

      <div className="border-t border-zinc-800 pt-3">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Master Tile Size
        </h2>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-zinc-400">Width (px)</label>
            <input
              type="number"
              min={64}
              max={4096}
              step={64}
              value={tileWidth}
              onChange={(e) => setTileSize(Number(e.target.value) || 1024, tileHeight)}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-zinc-400">Height (px)</label>
            <input
              type="number"
              min={64}
              max={4096}
              step={64}
              value={tileHeight}
              onChange={(e) => setTileSize(tileWidth, Number(e.target.value) || 512)}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100"
            />
          </div>
        </div>
        <div className="mt-2 flex gap-1.5">
          <button
            type="button"
            onClick={() => setTileSize(1024, 512)}
            className="flex-1 rounded border border-zinc-700 bg-zinc-800/80 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
          >
            1024×512 (2:1)
          </button>
          <button
            type="button"
            onClick={() => setTileSize(1024, 1024)}
            className="flex-1 rounded border border-zinc-700 bg-zinc-800/80 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
          >
            1024×1024 (1:1)
          </button>
        </div>
      </div>

      <div className="border-t border-zinc-800 pt-3">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Scene Layers ({rootIds.length})
        </h2>
        <div className="flex flex-col gap-1">
          {[...rootIds].reverse().map((id) => {
            const node = nodes[id];
            if (!node) return null;
            const selected = selectedIds.includes(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedIds([id])}
                className={`flex items-center justify-between rounded px-2 py-1.5 text-left transition ${
                  selected
                    ? 'border border-sky-500/70 bg-sky-950/50 text-sky-100'
                    : 'border border-zinc-800 bg-zinc-950/70 text-zinc-300 hover:border-zinc-700'
                }`}
              >
                <span className="truncate">{node.name}</span>
                <span className="ml-2 shrink-0 text-[10px] uppercase text-zinc-500">
                  {node.booleanOp}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
