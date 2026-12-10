import type {
  HandleMode,
  PathStampNode,
  TaperPresetId,
  TulleNode,
} from '../engine/document/schema';
import { useAppStore } from '../store/useAppStore';

const TAPER_PRESETS: Array<{ id: TaperPresetId; label: string }> = [
  { id: 'uniform', label: 'Uniform' },
  { id: 'leaf', label: 'Leaf' },
  { id: 'teardrop', label: 'Tear Drop' },
  { id: 'ribbon', label: 'Ribbon' },
];

const HANDLE_MODES: Array<{ mode: HandleMode; label: string }> = [
  { mode: 'corner', label: 'Corner' },
  { mode: 'mirrored', label: 'Mirrored' },
  { mode: 'asymmetric', label: 'Asym' },
  { mode: 'auto-smooth', label: 'Smooth' },
];

export function NodeInspector() {
  const selectedIds = useAppStore((s) => s.ephemeral.selectedIds);
  const selectedAnchorIds = useAppStore((s) => s.ephemeral.selectedAnchorIds);
  const nodes = useAppStore((s) => s.doc.nodes);
  const tileHeight = useAppStore((s) => s.doc.tileHeight);

  const updateSelectedStyle = useAppStore((s) => s.updateSelectedStyle);
  const updateSelectedAnchorHandleMode = useAppStore((s) => s.updateSelectedAnchorHandleMode);
  const updateScallopParams = useAppStore((s) => s.updateScallopParams);
  const updateTulleParams = useAppStore((s) => s.updateTulleParams);
  const updateStampParams = useAppStore((s) => s.updateStampParams);
  const convertSelectedProceduralToPath = useAppStore((s) => s.convertSelectedProceduralToPath);
  const offsetSelectedPath = useAppStore((s) => s.offsetSelectedPath);
  const setSelectedTaperPreset = useAppStore((s) => s.setSelectedTaperPreset);
  const setSelectedCornerRadius = useAppStore((s) => s.setSelectedCornerRadius);

  if (selectedIds.length === 0) {
    return (
      <div className="rounded border border-zinc-800/80 bg-zinc-950/60 p-2.5 text-[11px] text-zinc-500">
        Select a layer to inspect style, Bezier handles, or procedural lace parameters.
      </div>
    );
  }

  const primary = nodes[selectedIds[0]];
  if (!primary) return null;

  const isProcedural =
    primary.type === 'procedural-scallop' ||
    primary.type === 'procedural-tulle' ||
    primary.type === 'procedural-stamp';

  return (
    <div className="flex flex-col gap-3">
      {/* Style Controls */}
      <div>
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Style & Relief
        </h2>

        <div className="flex flex-col gap-2 text-[11px]">
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-1.5 text-zinc-300">
              <input
                type="checkbox"
                checked={primary.style.fillEnabled}
                onChange={(e) => updateSelectedStyle({ fillEnabled: e.target.checked })}
                className="accent-violet-500"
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
                className="accent-violet-500"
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
                className="w-14 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-right text-zinc-100"
              />
              <input
                type="color"
                value={primary.style.strokeColor}
                onChange={(e) => updateSelectedStyle({ strokeColor: e.target.value })}
                className="h-5 w-8 cursor-pointer rounded border border-zinc-700 bg-transparent"
              />
            </div>
          </div>

          <div>
            <div className="mb-0.5 flex justify-between text-zinc-400">
              <span>Elevation (PBR Height)</span>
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

          <div>
            <div className="mb-0.5 flex justify-between text-zinc-400">
              <span>Thread Roundness</span>
              <span className="tabular-nums">{primary.style.threadRoundness.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={primary.style.threadRoundness}
              onChange={(e) =>
                updateSelectedStyle({ threadRoundness: parseFloat(e.target.value) })
              }
              className="w-full accent-violet-500"
            />
          </div>

          {primary.type === 'path' && (
            <div className="border-t border-zinc-800/80 pt-2">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Taper & Offset Path
              </div>
              <div className="mb-1.5 grid grid-cols-4 gap-1">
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
                          : 'border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => offsetSelectedPath(10, 'round')}
                  className="rounded border border-zinc-700 bg-zinc-950 py-1 text-[10px] text-zinc-200 hover:border-cyan-500"
                >
                  Offset +10px
                </button>
                <button
                  type="button"
                  onClick={() => offsetSelectedPath(-10, 'round')}
                  className="rounded border border-zinc-700 bg-zinc-950 py-1 text-[10px] text-zinc-200 hover:border-cyan-500"
                >
                  Inset −10px
                </button>
              </div>
              {primary.cornerRadius !== undefined && (
                <div className="mt-2">
                  <div className="mb-0.5 flex justify-between text-zinc-400">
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
          )}
        </div>
      </div>

      {/* Anchor Handle Mode */}
      {selectedAnchorIds.length > 0 && primary.type === 'path' && (
        <div className="border-t border-zinc-800 pt-2.5">
          <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Anchor Handle Mode
          </h3>
          <div className="grid grid-cols-4 gap-1">
            {HANDLE_MODES.map(({ mode, label }) => (
              <button
                key={mode}
                type="button"
                onClick={() => updateSelectedAnchorHandleMode(mode)}
                className="rounded border border-zinc-700 bg-zinc-950 py-1 text-[10px] text-zinc-200 hover:border-violet-500"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Scallop Parameters */}
      {primary.type === 'procedural-scallop' && (
        <div className="border-t border-zinc-800 pt-2.5 text-[11px]">
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
            Scallop Generator
          </h3>
          <div className="flex flex-col gap-2">
            <label className="flex items-center justify-between text-zinc-300">
              <span>Arch Count</span>
              <input
                type="number"
                min={1}
                max={16}
                value={primary.params.archCount}
                onChange={(e) =>
                  updateScallopParams(primary.id, {
                    archCount: Math.max(1, Math.min(16, Number(e.target.value) || 1)),
                  })
                }
                className="w-16 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-right"
              />
            </label>
            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Y Baseline</span>
                <span>{Math.round(primary.params.yBaseline)}px</span>
              </div>
              <input
                type="range"
                min={32}
                max={tileHeight - 24}
                value={primary.params.yBaseline}
                onChange={(e) =>
                  updateScallopParams(primary.id, { yBaseline: Number(e.target.value) })
                }
                className="w-full accent-amber-400"
              />
            </div>
            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Arch Depth</span>
                <span>{Math.round(primary.params.archDepth)}px</span>
              </div>
              <input
                type="range"
                min={16}
                max={240}
                value={primary.params.archDepth}
                onChange={(e) =>
                  updateScallopParams(primary.id, { archDepth: Number(e.target.value) })
                }
                className="w-full accent-amber-400"
              />
            </div>
            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Cusp Sharpness</span>
                <span>{primary.params.cuspSharpness.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={primary.params.cuspSharpness}
                onChange={(e) =>
                  updateScallopParams(primary.id, { cuspSharpness: Number(e.target.value) })
                }
                className="w-full accent-amber-400"
              />
            </div>
            <label className="flex items-center justify-between text-zinc-300">
              <span>Double Border</span>
              <input
                type="checkbox"
                checked={primary.params.doubleBorder}
                onChange={(e) =>
                  updateScallopParams(primary.id, { doubleBorder: e.target.checked })
                }
                className="accent-amber-400"
              />
            </label>
            <label className="flex items-center justify-between text-zinc-300">
              <span>Fill Body Above</span>
              <input
                type="checkbox"
                checked={primary.params.fillBodyAbove}
                onChange={(e) =>
                  updateScallopParams(primary.id, { fillBodyAbove: e.target.checked })
                }
                className="accent-amber-400"
              />
            </label>
          </div>
        </div>
      )}

      {/* Tulle Parameters */}
      {primary.type === 'procedural-tulle' && (
        <div className="border-t border-zinc-800 pt-2.5 text-[11px]">
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
            Tulle Netting
          </h3>
          <div className="flex flex-col gap-2">
            <label className="flex items-center justify-between text-zinc-300">
              <span>Pattern</span>
              <select
                value={primary.params.pattern}
                onChange={(e) =>
                  updateTulleParams(primary.id, {
                    pattern: e.target.value as TulleNode['params']['pattern'],
                  })
                }
                className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-zinc-100"
              >
                <option value="hex">Hexagon</option>
                <option value="diamond">Diamond</option>
                <option value="square">Square</option>
              </select>
            </label>
            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Cell Size</span>
                <span>{primary.params.cellSize}px</span>
              </div>
              <input
                type="range"
                min={8}
                max={128}
                value={primary.params.cellSize}
                onChange={(e) =>
                  updateTulleParams(primary.id, { cellSize: Number(e.target.value) })
                }
                className="w-full accent-sky-400"
              />
            </div>
            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Thread Width</span>
                <span>{primary.params.threadWidth.toFixed(1)}px</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={8}
                step={0.25}
                value={primary.params.threadWidth}
                onChange={(e) =>
                  updateTulleParams(primary.id, { threadWidth: Number(e.target.value) })
                }
                className="w-full accent-sky-400"
              />
            </div>
            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Rotation</span>
                <span>{primary.params.rotationDeg}°</span>
              </div>
              <input
                type="range"
                min={0}
                max={90}
                value={primary.params.rotationDeg}
                onChange={(e) =>
                  updateTulleParams(primary.id, { rotationDeg: Number(e.target.value) })
                }
                className="w-full accent-sky-400"
              />
            </div>
          </div>
        </div>
      )}

      {/* Stamp Parameters */}
      {primary.type === 'procedural-stamp' && (
        <div className="border-t border-zinc-800 pt-2.5 text-[11px]">
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
            Path Stamp / Picot
          </h3>
          <div className="flex flex-col gap-2">
            <label className="flex items-center justify-between text-zinc-300">
              <span>Stamp Kind</span>
              <select
                value={primary.params.stampKind}
                onChange={(e) =>
                  updateStampParams(primary.id, {
                    stampKind: e.target.value as PathStampNode['params']['stampKind'],
                  })
                }
                className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-zinc-100"
              >
                <option value="picot">Picot Loop</option>
                <option value="pearl">Pearl Bead</option>
                <option value="eyelet">Eyelet Ring</option>
              </select>
            </label>
            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Spacing</span>
                <span>{primary.params.spacing}px</span>
              </div>
              <input
                type="range"
                min={8}
                max={96}
                value={primary.params.spacing}
                onChange={(e) =>
                  updateStampParams(primary.id, { spacing: Number(e.target.value) })
                }
                className="w-full accent-emerald-400"
              />
            </div>
            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Stamp Size</span>
                <span>{primary.params.stampSize}px</span>
              </div>
              <input
                type="range"
                min={6}
                max={48}
                value={primary.params.stampSize}
                onChange={(e) =>
                  updateStampParams(primary.id, { stampSize: Number(e.target.value) })
                }
                className="w-full accent-emerald-400"
              />
            </div>
            <div>
              <div className="flex justify-between text-zinc-400">
                <span>Normal Offset</span>
                <span>{primary.params.normalOffset}px</span>
              </div>
              <input
                type="range"
                min={-24}
                max={24}
                value={primary.params.normalOffset}
                onChange={(e) =>
                  updateStampParams(primary.id, { normalOffset: Number(e.target.value) })
                }
                className="w-full accent-emerald-400"
              />
            </div>
            <label className="flex items-center justify-between text-zinc-300">
              <span>Alternate Flip</span>
              <input
                type="checkbox"
                checked={primary.params.alternateFlip}
                onChange={(e) =>
                  updateStampParams(primary.id, { alternateFlip: e.target.checked })
                }
                className="accent-emerald-400"
              />
            </label>
          </div>
        </div>
      )}

      {isProcedural && (
        <button
          type="button"
          onClick={convertSelectedProceduralToPath}
          className="rounded border border-zinc-700 bg-zinc-800 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700"
        >
          Convert Procedural to Editable Path
        </button>
      )}
    </div>
  );
}
